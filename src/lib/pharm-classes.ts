export interface PharmClassTermGroup {
  className: string;
  terms: string[];
}

interface SynonymRule {
  /** Substrings matched case-insensitively against the cleaned openFDA EPC name */
  matchPatterns: string[];
  /** Clinical acronyms and synonyms commonly used in FDA drug label prose */
  synonyms: string[];
}

const PHARM_CLASS_SYNONYMS: SynonymRule[] = [
  {
    matchPatterns: ["selective serotonin reuptake inhibitor"],
    synonyms: [
      "SSRI",
      "SSRIs",
      "selective serotonin reuptake inhibitor",
      "selective serotonin reuptake inhibitors",
    ],
  },
  {
    matchPatterns: [
      "nonsteroidal anti-inflammatory",
      "non-steroidal anti-inflammatory",
    ],
    synonyms: [
      "NSAID",
      "NSAIDs",
      "nonsteroidal anti-inflammatory",
      "non-steroidal anti-inflammatory",
    ],
  },
  {
    matchPatterns: [
      "serotonin and norepinephrine reuptake inhibitor",
      "serotonin-norepinephrine reuptake inhibitor",
    ],
    synonyms: [
      "SNRI",
      "SNRIs",
      "serotonin and norepinephrine reuptake inhibitor",
      "serotonin-norepinephrine reuptake inhibitor",
    ],
  },
  {
    matchPatterns: ["monoamine oxidase inhibitor"],
    synonyms: [
      "MAOI",
      "MAOIs",
      "monoamine oxidase inhibitor",
      "monoamine oxidase inhibitors",
    ],
  },
  {
    matchPatterns: ["angiotensin converting enzyme inhibitor"],
    synonyms: [
      "ACE inhibitor",
      "ACE inhibitors",
      "angiotensin converting enzyme inhibitor",
    ],
  },
  {
    matchPatterns: ["beta-adrenergic blocker", "beta-blocker", "beta adrenergic blocker"],
    synonyms: [
      "beta-blocker",
      "beta-blockers",
      "beta blocker",
      "beta blockers",
      "beta-adrenergic blocker",
    ],
  },
  {
    matchPatterns: ["benzodiazepine"],
    synonyms: ["benzodiazepine", "benzodiazepines"],
  },
  {
    matchPatterns: ["opioid agonist", "opioid analgesic"],
    synonyms: ["opioid", "opioids", "opioid agonist", "opioid analgesics"],
  },
  {
    matchPatterns: ["hmg-coa reductase inhibitor"],
    synonyms: [
      "statin",
      "statins",
      "HMG-CoA reductase inhibitor",
      "HMG-CoA reductase inhibitors",
    ],
  },
  {
    matchPatterns: ["anticoagulant", "vitamin k antagonist"],
    synonyms: [
      "anticoagulant",
      "anticoagulants",
      "vitamin K antagonist",
      "oral anticoagulant",
      "oral anticoagulants",
    ],
  },
  {
    matchPatterns: ["corticosteroid"],
    synonyms: ["corticosteroid", "corticosteroids"],
  },
  {
    matchPatterns: ["proton pump inhibitor"],
    synonyms: [
      "PPI",
      "PPIs",
      "proton pump inhibitor",
      "proton pump inhibitors",
    ],
  },
];

/**
 * Strips the trailing `[EPC]` tag from openFDA `pharm_class_epc` entries
 * (e.g., "Selective Serotonin Reuptake Inhibitor [EPC]" -> "Selective Serotonin Reuptake Inhibitor").
 */
export function cleanEpcName(raw: string): string {
  return raw
    .replace(/\s*\[EPC\]\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normalizes and deduplicates raw `openfda.pharm_class_epc` values.
 */
export function extractPharmClasses(rawClasses?: string[]): string[] {
  if (!Array.isArray(rawClasses)) return [];

  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const entry of rawClasses) {
    const value = cleanEpcName(entry);
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(value);
  }

  return cleaned;
}

/**
 * Expands a drug's cleaned EPC classes into searchable label acronyms and synonyms.
 * Longer terms are sorted first so multi-word phrases take precedence in regex matching.
 */
export function getClassSearchTermGroups(
  pharmClasses: string[]
): PharmClassTermGroup[] {
  const groups: PharmClassTermGroup[] = [];

  for (const className of pharmClasses) {
    const lowerClass = className.toLowerCase();
    const termSet = new Set<string>();

    // Always include the cleaned EPC name itself if it's meaningful
    if (className.length >= 4) {
      termSet.add(className);
    }

    for (const rule of PHARM_CLASS_SYNONYMS) {
      if (rule.matchPatterns.some((pattern) => lowerClass.includes(pattern))) {
        for (const synonym of rule.synonyms) {
          termSet.add(synonym);
        }
      }
    }

    const sortedTerms = Array.from(termSet).sort((a, b) => b.length - a.length);
    if (sortedTerms.length > 0) {
      groups.push({
        className,
        terms: sortedTerms,
      });
    }
  }

  return groups;
}
