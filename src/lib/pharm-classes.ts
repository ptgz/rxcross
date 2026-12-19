import { escapeRegex, foldDiacritics } from "./text-matching";
import type { Region } from "./types";

export { foldDiacritics };

export type CuratedPharmClassId =
  | "pde5_inhibitor"
  | "ssri"
  | "nsaid"
  | "snri"
  | "maoi"
  | "ace_inhibitor"
  | "arb"
  | "beta_blocker"
  | "benzodiazepine"
  | "opioid"
  | "statin"
  | "anticoagulant"
  | "corticosteroid"
  | "ppi";

export interface CuratedPharmClassMatch {
  id: CuratedPharmClassId;
  label: string;
}

export interface PharmClassTermGroup {
  className: string;
  terms: string[];
}

interface SynonymRule {
  id: CuratedPharmClassId;
  /** Whether sharing this class across two distinct drugs triggers a therapeutic duplication alert */
  duplicationAlert: boolean;
  /** Substrings matched accent- and case-insensitively against the cleaned class name */
  matchPatterns: string[];
  /** Clinical acronyms and synonyms commonly used in US FDA drug label prose */
  synonyms: string[];
  /** Clinical acronyms and synonyms commonly used in Brazilian ANVISA bula prose */
  ptSynonyms: string[];
  /** Common English active-ingredient roots for fallback class identification */
  enDrugRoots?: string[];
  /** Common Portuguese active-ingredient roots for fallback class inference when bula metadata omits class */
  ptDrugRoots?: string[];
  /** Display label in English */
  enClassName: string;
  /** Display label in Portuguese when inferred */
  ptClassName: string;
}

