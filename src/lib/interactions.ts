import { foldDiacritics, getClassSearchTermGroups } from "./pharm-classes";
import { stripSaltSuffix } from "./rxnorm";
import type {
  CheckInteractionsResponse,
  DrugLabelRecord,
  LabelExcerptMatch,
  LabelSectionKey,
  PairInteractionResult,
  PairMatchType,
  Region,
  SelectedDrug,
} from "./types";

const SECTION_LABELS: Record<LabelSectionKey, string> = {
  drug_interactions: "Drug Interactions",
  contraindications: "Contraindications",
  warnings: "Warnings & Precautions",
  boxed_warning: "Boxed Warning",
};

const SEARCHABLE_SECTIONS: LabelSectionKey[] = [
  "drug_interactions",
  "contraindications",
  "warnings",
  "boxed_warning",
];

const MAX_FULL_SECTION_CHARS = 12000;

const PT_SALT_PREFIXES = [
  "cloridrato de ",
  "oxalato de ",
  "maleato de ",
  "sulfato de ",
  "mesilato de ",
  "besilato de ",
  "tartarato de ",
  "succinato de ",
  "fosfato de ",
  "acetato de ",
  "fumarato de ",
  "hemifumarato de ",
  "bromidrato de ",
  "citrato de ",
  "nitrato de ",
  "gluconato de ",
  "lactato de ",
  "dicloridrato de ",
];

