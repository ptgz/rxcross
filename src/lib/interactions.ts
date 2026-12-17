import { getClassSearchTermGroups } from "./pharm-classes";
import { stripSaltSuffix } from "./rxnorm";
import type {
  CheckInteractionsResponse,
  DrugLabelRecord,
  LabelExcerptMatch,
  LabelSectionKey,
  PairInteractionResult,
  PairMatchType,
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
 * Builds candidate literal search terms for a target drug (normalized name, salt-stripped root,
 * FDA generic names, and recognizable single-word brand names).
 */
function buildDirectSearchTerms(
  drug: SelectedDrug,
  label?: DrugLabelRecord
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
 * Extracts readable, sentence-aware excerpts around word-boundary regex matches
 * in an FDA label section.
 */
function extractExcerptsFromText(
  text: string,
  terms: string[],
  maxExcerpts = 2
): Array<{ excerpt: string; matchedTerms: string[]; primaryMatchedTerm: string }> {
  if (!text || terms.length === 0) return [];

  const pattern = new RegExp(`\\b(${terms.map(escapeRegex).join("|")})\\b`, "gi");
  const matches: Array<{ index: number; end: number; term: string }> = [];

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    matches.push({
      index: match.index,
      end: match.index + match[0].length,
      term: match[0],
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

    const snippetTerms = new Set<string>();
    const snippetRegex = new RegExp(
      `\\b(${terms.map(escapeRegex).join("|")})\\b`,
      "gi"
    );
    let innerMatch: RegExpExecArray | null;
    while ((innerMatch = snippetRegex.exec(snippet)) !== null) {
      snippetTerms.add(innerMatch[0].toLowerCase());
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
  targetLabel?: DrugLabelRecord
): LabelExcerptMatch[] {
  if (!sourceLabel.found) return [];

  const directTerms = buildDirectSearchTerms(targetDrug, targetLabel);
  const classGroups =
    targetLabel?.found && targetLabel.pharmClasses.length > 0
      ? getClassSearchTermGroups(targetLabel.pharmClasses)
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

    // Tier 2: Pharmacological class-level mention (openFDA pharm_class_epc)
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
  labels: DrugLabelRecord[]
): CheckInteractionsResponse {
  const pairs: PairInteractionResult[] = [];

  for (let i = 0; i < drugs.length; i++) {
    for (let j = i + 1; j < drugs.length; j++) {
      const drugA = drugs[i];
      const drugB = drugs[j];
      const labelA = labels[i];
      const labelB = labels[j];

      const matchesAtoB = findDirectionalMatches(drugA, labelA, drugB, labelB);
      const matchesBtoA = findDirectionalMatches(drugB, labelB, drugA, labelA);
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
        pairId: `${drugA.rxcui || drugA.normalizedName}__${drugB.rxcui || drugB.normalizedName}`,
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