const PHARM_CLASS_SYNONYMS: SynonymRule[] = [
  {
    id: "pde5_inhibitor",
    duplicationAlert: true,
    matchPatterns: [
      "pde5 inhibitor",
      "pde5 inhibitors",
      "pde-5 inhibitor",
      "pde-5 inhibitors",
      "phosphodiesterase type 5",
      "phosphodiesterase-5",
      "phosphodiesterase 5",
      "inibidor da pde5",
      "inibidores da pde5",
      "inibidor da pde-5",
      "inibidores da pde-5",
      "fosfodiesterase tipo 5",
      "fosfodiesterase-5",
      "fosfodiesterase 5",
    ],
    synonyms: [
      "PDE5 inhibitor",
      "PDE5 inhibitors",
      "PDE-5 inhibitor",
      "phosphodiesterase type 5",
      "phosphodiesterase-5",
    ],
    ptSynonyms: [
      "inibidor da PDE5",
      "inibidores da PDE5",
      "inibidor da PDE-5",
      "inibidores da PDE-5",
      "fosfodiesterase tipo 5",
      "fosfodiesterase-5",
    ],
    enDrugRoots: [
      "sildenafil",
      "tadalafil",
      "vardenafil",
      "avanafil",
      "lodenafil",
    ],
    ptDrugRoots: [
      "sildenafila",
      "tadalafila",
      "vardenafila",
      "avanafila",
      "lodenafila",
    ],
    enClassName: "PDE5 Inhibitor",
    ptClassName: "Inibidor da PDE5",
  },
  {
    id: "ssri",
    duplicationAlert: true,
    matchPatterns: [
      "selective serotonin reuptake inhibitor",
      "selective serotonin reuptake inhibitors",
      "serotonin reuptake inhibitor",
      "serotonin reuptake inhibitors",
      "inibidor seletivo da recaptacao de serotonina",
      "inibidores seletivos da recaptacao de serotonina",
      "isrs",
      "ssri",
      "ssris",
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
    enDrugRoots: [
      "escitalopram",
      "citalopram",
      "fluoxetine",
      "sertraline",
      "paroxetine",
      "fluvoxamine",
    ],
    ptDrugRoots: [
      "escitalopram",
      "citalopram",
      "fluoxetina",
      "sertralina",
      "paroxetina",
      "fluvoxamina",
    ],
    enClassName: "SSRI",
    ptClassName: "Inibidor seletivo da recaptação de serotonina (ISRS)",
  },
  {
    id: "nsaid",
    duplicationAlert: true,
    matchPatterns: [
      "nonsteroidal anti-inflammatory",
      "non-steroidal anti-inflammatory",
      "anti-inflamatorio nao esteroidal",
      "anti-inflamatorios nao esteroidais",
      "anti-inflamatorio nao esteroide",
      "anti-inflamatorios nao esteroides",
      "antiinflamatorio nao esteroidal",
      "antiinflamatorios nao esteroidais",
      "aine",
      "aines",
      "nsaid",
      "nsaids",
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
    enDrugRoots: [
      "ibuprofen",
      "diclofenac",
      "naproxen",
      "ketoprofen",
      "meloxicam",
      "piroxicam",
      "celecoxib",
      "etoricoxib",
      "indomethacin",
      "ketorolac",
      "mefenamic acid",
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
    enClassName: "NSAID",
    ptClassName: "Anti-inflamatório não esteroidal (AINE)",
  },
  {
    id: "snri",
    duplicationAlert: true,
    matchPatterns: [
      "serotonin and norepinephrine reuptake inhibitor",
      "serotonin and norepinephrine reuptake inhibitors",
      "serotonin-norepinephrine reuptake inhibitor",
      "serotonin-norepinephrine reuptake inhibitors",
      "inibidor da recaptacao de serotonina e noradrenalina",
      "inibidores da recaptacao de serotonina e noradrenalina",
      "irsn",
      "snri",
      "snris",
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
    enDrugRoots: ["venlafaxine", "desvenlafaxine", "duloxetine"],
    ptDrugRoots: ["venlafaxina", "desvenlafaxina", "duloxetina"],
    enClassName: "SNRI",
    ptClassName: "Inibidor da recaptação de serotonina e noradrenalina (IRSN)",
  },
  {
    id: "maoi",
    duplicationAlert: true,
    matchPatterns: [
      "monoamine oxidase inhibitor",
      "monoamine oxidase inhibitors",
      "inibidor da monoaminoxidase",
      "inibidores da monoaminoxidase",
      "inibidor da mao",
      "inibidores da mao",
      "imao",
      "imaos",
      "maoi",
      "maois",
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
    enDrugRoots: ["tranylcypromine", "moclobemide", "selegiline", "rasagiline"],
    ptDrugRoots: ["tranilcipromina", "moclobemida", "selegilina", "rasagilina"],
    enClassName: "MAOI",
    ptClassName: "Inibidor da monoaminoxidase (IMAO)",
  },
  {
    id: "ace_inhibitor",
    duplicationAlert: true,
    matchPatterns: [
      "angiotensin converting enzyme inhibitor",
      "angiotensin converting enzyme inhibitors",
      "inibidor da enzima conversora de angiotensina",
      "inibidores da enzima conversora de angiotensina",
      "inibidor da eca",
      "inibidores da eca",
      "ieca",
      "iecas",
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
    enDrugRoots: ["enalapril", "captopril", "lisinopril", "ramipril", "perindopril"],
    ptDrugRoots: ["enalapril", "captopril", "lisinopril", "ramipril", "perindopril"],
    enClassName: "ACE Inhibitor",
    ptClassName: "Inibidor da ECA (IECA)",
  },
  {
    id: "arb",
    duplicationAlert: true,
    matchPatterns: [
      "angiotensin 2 receptor blocker",
      "angiotensin 2 receptor blockers",
      "angiotensin ii receptor blocker",
      "angiotensin ii receptor blockers",
      "angiotensin receptor blocker",
      "angiotensin receptor blockers",
      "bloqueador do receptor de angiotensina",
      "bloqueadores do receptor de angiotensina",
      "antagonista do receptor de angiotensina",
      "antagonistas do receptor de angiotensina",
    ],
    synonyms: [
      "ARB",
      "ARBs",
      "angiotensin II receptor blocker",
      "angiotensin receptor blocker",
    ],
    ptSynonyms: [
      "BRA",
      "BRAs",
      "bloqueador do receptor de angiotensina",
      "antagonista do receptor de angiotensina II",
    ],
    enDrugRoots: [
      "losartan",
      "valsartan",
      "irbesartan",
      "candesartan",
      "olmesartan",
      "telmisartan",
    ],
    ptDrugRoots: [
      "losartana",
      "valsartana",
      "irbesartana",
      "candesartana",
      "olmesartana",
      "telmisartana",
    ],
    enClassName: "Angiotensin II Receptor Blocker (ARB)",
    ptClassName: "Bloqueador do receptor de angiotensina (BRA)",
  },
  {
    id: "beta_blocker",
    duplicationAlert: true,
    matchPatterns: [
      "beta-adrenergic blocker",
      "beta-adrenergic blockers",
      "beta-blocker",
      "beta-blockers",
      "beta adrenergic blocker",
      "beta adrenergic blockers",
      "betabloqueador",
      "betabloqueadores",
      "beta-bloqueador",
      "beta-bloqueadores",
      "bloqueador beta",
      "bloqueadores beta",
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
    enDrugRoots: [
      "propranolol",
      "atenolol",
      "metoprolol",
      "carvedilol",
      "bisoprolol",
      "nebivolol",
    ],
    ptDrugRoots: [
      "propranolol",
      "atenolol",
      "metoprolol",
      "carvedilol",
      "bisoprolol",
      "nebivolol",
    ],
    enClassName: "Beta-Blocker",
    ptClassName: "Betabloqueador",
  },
  {
    id: "benzodiazepine",
    duplicationAlert: true,
    matchPatterns: [
      "benzodiazepine",
      "benzodiazepines",
      "benzodiazepinico",
      "benzodiazepinicos",
    ],
    synonyms: ["benzodiazepine", "benzodiazepines"],
    ptSynonyms: ["benzodiazepínico", "benzodiazepínicos", "benzodiazepina", "benzodiazepinas"],
    enDrugRoots: [
      "diazepam",
      "clonazepam",
      "alprazolam",
      "lorazepam",
      "bromazepam",
      "midazolam",
      "nitrazepam",
    ],
    ptDrugRoots: [
      "diazepam",
      "clonazepam",
      "alprazolam",
      "lorazepam",
      "bromazepam",
      "midazolam",
      "nitrazepam",
    ],
    enClassName: "Benzodiazepine",
    ptClassName: "Benzodiazepínico",
  },
  {
    id: "opioid",
    duplicationAlert: true,
    matchPatterns: [
      "opioid agonist",
      "opioid agonists",
      "opioid analgesic",
      "opioid analgesics",
      "opioide",
      "opioides",
      "analgesico opioide",
      "analgesicos opioides",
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
    enDrugRoots: [
      "tramadol",
      "codeine",
      "morphine",
      "oxycodone",
      "fentanyl",
      "methadone",
      "buprenorphine",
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
    enClassName: "Opioid",
    ptClassName: "Opioide",
  },
  {
    id: "statin",
    duplicationAlert: true,
    matchPatterns: [
      "hmg-coa reductase inhibitor",
      "hmg-coa reductase inhibitors",
      "estatina",
      "estatinas",
      "inibidor da hmg-coa redutase",
      "inibidores da hmg-coa redutase",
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
    enDrugRoots: [
      "simvastatin",
      "atorvastatin",
      "rosuvastatin",
      "pravastatin",
      "pitavastatin",
      "lovastatin",
    ],
    ptDrugRoots: [
      "sinvastatina",
      "atorvastatina",
      "rosuvastatina",
      "pravastatina",
      "pitavastatina",
      "lovastatina",
    ],
    enClassName: "Statin",
    ptClassName: "Estatina",
  },
  {
    id: "anticoagulant",
    duplicationAlert: true,
    matchPatterns: [
      "anticoagulant",
      "anticoagulants",
      "vitamin k antagonist",
      "vitamin k antagonists",
      "factor xa inhibitor",
      "factor xa inhibitors",
      "anticoagulante",
      "anticoagulantes",
      "antagonista da vitamina k",
      "antagonistas da vitamina k",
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
    enDrugRoots: [
      "warfarin",
      "rivaroxaban",
      "apixaban",
      "dabigatran",
      "edoxaban",
      "enoxaparin",
      "heparin",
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
    enClassName: "Anticoagulant",
    ptClassName: "Anticoagulante",
  },
  {
    id: "corticosteroid",
    duplicationAlert: false,
    matchPatterns: [
      "corticosteroid",
      "corticosteroids",
      "corticosteroide",
      "corticosteroides",
      "corticoide",
      "corticoides",
      "glicocorticoide",
      "glicocorticoides",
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
    enDrugRoots: [
      "prednisone",
      "prednisolone",
      "dexamethasone",
      "hydrocortisone",
      "betamethasone",
      "methylprednisolone",
    ],
    ptDrugRoots: [
      "prednisona",
      "prednisolona",
      "dexametasona",
      "hidrocortisona",
      "betametasona",
      "metilprednisolona",
    ],
    enClassName: "Corticosteroid",
    ptClassName: "Corticosteroide",
  },
  {
    id: "ppi",
    duplicationAlert: true,
    matchPatterns: [
      "proton pump inhibitor",
      "proton pump inhibitors",
      "inibidor da bomba de protons",
      "inibidores da bomba de protons",
      "ibp",
      "ibps",
      "ppi",
      "ppis",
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
    enDrugRoots: [
      "omeprazole",
      "pantoprazole",
      "esomeprazole",
      "lansoprazole",
      "rabeprazole",
      "dexlansoprazole",
    ],
    ptDrugRoots: [
      "omeprazol",
      "pantoprazol",
      "esomeprazol",
      "lansoprazol",
      "rabeprazol",
      "dexlansoprazol",
    ],
    enClassName: "Proton Pump Inhibitor (PPI)",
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
      rule.ptDrugRoots!.some((root) => matchesDrugRoot(name, root))
    );
    if (matched) {
      inferred.add(rule.ptClassName);
    }
  }

  return Array.from(inferred);
}

/**
 * Infers well-known pharmacological classes from an English active ingredient name
 * when the openFDA response omits or has incomplete `openfda.pharm_class_epc` metadata.
 * When `existingClasses` is supplied, skips rules already represented by an existing EPC.
 */
export function inferEnglishPharmClasses(
  names: string[],
  existingClasses: string[] = []
): string[] {
  const inferred = new Set<string>();
  const foldedNames = names
    .map((n) => foldDiacritics(n).toLowerCase().trim())
    .filter(Boolean);
  const foldedExisting = existingClasses
    .map((c) => foldDiacritics(c).toLowerCase().trim())
    .filter(Boolean);

  for (const rule of PHARM_CLASS_SYNONYMS) {
    if (!rule.enDrugRoots || rule.enDrugRoots.length === 0) continue;
    const alreadyCovered = foldedExisting.some((cls) =>
      rule.matchPatterns.some((pattern) => matchesDrugRoot(cls, pattern))
    );
    if (alreadyCovered) continue;

    const matched = foldedNames.some((name) =>
      rule.enDrugRoots!.some((root) => matchesDrugRoot(name, root))
    );
    if (matched) {
      inferred.add(rule.enClassName);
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
      if (rule.matchPatterns.some((pattern) => matchesDrugRoot(foldedClass, pattern))) {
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

function matchesDrugRoot(foldedName: string, root: string): boolean {
  const foldedRoot = foldDiacritics(root).toLowerCase().trim();
  if (!foldedRoot) return false;
  const regex = new RegExp(
    `(?<![a-z0-9])${escapeRegex(foldedRoot)}(?![a-z0-9])`
  );
  return regex.test(foldedName);
}

/**
 * Identifies curated high-signal pharmacologic classes for a drug using its
 * structured `pharmClasses` metadata and, as fallback, its ingredient names.
 */
export function identifyCuratedPharmClasses(
  names: string[],
  pharmClasses: string[],
  region: Region = "us"
): CuratedPharmClassMatch[] {
  const foldedClasses = pharmClasses
    .map((c) => foldDiacritics(c).toLowerCase().trim())
    .filter(Boolean);
  const foldedNames = names
    .map((n) => foldDiacritics(n).toLowerCase().trim())
    .filter(Boolean);

  const matches: CuratedPharmClassMatch[] = [];
  const seen = new Set<CuratedPharmClassId>();

  for (const rule of PHARM_CLASS_SYNONYMS) {
    if (!rule.duplicationAlert || seen.has(rule.id)) continue;

    const matchedByClass = foldedClasses.some((cls) =>
      rule.matchPatterns.some((pattern) => matchesDrugRoot(cls, pattern))
    );

    const allRoots = [
      ...(rule.enDrugRoots ?? []),
      ...(rule.ptDrugRoots ?? []),
    ];
    const matchedByName =
      !matchedByClass &&
      allRoots.length > 0 &&
      foldedNames.some((name) =>
        allRoots.some((root) => matchesDrugRoot(name, root))
      );

    if (matchedByClass || matchedByName) {
      seen.add(rule.id);
      matches.push({
        id: rule.id,
        label: region === "br" ? rule.ptClassName : rule.enClassName,
      });
    }
  }

  return matches;
}
