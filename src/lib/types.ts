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
  | "boxed_warning";

export type SectionCategory = "interaction" | "contraindication" | "warning";

export type ExcerptMatchType = "direct" | "class" | "cross_sensitivity";
export type PairMatchType =
  | "direct"
  | "class"
  | "both"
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
  };
}

export interface LabelExcerptMatch {
  sourceDrugName: string;
  targetDrugName: string;
  matchType: ExcerptMatchType;
  matchedClass?: string;
  primaryMatchedTerm: string;
  section: LabelSectionKey;
  sectionCategory: SectionCategory;
  sectionLabel: string;
  excerpt: string;
  fullSectionText: string;
  matchedTerms: string[];
  sourceDailyMedUrl: string | null;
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
  summary: {
    totalDrugs: number;
    totalPairs: number;
    pairsWithMentions: number;
    directMentionPairs: number;
    classMentionPairs: number;
    crossSensitivityPairs: number;
    drugsWithBoxedWarning: number;
    drugsNotFound: number;
    rateLimited: boolean;
  };
}
