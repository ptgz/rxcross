import type { Region, SharedRiskId } from "./types";

export interface SharedRiskProfile {
  id: SharedRiskId;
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