const PT_SALT_SUFFIXES = new Set([
  "sodica",
  "sodico",
  "potassica",
  "potassico",
  "calcica",
  "calcico",
  "monoidratada",
  "monoidratado",
  "di-hidratada",
  "di-hidratado",
  "diidratada",
  "diidratado",
  "tri-hidratada",
  "tri-hidratado",
  "anidra",
  "anidro",
  "dissodica",
  "dissodico",
  "hemidratada",
  "hemidratado",
  "meglumina",
  "trometamol",
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripPortugueseSalt(value: string): string {
  let folded = foldDiacritics(value).toLowerCase().trim();
  for (const prefix of PT_SALT_PREFIXES) {
    if (folded.startsWith(prefix)) {
      folded = folded.slice(prefix.length).trim();
      break;
    }
  }
  const words = folded.split(/\s+/).filter(Boolean);
  while (words.length > 1 && PT_SALT_SUFFIXES.has(words[words.length - 1])) {
    words.pop();
  }
  return words.join(" ");
}

function capSectionText(text: string, maxChars = MAX_FULL_SECTION_CHARS): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const cutoff = trimmed.lastIndexOf(". ", maxChars);
  if (cutoff > maxChars - 500) {
    return `${trimmed.slice(0, cutoff + 1)} …`;
  }
  return `${trimmed.slice(0, maxChars).trim()}…`;
}

/**
 * Builds a diacritic-folded lowercase copy of `text` along with a character index map
 * back to `text`, enabling accent-insensitive matching while preserving original text in excerpts.
 */
function buildFoldedIndex(text: string): { folded: string; indexMap: number[] } {
  let folded = "";
  const indexMap: number[] = [];

  for (let i = 0; i < text.length; i++) {
    const base = text[i].normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    for (let k = 0; k < base.length; k++) {
      folded += base[k];
      indexMap.push(i);
    }
  }

  return { folded, indexMap };
}

/**
 * Builds candidate literal search terms for a target drug (normalized name, salt-stripped root,
 * generic names, and recognizable single-word brand names).
 */
function buildDirectSearchTerms(
  drug: SelectedDrug,
  label?: DrugLabelRecord,
  region: Region = "us"
): string[] {
  const rawCandidates = new Set<string>();

  const addCandidate = (value: string) => {
    const clean = value.trim().toLowerCase();
    if (clean.length >= 4) {
      rawCandidates.add(clean);
    }
    const stripped = stripSaltSuffix(clean);
    if (stripped.length >= 4) {
      rawCandidates.add(stripped);
    }
    if (region === "br") {
      const ptStripped = stripPortugueseSalt(clean);
      if (ptStripped.length >= 4) {
        rawCandidates.add(ptStripped);
      }
    }
  };

  addCandidate(drug.name);
  addCandidate(drug.normalizedName);

  if (label?.found) {
    for (const generic of label.genericNames) {
      for (const part of generic.split(/[,/;+]/)) {
        addCandidate(part);
      }
    }
    for (const brand of label.brandNames.slice(0, 3)) {
      const cleanBrand = brand.trim().toLowerCase();
      if (cleanBrand.length >= 5 && !/\s/.test(cleanBrand)) {
        rawCandidates.add(cleanBrand);
      }
    }
  }

  return Array.from(rawCandidates).sort((a, b) => b.length - a.length);
}

/**
 * Extracts readable, sentence-aware excerpts around accent- and case-insensitive
 * word-boundary regex matches in a drug label section.
 */
function extractExcerptsFromText(
  text: string,
  terms: string[],
  maxExcerpts = 2
): Array<{ excerpt: string; matchedTerms: string[]; primaryMatchedTerm: string }> {
  if (!text || terms.length === 0) return [];

  const foldedTerms = Array.from(
    new Set(
      terms
        .map((t) => foldDiacritics(t).toLowerCase().trim())
        .filter((t) => t.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  if (foldedTerms.length === 0) return [];

  const { folded, indexMap } = buildFoldedIndex(text);
  const pattern = new RegExp(
    `(?<![a-z0-9])(${foldedTerms.map(escapeRegex).join("|")})(?![a-z0-9])`,
    "gi"
  );

  const matches: Array<{ index: number; end: number; term: string }> = [];

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(folded)) !== null) {
    const origStart = indexMap[match.index];
    const origEnd = indexMap[match.index + match[0].length - 1] + 1;
    matches.push({
      index: origStart,
      end: origEnd,
      term: text.slice(origStart, origEnd),
    });
    if (matches.length >= 12) break;
  }

  if (matches.length === 0) return [];

  const results: Array<{
    excerpt: string;
    matchedTerms: string[];
    primaryMatchedTerm: string;
  }> = [];
  const usedRanges: Array<[number, number]> = [];

  for (const m of matches) {
    if (results.length >= maxExcerpts) break;

    if (usedRanges.some(([start, end]) => m.index >= start && m.index <= end)) {
      continue;
    }

    const windowBefore = 170;
    const windowAfter = 260;

    let start = Math.max(0, m.index - windowBefore);
    let end = Math.min(text.length, m.end + windowAfter);

    // Snap start forward to sentence/word boundary
    if (start > 0) {
      const sentenceStart = text.lastIndexOf(". ", m.index);
      if (
        sentenceStart !== -1 &&
        sentenceStart >= start - 40 &&
        sentenceStart < m.index - 10
      ) {
        start = sentenceStart + 2;
      } else {
        const nextSpace = text.indexOf(" ", start);
        if (nextSpace !== -1 && nextSpace < m.index) {
          start = nextSpace + 1;
        }
      }
    }

    // Snap end to sentence or word boundary
    if (end < text.length) {
      const sentenceEnd = text.indexOf(". ", m.end);
      if (sentenceEnd !== -1 && sentenceEnd <= end + 60) {
        end = sentenceEnd + 1;
      } else {
        const prevSpace = text.lastIndexOf(" ", end);
        if (prevSpace > m.end) {
          end = prevSpace;
        }
      }
    }

    usedRanges.push([start, end]);

    const prefix = start > 0 ? "…" : "";
    const suffix = end < text.length ? "…" : "";
    const snippet = `${prefix}${text.slice(start, end).trim()}${suffix}`;

    const snippetFolded = buildFoldedIndex(snippet);
    const snippetTerms = new Set<string>();
    const snippetRegex = new RegExp(
      `(?<![a-z0-9])(${foldedTerms.map(escapeRegex).join("|")})(?![a-z0-9])`,
      "gi"
    );
    let innerMatch: RegExpExecArray | null;
    while ((innerMatch = snippetRegex.exec(snippetFolded.folded)) !== null) {
      const sStart = snippetFolded.indexMap[innerMatch.index];
      const sEnd =
        snippetFolded.indexMap[innerMatch.index + innerMatch[0].length - 1] + 1;
      snippetTerms.add(snippet.slice(sStart, sEnd).toLowerCase());
    }

    results.push({
      excerpt: snippet,
      matchedTerms: Array.from(snippetTerms),
      primaryMatchedTerm: m.term,
    });
  }

  return results;
}

function findDirectionalMatches(
  sourceDrug: SelectedDrug,
  sourceLabel: DrugLabelRecord,
  targetDrug: SelectedDrug,
  targetLabel?: DrugLabelRecord,
  region: Region = "us"
): LabelExcerptMatch[] {
  if (!sourceLabel.found) return [];

  const directTerms = buildDirectSearchTerms(targetDrug, targetLabel, region);
  const classGroups =
    targetLabel?.found && targetLabel.pharmClasses.length > 0
      ? getClassSearchTermGroups(targetLabel.pharmClasses, region)
      : [];

  const directMatches: LabelExcerptMatch[] = [];
  const classMatches: LabelExcerptMatch[] = [];

  for (const section of SEARCHABLE_SECTIONS) {
    const blocks = sourceLabel.sections[section];
    if (!blocks.length) continue;

    const combinedText = blocks.join(" ");
    const fullSectionText = capSectionText(combinedText);

    // Tier 1: Direct literal drug mention
    if (directTerms.length > 0) {
      const excerpts = extractExcerptsFromText(combinedText, directTerms, 2);
      for (const item of excerpts) {
        directMatches.push({
          sourceDrugName: sourceDrug.name,
          targetDrugName: targetDrug.name,
          matchType: "direct",
          primaryMatchedTerm: item.primaryMatchedTerm,
          section,
          sectionLabel: SECTION_LABELS[section],
          excerpt: item.excerpt,
          fullSectionText,
          matchedTerms: item.matchedTerms,
          sourceDailyMedUrl: sourceLabel.dailyMedUrl,
        });
      }
    }

    // Tier 2: Pharmacological class-level mention
    for (const group of classGroups) {
      const excerpts = extractExcerptsFromText(combinedText, group.terms, 1);
      for (const item of excerpts) {
        classMatches.push({
          sourceDrugName: sourceDrug.name,
          targetDrugName: targetDrug.name,
          matchType: "class",
          matchedClass: group.className,
          primaryMatchedTerm: item.primaryMatchedTerm,
          section,
          sectionLabel: SECTION_LABELS[section],
          excerpt: item.excerpt,
          fullSectionText,
          matchedTerms: item.matchedTerms,
          sourceDailyMedUrl: sourceLabel.dailyMedUrl,
        });
      }
    }
  }

  // Present direct mentions before class-level mentions; cap class excerpts per direction for readability
  return [...directMatches, ...classMatches.slice(0, 3)];
}

function trimBoxedWarning(text: string | null): string | null {
  if (!text) return null;
  const cleaned = text.replace(/^WARNING:\s*/i, "").trim();
  if (cleaned.length <= 520) return cleaned;
  const cutoff = cleaned.lastIndexOf(". ", 520);
  if (cutoff > 220) {
    return `${cleaned.slice(0, cutoff + 1)} …`;
  }
  return `${cleaned.slice(0, 520).trim()}…`;
}

function resolvePairMatchType(matches: LabelExcerptMatch[]): PairMatchType {
  const hasDirect = matches.some((m) => m.matchType === "direct");
  const hasClass = matches.some((m) => m.matchType === "class");

  if (hasDirect && hasClass) return "both";
  if (hasDirect) return "direct";
  if (hasClass) return "class";
  return "none";
}

export function buildInteractionReport(
  drugs: SelectedDrug[],
  labels: DrugLabelRecord[],
  region: Region = "us"
): CheckInteractionsResponse {
  const pairs: PairInteractionResult[] = [];

  for (let i = 0; i < drugs.length; i++) {
    for (let j = i + 1; j < drugs.length; j++) {
      const drugA = drugs[i];
      const drugB = drugs[j];
      const labelA = labels[i];
      const labelB = labels[j];

      const matchesAtoB = findDirectionalMatches(
        drugA,
        labelA,
        drugB,
        labelB,
        region
      );
      const matchesBtoA = findDirectionalMatches(
        drugB,
        labelB,
        drugA,
        labelA,
        region
      );
      const allMatches = [...matchesAtoB, ...matchesBtoA].sort((a, b) => {
        if (a.matchType === b.matchType) return 0;
        return a.matchType === "direct" ? -1 : 1;
      });

      const missingLabels: string[] = [];
      if (!labelA.found) missingLabels.push(drugA.name);
      if (!labelB.found) missingLabels.push(drugB.name);

      const matchType = resolvePairMatchType(allMatches);

      let status: PairInteractionResult["status"] = "no_mention_found";
      if (matchType !== "none") {
        status = "mention_found";
      } else if (missingLabels.length > 0) {
        status = "incomplete_data";
      }

      pairs.push({
        pairId: `${drugA.rxcui || drugA.slug || drugA.normalizedName}__${drugB.rxcui || drugB.slug || drugB.normalizedName}`,
        drugA,
        drugB,
        status,
        matchType,
        matches: allMatches,
        missingLabels,
      });
    }
  }

  // Sort pairs with actionable findings first: both -> direct -> class -> incomplete -> none
  const matchTypeRank: Record<PairMatchType, number> = {
    both: 0,
    direct: 1,
    class: 2,
    none: 3,
  };

  pairs.sort((a, b) => {
    const rankDiff = matchTypeRank[a.matchType] - matchTypeRank[b.matchType];
    if (rankDiff !== 0) return rankDiff;
    const statusRank = { mention_found: 0, incomplete_data: 1, no_mention_found: 2 };
    return statusRank[a.status] - statusRank[b.status];
  });

  const drugsSummary = drugs.map((drug, idx) => {
    const label = labels[idx];
    return {
      rxcui: drug.rxcui,
      slug: label.slug ?? drug.slug,
      name: drug.name,
      normalizedName: drug.normalizedName,
      foundInOpenFda: label.found,
      genericNames: label.genericNames,
      brandNames: label.brandNames,
      pharmClasses: label.pharmClasses,
      setId: label.setId,
      dailyMedUrl: label.dailyMedUrl,
      hasBoxedWarning: label.hasBoxedWarning,
      boxedWarningExcerpt: trimBoxedWarning(label.boxedWarningText),
      effectiveTime: label.effectiveTime,
      errorCode: label.errorCode,
      errorMessage: label.errorMessage,
    };
  });

  return {
    region,
    checkedAt: new Date().toISOString(),
    drugs: drugsSummary,
    pairs,
    summary: {
      totalDrugs: drugs.length,
      totalPairs: pairs.length,
      pairsWithMentions: pairs.filter((p) => p.status === "mention_found").length,
      directMentionPairs: pairs.filter(
        (p) => p.matchType === "direct" || p.matchType === "both"
      ).length,
      classMentionPairs: pairs.filter(
        (p) => p.matchType === "class" || p.matchType === "both"
      ).length,
      drugsWithBoxedWarning: drugsSummary.filter((d) => d.hasBoxedWarning).length,
      drugsNotFound: drugsSummary.filter((d) => !d.foundInOpenFda).length,
      rateLimited: labels.some((l) => l.errorCode === "RATE_LIMITED"),
    },
  };
}
