export type Region = "us" | "br";

export interface DrugSuggestion {
  rxcui: string;
  slug?: string;
  name: string;
  normalizedName: string;
  displayLabel: string;
  termType?: string;
  subtitle?: string;
}

export interface SelectedDrug {
  rxcui: string;
  slug?: string;
  name: string;
  normalizedName: string;
}

export type LabelSectionKey =
  | "drug_interactions"
  | "warnings"
  | "contraindications"
  | "boxed_warning"
  | "adverse_reactions";

export type SectionCategory = "interaction" | "contraindication" | "warning";

export type SharedRiskId =
  | "qt_prolongation"
  | "serotonin_syndrome"
  | "cns_depression"
  | "hyperkalemia"
  | "bleeding_risk"
  | "cyp3a4_overlap"
  | "cyp2d6_overlap"
  | "nephrotoxicity"
  | "hepatotoxicity";

export type SharedRiskCategory =
  | "pharmacodynamic"
  | "pharmacokinetic"
  | "organ_toxicity";

export type ExcerptMatchType =
  | "direct"
  | "class"
  | "shared_risk"
  | "cross_sensitivity";
export type PairMatchType =
  | "direct"
  | "class"
  | "both"
  | "shared_risk"
  | "cross_sensitivity"
  | "none";

export interface DrugLabelRecord {
  queryName: string;
  rxcui: string;
  slug?: string;
  found: boolean;
  errorCode?: "NOT_FOUND" | "RATE_LIMITED" | "UPSTREAM_ERROR" | "MISSING_API_KEY";
  errorMessage?: string;
  genericNames: string[];
  brandNames: string[];
  pharmClasses: string[];
  setId: string | null;
  dailyMedUrl: string | null;
  manufacturer?: string;
  effectiveTime?: string;
  hasBoxedWarning: boolean;
  boxedWarningText: string | null;
  sections: {
    drug_interactions: string[];
    warnings: string[];
    contraindications: string[];
    boxed_warning: string[];
    adverse_reactions?: string[];
  };
}

export interface SharedRiskDrugEvidence {
  drugName: string;
  section: LabelSectionKey;
  sectionCategory: SectionCategory;
  sectionLabel: string;
  excerpt: string;
  fullSectionText?: string;
  sectionTextKey?: string;
  matchedTerms: string[];
  primaryMatchedTerm: string;
  dailyMedUrl: string | null;
}

export interface LabelExcerptMatch {
  sourceDrugName: string;
  targetDrugName: string;
  matchType: ExcerptMatchType;
  isTherapeuticDuplication?: boolean;
  matchedClass?: string;
  riskId?: SharedRiskId;
  riskLabel?: string;
  riskCategory?: SharedRiskCategory;
  sharedRiskEvidence?: {
    drugA: SharedRiskDrugEvidence;
    drugB: SharedRiskDrugEvidence;
  };
  primaryMatchedTerm: string;
  section: LabelSectionKey;
  sectionCategory: SectionCategory;
  sectionLabel: string;
  excerpt: string;
  fullSectionText?: string;
  sectionTextKey?: string;
  matchedTerms: string[];
  sourceDailyMedUrl: string | null;
  additionalMentions?: number;
}

export interface PairInteractionResult {
  pairId: string;
  drugA: SelectedDrug;
  drugB: SelectedDrug;
  status: "mention_found" | "no_mention_found" | "incomplete_data";
  matchType: PairMatchType;
  matches: LabelExcerptMatch[];
  missingLabels: string[];
}

export interface CheckInteractionsResponse {
  region?: Region;
  checkedAt: string;
  drugs: Array<{
    rxcui: string;
    slug?: string;
    name: string;
    normalizedName: string;
    foundInOpenFda: boolean;
    genericNames: string[];
    brandNames: string[];
    pharmClasses: string[];
    setId: string | null;
    dailyMedUrl: string | null;
    hasBoxedWarning: boolean;
    boxedWarningExcerpt: string | null;
    effectiveTime?: string;
    errorCode?: "NOT_FOUND" | "RATE_LIMITED" | "UPSTREAM_ERROR" | "MISSING_API_KEY";
    errorMessage?: string;
  }>;
  pairs: PairInteractionResult[];
  sectionTexts?: Record<string, string>;
  summary: {
    totalDrugs: number;
    totalPairs: number;
    pairsWithMentions: number;
    directMentionPairs: number;
    classMentionPairs: number;
    sharedRiskPairs: number;
    crossSensitivityPairs: number;
    drugsWithBoxedWarning: number;
    drugsNotFound: number;
    rateLimited: boolean;
  };
}
