import type { Region } from "./types";

export interface PharmClassTermGroup {
  className: string;
  terms: string[];
}

interface SynonymRule {
  /** Substrings matched accent- and case-insensitively against the cleaned class name */
  matchPatterns: string[];
  /** Clinical acronyms and synonyms commonly used in US FDA drug label prose */
  synonyms: string[];
  /** Clinical acronyms and synonyms commonly used in Brazilian ANVISA bula prose */
  ptSynonyms: string[];
  /** Common Portuguese active-ingredient roots for fallback class inference when bula metadata omits class */
  ptDrugRoots?: string[];
  /** Display label in Portuguese when inferred */
  ptClassName: string;
}

export function foldDiacritics(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

const PHARM_CLASS_SYNONYMS: SynonymRule[] = [
  {
    matchPatterns: [
      "selective serotonin reuptake inhibitor",
      "inibidor seletivo da recaptacao de serotonina",
      "inibidores seletivos da recaptacao de serotonina",
      "isrs",
      "ssri",
    ],
    synonyms: [
      "SSRI",
      "SSRIs",
      "selective serotonin reuptake inhibitor",
      "selective serotonin reuptake inhibitors",
    ],
    ptSynonyms: [
      "ISRS",
      "SSRI",
      "SSRIs",
      "inibidor seletivo da recaptação de serotonina",
      "inibidores seletivos da recaptação de serotonina",
      "inibidor da recaptação de serotonina",
      "inibidores da recaptação de serotonina",
    ],
    ptDrugRoots: [
      "escitalopram",
      "citalopram",
      "fluoxetina",
      "sertralina",
      "paroxetina",
      "fluvoxamina",
    ],
    ptClassName: "Inibidor seletivo da recaptação de serotonina (ISRS)",
  },
  {
    matchPatterns: [
      "nonsteroidal anti-inflammatory",
      "non-steroidal anti-inflammatory",
      "anti-inflamatorio nao esteroidal",
      "anti-inflamatorios nao esteroidais",
      "anti-inflamatorio nao esteroide",
      "anti-inflamatorios nao esteroides",
      "antiinflamatorio nao esteroidal",
      "aine",
      "nsaid",
    ],
    synonyms: [
      "NSAID",
      "NSAIDs",
      "nonsteroidal anti-inflammatory",
      "non-steroidal anti-inflammatory",
    ],
    ptSynonyms: [
      "AINE",
      "AINEs",
      "AINES",
      "anti-inflamatório não esteroidal",
      "anti-inflamatórios não esteroidais",
      "anti-inflamatório não esteroide",
      "anti-inflamatórios não esteroides",
      "antiinflamatório não esteroidal",
      "antiinflamatórios não esteroidais",
    ],
    ptDrugRoots: [
      "ibuprofeno",
      "diclofenaco",
      "naproxeno",
      "cetoprofeno",
      "nimesulida",
      "meloxicam",
      "piroxicam",
      "celecoxibe",
      "etoricoxibe",
      "indometacina",
      "tenoxicam",
      "aceclofenaco",
      "cetorolaco",
      "acido mefenamico",
    ],
    ptClassName: "Anti-inflamatório não esteroidal (AINE)",
  },
  {
    matchPatterns: [
      "serotonin and norepinephrine reuptake inhibitor",
      "serotonin-norepinephrine reuptake inhibitor",
      "inibidor da recaptacao de serotonina e noradrenalina",
      "irsn",
      "snri",
    ],
    synonyms: [
      "SNRI",
      "SNRIs",
      "serotonin and norepinephrine reuptake inhibitor",
      "serotonin-norepinephrine reuptake inhibitor",
    ],
    ptSynonyms: [
      "IRSN",
      "SNRI",
      "SNRIs",
      "inibidor da recaptação de serotonina e noradrenalina",
      "inibidores da recaptação de serotonina e noradrenalina",
    ],
    ptDrugRoots: ["venlafaxina", "desvenlafaxina", "duloxetina"],
    ptClassName: "Inibidor da recaptação de serotonina e noradrenalina (IRSN)",
  },
  {
    matchPatterns: [
      "monoamine oxidase inhibitor",
      "inibidor da monoaminoxidase",
      "inibidor da mao",
      "imao",
      "maoi",
    ],
    synonyms: [
      "MAOI",
      "MAOIs",
      "monoamine oxidase inhibitor",
      "monoamine oxidase inhibitors",
    ],
    ptSynonyms: [
      "IMAO",
      "IMAOs",
      "inibidor da MAO",
      "inibidores da MAO",
      "inibidor da monoaminoxidase",
      "inibidores da monoaminoxidase",
    ],
    ptDrugRoots: ["tranilcipromina", "moclobemida", "selegilina", "rasagilina"],
    ptClassName: "Inibidor da monoaminoxidase (IMAO)",
  },
  {
    matchPatterns: [
      "angiotensin converting enzyme inhibitor",
      "inibidor da enzima conversora de angiotensina",
      "inibidor da eca",
      "ieca",
    ],
    synonyms: [
      "ACE inhibitor",
      "ACE inhibitors",
      "angiotensin converting enzyme inhibitor",
    ],
    ptSynonyms: [
      "IECA",
      "IECAs",
      "inibidor da ECA",
      "inibidores da ECA",
      "inibidor da enzima conversora de angiotensina",
      "inibidores da enzima conversora de angiotensina",
    ],
    ptDrugRoots: ["enalapril", "captopril", "lisinopril", "ramipril", "perindopril"],
    ptClassName: "Inibidor da ECA (IECA)",
  },
  {
    matchPatterns: [
      "beta-adrenergic blocker",
      "beta-blocker",
      "beta adrenergic blocker",
      "betabloqueador",
      "beta-bloqueador",
      "bloqueador beta",
    ],
    synonyms: [
      "beta-blocker",
      "beta-blockers",
      "beta blocker",
      "beta blockers",
      "beta-adrenergic blocker",
    ],
    ptSynonyms: [
      "betabloqueador",
      "betabloqueadores",
      "beta-bloqueador",
      "beta-bloqueadores",
      "bloqueador beta-adrenérgico",
      "bloqueadores beta-adrenérgicos",
    ],
    ptDrugRoots: [
      "propranolol",
      "atenolol",
      "metoprolol",
      "carvedilol",
      "bisoprolol",
      "nebivolol",
    ],
    ptClassName: "Betabloqueador",
  },
  {
    matchPatterns: ["benzodiazepine", "benzodiazepinico", "benzodiazepinicos"],
    synonyms: ["benzodiazepine", "benzodiazepines"],
    ptSynonyms: ["benzodiazepínico", "benzodiazepínicos", "benzodiazepina", "benzodiazepinas"],
    ptDrugRoots: [
      "diazepam",
      "clonazepam",
      "alprazolam",
      "lorazepam",
      "bromazepam",
      "midazolam",
      "nitrazepam",
    ],
    ptClassName: "Benzodiazepínico",
  },
  {
    matchPatterns: [
      "opioid agonist",
      "opioid analgesic",
      "opioide",
      "opioides",
      "analgesico opioide",
    ],
    synonyms: ["opioid", "opioids", "opioid agonist", "opioid analgesics"],
    ptSynonyms: [
      "opioide",
      "opioides",
      "opióide",
      "opióides",
      "analgésico opioide",
      "analgésicos opioides",
    ],
    ptDrugRoots: [
      "tramadol",
      "codeina",
      "morfina",
      "oxicodona",
      "fentanila",
      "metadona",
      "buprenorfina",
    ],
    ptClassName: "Opioide",
  },
  {
    matchPatterns: [
      "hmg-coa reductase inhibitor",
      "estatina",
      "estatinas",
      "inibidor da hmg-coa redutase",
    ],
    synonyms: [
      "statin",
      "statins",
      "HMG-CoA reductase inhibitor",
      "HMG-CoA reductase inhibitors",
    ],
    ptSynonyms: [
      "estatina",
      "estatinas",
      "inibidor da HMG-CoA redutase",
      "inibidores da HMG-CoA redutase",
    ],
    ptDrugRoots: [
      "sinvastatina",
      "atorvastatina",
      "rosuvastatina",
      "pravastatina",
      "pitavastatina",
      "lovastatina",
    ],
    ptClassName: "Estatina",
  },
  {
    matchPatterns: [
      "anticoagulant",
      "vitamin k antagonist",
      "anticoagulante",
      "anticoagulantes",
      "antagonista da vitamina k",
    ],
    synonyms: [
      "anticoagulant",
      "anticoagulants",
      "vitamin K antagonist",
      "oral anticoagulant",
      "oral anticoagulants",
    ],
    ptSynonyms: [
      "anticoagulante",
      "anticoagulantes",
      "anticoagulante oral",
      "anticoagulantes orais",
      "antagonista da vitamina K",
      "antagonistas da vitamina K",
      "cumarínico",
      "cumarínicos",
    ],
    ptDrugRoots: [
      "varfarina",
      "rivaroxabana",
      "apixabana",
      "dabigatrana",
      "edoxabana",
      "enoxaparina",
      "heparina",
    ],
    ptClassName: "Anticoagulante",
  },
  {
    matchPatterns: [
      "corticosteroid",
      "corticosteroide",
      "corticosteroides",
      "corticoide",
      "corticoides",
      "glicocorticoide",
    ],
    synonyms: ["corticosteroid", "corticosteroids"],
    ptSynonyms: [
      "corticosteroide",
      "corticosteroides",
      "corticoide",
      "corticoides",
      "glicocorticoide",
      "glicocorticoides",
    ],
    ptDrugRoots: [
      "prednisona",
      "prednisolona",
      "dexametasona",
      "hidrocortisona",
      "betametasona",
      "metilprednisolona",
    ],
    ptClassName: "Corticosteroide",
  },
  {
    matchPatterns: [
      "proton pump inhibitor",
      "inibidor da bomba de protons",
      "inibidores da bomba de protons",
      "ibp",
      "ppi",
    ],
    synonyms: [
      "PPI",
      "PPIs",
      "proton pump inhibitor",
      "proton pump inhibitors",
    ],
    ptSynonyms: [
      "IBP",
      "IBPs",
      "inibidor da bomba de prótons",
      "inibidores da bomba de prótons",
    ],
    ptDrugRoots: [
      "omeprazol",
      "pantoprazol",
      "esomeprazol",
      "lansoprazol",
      "rabeprazol",
      "dexlansoprazol",
    ],
    ptClassName: "Inibidor da bomba de prótons (IBP)",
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
 * Normalizes and deduplicates raw `openfda.pharm_class_epc` or ANVISA class values.
 */
export function extractPharmClasses(rawClasses?: string[]): string[] {
  if (!Array.isArray(rawClasses)) return [];

  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const entry of rawClasses) {
    const value = cleanEpcName(entry);
    if (!value) continue;
    const key = foldDiacritics(value).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(value);
  }

  return cleaned;
}

/**
 * Infers well-known pharmacological classes from a Brazilian active ingredient name
 * when the ANVISA / Prescri bula response does not include a structured pharmacologic class.
 */
export function inferPortuguesePharmClasses(names: string[]): string[] {
  const inferred = new Set<string>();
  const foldedNames = names
    .map((n) => foldDiacritics(n).toLowerCase().trim())
    .filter(Boolean);

  for (const rule of PHARM_CLASS_SYNONYMS) {
    if (!rule.ptDrugRoots || rule.ptDrugRoots.length === 0) continue;
    const matched = foldedNames.some((name) =>
      rule.ptDrugRoots!.some((root) => name.includes(root))
    );
    if (matched) {
      inferred.add(rule.ptClassName);
    }
  }

  return Array.from(inferred);
}

/**
 * Expands a drug's cleaned pharmacologic classes into searchable label acronyms and synonyms.
 * Longer terms are sorted first so multi-word phrases take precedence in regex matching.
 */
export function getClassSearchTermGroups(
  pharmClasses: string[],
  region: Region = "us"
): PharmClassTermGroup[] {
  const groups: PharmClassTermGroup[] = [];

  for (const className of pharmClasses) {
    const foldedClass = foldDiacritics(className).toLowerCase();
    const termSet = new Set<string>();

    // Always include the cleaned class name itself if it's meaningful
    if (className.length >= 4) {
      termSet.add(className);
    }

    for (const rule of PHARM_CLASS_SYNONYMS) {
      if (rule.matchPatterns.some((pattern) => foldedClass.includes(pattern))) {
        const list = region === "br" ? rule.ptSynonyms : rule.synonyms;
        for (const synonym of list) {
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
