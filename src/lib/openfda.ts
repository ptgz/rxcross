import { extractPharmClasses } from "./pharm-classes";
import { stripSaltSuffix } from "./rxnorm";
import type { DrugLabelRecord, SelectedDrug } from "./types";

const OPENFDA_BASE_URL = "https://api.fda.gov/drug/label.json";
const CACHE_TTL_SECONDS = 86400 * 7;
const FETCH_TIMEOUT_MS = 8000;
const TOTAL_FETCH_BUDGET_MS = 10_000;
const MAX_DRUG_QUERY_LENGTH = 100;
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

interface OpenFdaLabelResult {
  set_id?: string;
  openfda?: {
    generic_name?: string[];
    brand_name?: string[];
    pharm_class_epc?: string[];
    manufacturer_name?: string[];
    rxcui?: string[];
  };
  effective_time?: string;
  drug_interactions?: string[];
  warnings?: string[];
  warnings_and_cautions?: string[];
  contraindications?: string[];
  boxed_warning?: string[];
  adverse_reactions?: string[];
}

interface OpenFdaResponse {
  results?: OpenFdaLabelResult[];
  error?: {
    code?: string;
    message?: string;
  };
}

function validateDrugQueryInput(value: string): string | null {
  if (typeof value !== "string" || CONTROL_CHAR_REGEX.test(value)) {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_DRUG_QUERY_LENGTH) {
    return null;
  }

  return trimmed;
}

