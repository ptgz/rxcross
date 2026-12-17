export interface DrugSuggestion {
  rxcui: string;
  name: string;
  normalizedName: string;
  displayLabel: string;
  termType?: string;
}

export interface SelectedDrug {
  rxcui: string;
  name: string;
  normalizedName: string;
}

export type LabelSectionKey =
  | "drug_interactions"
  | "warnings"
  | "contraindications"
  | "boxed_warning";

export interface DrugLabelRecord {
  queryName: string;
  rxcui: string;
  found: boolean;
  errorCode?: "NOT_FOUND" | "RATE_LIMITED" | "UPSTREAM_ERROR";
  errorMessage?: string;
  genericNames: string[];
  brandNames: string[];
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
  section: LabelSectionKey;
  sectionLabel: string;
  excerpt: string;
  matchedTerms: string[];
}

export interface PairInteractionResult {
  pairId: string;
  drugA: SelectedDrug;
  drugB: SelectedDrug;
  status: "mention_found" | "no_direct_mention" | "incomplete_data";
  matches: LabelExcerptMatch[];
  missingLabels: string[];
}

export interface CheckInteractionsResponse {
  checkedAt: string;
  drugs: Array<{
    rxcui: string;
    name: string;
    normalizedName: string;
    foundInOpenFda: boolean;
    genericNames: string[];
    brandNames: string[];
    hasBoxedWarning: boolean;
    boxedWarningExcerpt: string | null;
    effectiveTime?: string;
    errorCode?: "NOT_FOUND" | "RATE_LIMITED" | "UPSTREAM_ERROR";
    errorMessage?: string;
  }>;
  pairs: PairInteractionResult[];
  summary: {
    totalDrugs: number;
    totalPairs: number;
    pairsWithMentions: number;
    drugsWithBoxedWarning: number;
    drugsNotFound: number;
    rateLimited: boolean;
  };
}
