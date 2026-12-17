import type { Region, SharedRiskCategory, SharedRiskId } from "./types";

export interface SharedRiskProfile {
  id: SharedRiskId;
  category?: SharedRiskCategory;
  labels: {
    en: string;
    pt: string;
  };
  /**
   * Regex pattern fragments matched accent- and case-insensitively with word boundaries
   * against diacritic-folded lowercase label text.
   */
  patterns: {
    en: string[];
    pt: string[];
  };
}

export const SHARED_RISK_PROFILES: SharedRiskProfile[] = [
  {
    id: "qt_prolongation",
    category: "pharmacodynamic",
    labels: {
      en: "QT interval prolongation",
      pt: "Prolongamento do intervalo QT",
    },
    patterns: {
      en: [
        "qt prolongation",
        "prolong(?:s|ed|ing)? the qt",
        "prolongation of the qt",
        "torsades de pointes",
        "qtc prolongation",
      ],
      pt: [
        "prolongamento do intervalo qt",
        "intervalo qt",
        "prolongamento de qt",
        "qtc",
        "torsades de pointes",
      ],
    },
  },
  {
    id: "serotonin_syndrome",
    category: "pharmacodynamic",
    labels: {
      en: "Serotonin syndrome",
      pt: "Síndrome serotoninérgica",
    },
    patterns: {
      en: ["serotonin syndrome", "serotonergic toxicity"],
      pt: ["sindrome serotoninergica", "toxicidade serotoninergica"],
    },
  },
  {
    id: "cns_depression",
    category: "pharmacodynamic",
    labels: {
      en: "CNS / respiratory depression",
      pt: "Depressão do SNC / respiratória",
    },
    patterns: {
      en: [
        "cns depression",
        "central nervous system depression",
        "respiratory depression",
        "sedation",
      ],
      pt: [
        "depressao do snc",
        "depressao do sistema nervoso central",
        "depressao respiratoria",
      ],
    },
  },
  {
    id: "hyperkalemia",
    category: "pharmacodynamic",
    labels: {
      en: "Hyperkalemia",
      pt: "Hipercalemia",
    },
    patterns: {
      en: ["hyperkalemia", "elevated potassium"],
      pt: ["hipercalemia", "hiperpotassemia", "aumento do potassio"],
    },
  },
  {
    id: "bleeding_risk",
    category: "pharmacodynamic",
    labels: {
      en: "Bleeding risk",
      pt: "Risco de sangramento",
    },
    patterns: {
      en: [
        "risk of bleeding",
        "increased bleeding",
        "gastrointestinal bleeding",
        "hemorrhage",
      ],
      pt: [
        "risco de sangramento",
        "sangramento gastrintestinal",
        "hemorragia",
      ],
    },
  },
  {
    id: "cyp3a4_overlap",
    category: "pharmacokinetic",
    labels: {
      en: "CYP3A4 metabolic pathway",
      pt: "Via metabólica CYP3A4",
    },
    patterns: {
      en: [
        "cyp3a4",
        "cyp 3a4",
        "cytochrome p450 3a4",
        "3a4 inhibitor",
        "3a4 inducer",
        "3a4 substrate",
      ],
      pt: [
        "cyp3a4",
        "cyp 3a4",
        "citocromo p450 3a4",
        "inibidor(?:es)? d[ao] cyp3a4",
        "indutor(?:es)? d[ao] cyp3a4",
        "substrato(?:s)? d[ao] cyp3a4",
      ],
    },
  },
  {
    id: "cyp2d6_overlap",
    category: "pharmacokinetic",
    labels: {
      en: "CYP2D6 metabolic pathway",
      pt: "Via metabólica CYP2D6",
    },
    patterns: {
      en: [
        "cyp2d6",
        "cyp 2d6",
        "cytochrome p450 2d6",
        "2d6 inhibitor",
        "2d6 inducer",
        "2d6 substrate",
      ],
      pt: [
        "cyp2d6",
        "cyp 2d6",
        "citocromo p450 2d6",
        "inibidor(?:es)? d[ao] cyp2d6",
        "indutor(?:es)? d[ao] cyp2d6",
        "substrato(?:s)? d[ao] cyp2d6",
      ],
    },
  },
  {
    id: "nephrotoxicity",
    category: "organ_toxicity",
    labels: {
      en: "Nephrotoxicity / renal injury",
      pt: "Nefrotoxicidade / lesão renal",
    },
    patterns: {
      en: [
        "nephrotoxicity",
        "nephrotoxic",
        "renal toxicity",
        "acute kidney injury",
        "renal impairment",
        "renal failure",
      ],
      pt: [
        "nefrotoxicidade",
        "nefrotoxico",
        "toxicidade renal",
        "lesao renal aguda",
        "insuficiencia renal",
        "dano renal",
      ],
    },
  },
  {
    id: "hepatotoxicity",
    category: "organ_toxicity",
    labels: {
      en: "Hepatotoxicity / liver injury",
      pt: "Hepatotoxicidade / lesão hepática",
    },
    patterns: {
      en: [
        "hepatotoxicity",
        "hepatotoxic",
        "liver injury",
        "hepatic toxicity",
        "hepatic failure",
        "drug-induced liver injury",
      ],
      pt: [
        "hepatotoxicidade",
        "hepatotoxico",
        "toxicidade hepatica",
        "lesao hepatica",
        "insuficiencia hepatica",
        "dano hepatico",
      ],
    },
  },
];

export function getSharedRiskLabel(
  profile: SharedRiskProfile,
  region: Region
): string {
  return region === "br" ? profile.labels.pt : profile.labels.en;
}

export function getSharedRiskPatterns(
  profile: SharedRiskProfile,
  region: Region
): string[] {
  return region === "br" ? profile.patterns.pt : profile.patterns.en;
}