function sanitizeFdaQueryValue(value: string): string {
  return value.replace(/["\\]/g, "").trim().toLowerCase();
}

function buildEmptyLabelRecord(
  drug: SelectedDrug,
  errorCode: NonNullable<DrugLabelRecord["errorCode"]>,
  errorMessage: string
): DrugLabelRecord {
  return {
    queryName: drug.name,
    rxcui: drug.rxcui,
    found: false,
    errorCode,
    errorMessage,
    genericNames: [],
    brandNames: [],
    pharmClasses: [],
    setId: null,
    dailyMedUrl: null,
    hasBoxedWarning: false,
    boxedWarningText: null,
    sections: {
      drug_interactions: [],
      warnings: [],
      contraindications: [],
      boxed_warning: [],
    },
  };
}

function buildOpenFdaUrl(searchExpression: string): string {
  const queryParts = [
    `search=${encodeURIComponent(searchExpression)}`,
    "limit=5",
  ];

  const apiKey = process.env.OPENFDA_API_KEY?.trim();
  if (apiKey) {
    queryParts.push(`api_key=${encodeURIComponent(apiKey)}`);
  }

  return `${OPENFDA_BASE_URL}?${queryParts.join("&")}`;
}

function cleanTextArray(values?: string[]): string[] {
  if (!Array.isArray(values)) return [];
  return values
    .map((entry) => entry.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function scoreClinicalSections(result: OpenFdaLabelResult): {
  sectionCount: number;
  hasInteractions: boolean;
  totalChars: number;
} {
  const interactions = cleanTextArray(result.drug_interactions);
  const warnings = [
    ...cleanTextArray(result.warnings),
    ...cleanTextArray(result.warnings_and_cautions),
  ];
  const contraindications = cleanTextArray(result.contraindications);
  const boxedWarning = cleanTextArray(result.boxed_warning);
  const adverseReactions = cleanTextArray(result.adverse_reactions);

  const buckets = [
    interactions,
    warnings,
    contraindications,
    boxedWarning,
    adverseReactions,
  ];
  let sectionCount = 0;
  let totalChars = 0;

  for (const bucket of buckets) {
    if (bucket.length > 0) {
      sectionCount += 1;
      for (const entry of bucket) {
        totalChars += entry.length;
      }
    }
  }

  return {
    sectionCount,
    hasInteractions: interactions.length > 0,
    totalChars,
  };
}

function selectBestOpenFdaResult(
  results?: OpenFdaLabelResult[]
): OpenFdaLabelResult | null {
  if (!Array.isArray(results) || results.length === 0) return null;

  let best: OpenFdaLabelResult | null = null;
  let bestScore = { sectionCount: -1, hasInteractions: false, totalChars: -1 };

  for (const candidate of results) {
    const score = scoreClinicalSections(candidate);
    const isBetter =
      score.sectionCount > bestScore.sectionCount ||
      (score.sectionCount === bestScore.sectionCount &&
        score.hasInteractions &&
        !bestScore.hasInteractions) ||
      (score.sectionCount === bestScore.sectionCount &&
        score.hasInteractions === bestScore.hasInteractions &&
        score.totalChars > bestScore.totalChars);

    if (isBetter) {
      best = candidate;
      bestScore = score;
    }
  }

  return best;
}

async function queryOpenFda(
  searchExpression: string,
  timeoutMs: number
): Promise<{ status: number; result: OpenFdaLabelResult | null }> {
  const url = buildOpenFdaUrl(searchExpression);
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    next: { revalidate: CACHE_TTL_SECONDS },
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (response.status === 404) {
    return { status: 404, result: null };
  }

  if (response.status === 429) {
    return { status: 429, result: null };
  }

  if (!response.ok) {
    return { status: response.status, result: null };
  }

  const data = (await response.json()) as OpenFdaResponse;
  return {
    status: 200,
    result: selectBestOpenFdaResult(data.results),
  };
}

/**
 * Fetches an official FDA Drug Label for a drug using openFDA.
 * Prioritizes `openfda.generic_name:"..."` and falls back to salt-stripped generic,
 * substance_name, or brand_name when needed.
 */
export async function fetchOpenFdaLabel(drug: SelectedDrug): Promise<DrugLabelRecord> {
  const rawQueryInput = drug.normalizedName || drug.name;
  const validatedInput = validateDrugQueryInput(rawQueryInput);
  const primaryName = validatedInput ? sanitizeFdaQueryValue(validatedInput) : "";

  if (!primaryName) {
    return buildEmptyLabelRecord(
      drug,
      "NOT_FOUND",
      `No structured FDA drug label found in openFDA for "${drug.name}".`
    );
  }

  const baseIngredient = sanitizeFdaQueryValue(stripSaltSuffix(primaryName));

  const searchAttempts: string[] = [`openfda.generic_name:"${primaryName}"`];

  if (primaryName.includes("/")) {
    const andForm = primaryName.replace(/\s*\/\s*/g, " and ");
    searchAttempts.push(`openfda.generic_name:"${andForm}"`);
  }

  if (baseIngredient && baseIngredient !== primaryName.toLowerCase()) {
    searchAttempts.push(`openfda.generic_name:"${baseIngredient}"`);
  }

  searchAttempts.push(`openfda.substance_name:"${baseIngredient || primaryName}"`);
  searchAttempts.push(`openfda.brand_name:"${primaryName}"`);

  const deadline = Date.now() + TOTAL_FETCH_BUDGET_MS;
  let matchedResult: OpenFdaLabelResult | null = null;
  let hadUpstreamError = false;
  let budgetExhausted = false;

  try {
    for (const expression of searchAttempts) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        budgetExhausted = true;
        break;
      }

      const timeoutMs = Math.min(FETCH_TIMEOUT_MS, remainingMs);
      const { status, result } = await queryOpenFda(expression, timeoutMs);

      if (status === 429) {
        return buildEmptyLabelRecord(
          drug,
          "RATE_LIMITED",
          "Temporary openFDA API rate limit reached. Try again shortly or configure OPENFDA_API_KEY."
        );
      }

      if (status === 401 || status === 403) {
        hadUpstreamError = true;
        break;
      }

      if (status >= 500) {
        hadUpstreamError = true;
      }

      if (result && scoreClinicalSections(result).sectionCount > 0) {
        matchedResult = result;
        break;
      }
    }
  } catch {
    return buildEmptyLabelRecord(
      drug,
      "UPSTREAM_ERROR",
      `Unable to retrieve the FDA label for ${drug.name} from openFDA right now.`
    );
  }

  if (!matchedResult) {
    const isUpstream = budgetExhausted || hadUpstreamError;
    return buildEmptyLabelRecord(
      drug,
      isUpstream ? "UPSTREAM_ERROR" : "NOT_FOUND",
      isUpstream
        ? `openFDA service unavailable while querying ${drug.name}.`
        : `No structured FDA drug label found in openFDA for "${drug.name}".`
    );
  }

  const drugInteractions = cleanTextArray(matchedResult.drug_interactions);
  const warnings = [
    ...cleanTextArray(matchedResult.warnings),
    ...cleanTextArray(matchedResult.warnings_and_cautions),
  ];
  const contraindications = cleanTextArray(matchedResult.contraindications);
  const boxedWarning = cleanTextArray(matchedResult.boxed_warning);
  const adverseReactions = cleanTextArray(matchedResult.adverse_reactions);
  const setId = matchedResult.set_id?.trim() || null;
  const dailyMedUrl = setId
    ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`
    : null;

  return {
    queryName: drug.name,
    rxcui: drug.rxcui,
    found: true,
    genericNames: matchedResult.openfda?.generic_name ?? [],
    brandNames: matchedResult.openfda?.brand_name ?? [],
    pharmClasses: extractPharmClasses(matchedResult.openfda?.pharm_class_epc),
    setId,
    dailyMedUrl,
    manufacturer: matchedResult.openfda?.manufacturer_name?.[0],
    effectiveTime: matchedResult.effective_time,
    hasBoxedWarning: boxedWarning.length > 0,
    boxedWarningText: boxedWarning.length > 0 ? boxedWarning.join(" ") : null,
    sections: {
      drug_interactions: drugInteractions,
      warnings,
      contraindications,
      boxed_warning: boxedWarning,
      adverse_reactions: adverseReactions,
    },
  };
}
