import { stripSaltSuffix } from "./rxnorm";
import type {
  CheckInteractionsResponse,
  DrugLabelRecord,
  LabelExcerptMatch,
  LabelSectionKey,
  PairInteractionResult,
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds candidate search terms for a target drug (normalized name, salt-stripped root,
 * FDA generic names, and recognizable brand names) to detect mentions inside another drug's label.
 */
function buildSearchTerms(drug: SelectedDrug, label?: DrugLabelRecord): string[] {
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
      // Handle combination products gently by adding individual ingredients >= 4 chars
      for (const part of generic.split(/[,/;+]/)) {
        addCandidate(part);
      }
    }
    for (const brand of label.brandNames.slice(0, 3)) {
      const cleanBrand = brand.trim().toLowerCase();
      // Only include single-word brand names of reasonable length to avoid noisy phrases
      if (cleanBrand.length >= 5 && !/\s/.test(cleanBrand)) {
        rawCandidates.add(cleanBrand);
      }
    }
  }

  // Sort longest first so multi-word matches take precedence over shorter substrings
  return Array.from(rawCandidates).sort((a, b) => b.length - a.length);
}

/**
 * Extracts readable, sentence-aware excerpts around regex matches in an FDA label section.
 */
function extractExcerptsFromText(
  text: string,
  terms: string[],
  maxExcerpts = 2
): Array<{ excerpt: string; matchedTerms: string[] }> {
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

  const results: Array<{ excerpt: string; matchedTerms: string[] }> = [];
  const usedRanges: Array<[number, number]> = [];

  for (const m of matches) {
    if (results.length >= maxExcerpts) break;

    // Skip if this match falls inside an excerpt window we already captured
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
      if (sentenceStart !== -1 && sentenceStart >= start - 40 && sentenceStart < m.index - 10) {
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

    // Collect all unique terms matched inside this snippet
    const snippetTerms = new Set<string>();
    const snippetRegex = new RegExp(`\\b(${terms.map(escapeRegex).join("|")})\\b`, "gi");
    let innerMatch: RegExpExecArray | null;
    while ((innerMatch = snippetRegex.exec(snippet)) !== null) {
      snippetTerms.add(innerMatch[0].toLowerCase());
    }

    results.push({
      excerpt: snippet,
      matchedTerms: Array.from(snippetTerms),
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

  const terms = buildSearchTerms(targetDrug, targetLabel);
  if (terms.length === 0) return [];

  const matches: LabelExcerptMatch[] = [];

  for (const section of SEARCHABLE_SECTIONS) {
    const blocks = sourceLabel.sections[section];
    if (!blocks.length) continue;

    const combinedText = blocks.join(" ");
    const excerpts = extractExcerptsFromText(combinedText, terms, 2);

    for (const item of excerpts) {
      matches.push({
        sourceDrugName: sourceDrug.name,
        targetDrugName: targetDrug.name,
        section,
        sectionLabel: SECTION_LABELS[section],
        excerpt: item.excerpt,
        matchedTerms: item.matchedTerms,
      });
    }
  }

  return matches;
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

export function buildInteractionReport(
  drugs: SelectedDrug[],
  labels: DrugLabelRecord[]
): CheckInteractionsResponse {
  const labelMap = new Map<string, DrugLabelRecord>();
  drugs.forEach((drug, idx) => {
    labelMap.set(drug.rxcui || drug.normalizedName, labels[idx]);
  });

  const pairs: PairInteractionResult[] = [];

  for (let i = 0; i < drugs.length; i++) {
    for (let j = i + 1; j < drugs.length; j++) {
      const drugA = drugs[i];
      const drugB = drugs[j];
      const labelA = labels[i];
      const labelB = labels[j];

      const matchesAtoB = findDirectionalMatches(drugA, labelA, drugB, labelB);
      const matchesBtoA = findDirectionalMatches(drugB, labelB, drugA, labelA);
      const allMatches = [...matchesAtoB, ...matchesBtoA];

      const missingLabels: string[] = [];
      if (!labelA.found) missingLabels.push(drugA.name);
      if (!labelB.found) missingLabels.push(drugB.name);

      let status: PairInteractionResult["status"] = "no_direct_mention";
      if (allMatches.length > 0) {
        status = "mention_found";
      } else if (missingLabels.length > 0) {
        status = "incomplete_data";
      }

      pairs.push({
        pairId: `${drugA.rxcui || drugA.normalizedName}__${drugB.rxcui || drugB.normalizedName}`,
        drugA,
        drugB,
        status,
        matches: allMatches,
        missingLabels,
      });
    }
  }

  // Sort pairs with mentions first so the clinician/user sees actionable findings immediately
  pairs.sort((a, b) => {
    const rank = { mention_found: 0, incomplete_data: 1, no_direct_mention: 2 };
    return rank[a.status] - rank[b.status];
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
      drugsWithBoxedWarning: drugsSummary.filter((d) => d.hasBoxedWarning).length,
      drugsNotFound: drugsSummary.filter((d) => !d.foundInOpenFda).length,
      rateLimited: labels.some((l) => l.errorCode === "RATE_LIMITED"),
    },
  };
}
