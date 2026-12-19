import { unstable_cache } from "next/cache";
import { extractPharmClasses, inferEnglishPharmClasses } from "./pharm-classes";
import { isBareMineralSaltOf, stripSaltSuffix, toTitleCase } from "./rxnorm";
import type { DrugLabelRecord, SelectedDrug } from "./types";

const OPENFDA_BASE_URL = "https://api.fda.gov/drug/label.json";
const CACHE_TTL_SECONDS = 86400 * 7;
const NOT_FOUND_CACHE_TTL_SECONDS = 3600;
const FETCH_TIMEOUT_MS = 8000;
const TOTAL_FETCH_BUDGET_MS = 10_000;
const MAX_DRUG_QUERY_LENGTH = 100;
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const SUBSTANTIAL_RX_INTERACTIONS_CHARS = 800;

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
  ask_doctor_or_pharmacist?: string[];
  do_not_use?: string[];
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

function mergeUniqueTextBlocks(primary: string[], secondary: string[]): string[] {
  if (secondary.length === 0) return primary;
  if (primary.length === 0) return secondary;

  const seen = new Set(primary.map((entry) => entry.toLowerCase()));
  const merged = [...primary];
  for (const entry of secondary) {
    const key = entry.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(entry);
    }
  }
  return merged;
}

interface ClinicalSectionScore {
  searchableCount: number;
  hasRxInteractions: boolean;
  hasSubstantialRxInteractions: boolean;
  rxInteractionChars: number;
  hasInteractions: boolean;
  totalChars: number;
}

function scoreClinicalSections(result: OpenFdaLabelResult): ClinicalSectionScore {
  const rxInteractions = cleanTextArray(result.drug_interactions);
  const askDoctorOrPharmacist = cleanTextArray(result.ask_doctor_or_pharmacist);
  const interactions = mergeUniqueTextBlocks(rxInteractions, askDoctorOrPharmacist);
  const warnings = [
    ...cleanTextArray(result.warnings),
    ...cleanTextArray(result.warnings_and_cautions),
  ];
  const contraindications = mergeUniqueTextBlocks(
    cleanTextArray(result.contraindications),
    cleanTextArray(result.do_not_use)
  );
  const boxedWarning = cleanTextArray(result.boxed_warning);

  const searchableBuckets = [
    interactions,
    warnings,
    contraindications,
    boxedWarning,
  ];
  let searchableCount = 0;
  let totalChars = 0;

  for (const bucket of searchableBuckets) {
    if (bucket.length > 0) {
      searchableCount += 1;
      for (const entry of bucket) {
        totalChars += entry.length;
      }
    }
  }

  let rxInteractionChars = 0;
  for (const entry of rxInteractions) {
    rxInteractionChars += entry.length;
  }

  return {
    searchableCount,
    hasRxInteractions: rxInteractions.length > 0,
    hasSubstantialRxInteractions:
      rxInteractionChars >= SUBSTANTIAL_RX_INTERACTIONS_CHARS,
    rxInteractionChars,
    hasInteractions: interactions.length > 0,
    totalChars,
  };
}

interface LabelMatchContext {
  targetRxcui?: string;
  targetNames: string[];
}

function normalizeForLabelMatch(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function isComboGenericName(genericName: string): boolean {
  return /[,/;+]|\s+(?:and|with)\s+/i.test(genericName);
}

function splitIngredients(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/\s*(?:[,/;+]|\s+(?:and|with)\s+)\s*/i)
        .map((part) =>
          sanitizeFdaQueryValue(
            stripSaltSuffix(part.replace(/^(?:and|with)\s+/i, ""))
          )
        )
        .filter((part) => part.length >= 2)
    )
  );
}

interface LabelSpecificityScore {
  exactSingleGenericMatch: number;
  singleIngredient: number;
  rxcuiMatch: number;
  exactBrandMatch: number;
  isComboLabel: boolean;
  genericCount: number;
}

function scoreLabelSpecificity(
  result: OpenFdaLabelResult,
  context?: LabelMatchContext
): LabelSpecificityScore {
  if (!context) {
    return {
      exactSingleGenericMatch: 0,
      singleIngredient: 0,
      rxcuiMatch: 0,
      exactBrandMatch: 0,
      isComboLabel: false,
      genericCount: 0,
    };
  }

  const rxcuis = result.openfda?.rxcui ?? [];
  const rxcuiMatch =
    context.targetRxcui && rxcuis.includes(context.targetRxcui) ? 1 : 0;

  const generics = (result.openfda?.generic_name ?? [])
    .map(normalizeForLabelMatch)
    .filter(Boolean);
  const brands = (result.openfda?.brand_name ?? [])
    .map(normalizeForLabelMatch)
    .filter(Boolean);

  const singleGenerics = generics.filter((g) => !isComboGenericName(g));
  const distinctSingleBases = new Set(
    singleGenerics.map((g) => stripSaltSuffix(g)).filter(Boolean)
  );
  const isComboLabel =
    generics.length > 0 &&
    (generics.every((g) => isComboGenericName(g)) ||
      distinctSingleBases.size > 1);
  const targetIsMulti = context.targetNames.some((n) => isComboGenericName(n));

  let exactSingleGenericMatch = 0;
  if (!targetIsMulti) {
    if (!isComboLabel) {
      for (const g of singleGenerics) {
        const strippedG = stripSaltSuffix(g);
        if (
          context.targetNames.some(
            (t) =>
              g === t ||
              strippedG === t ||
              g === stripSaltSuffix(t) ||
              isBareMineralSaltOf(g, t)
          )
        ) {
          exactSingleGenericMatch = 1;
          break;
        }
      }
    }
  } else {
    const targetIngredients = Array.from(
      new Set(
        context.targetNames
          .filter((n) => isComboGenericName(n))
          .flatMap((n) => splitIngredients(n))
      )
    ).sort();
    const targetIngredientKey = targetIngredients.join(" + ");

    const candidateIngredients = Array.from(
      new Set(generics.flatMap((g) => splitIngredients(g)))
    ).sort();
    const candidateIngredientKey = candidateIngredients.join(" + ");

    if (
      targetIngredients.length >= 2 &&
      candidateIngredients.length === targetIngredients.length &&
      candidateIngredientKey === targetIngredientKey
    ) {
      exactSingleGenericMatch = 1;
    }
  }

  const singleIngredient =
    !targetIsMulti &&
    !isComboLabel &&
    singleGenerics.length > 0 &&
    generics.length === singleGenerics.length
      ? 1
      : 0;

  const exactBrandMatch =
    !targetIsMulti &&
    !isComboLabel &&
    brands.some((b) => context.targetNames.includes(b))
      ? 1
      : 0;

  return {
    exactSingleGenericMatch,
    singleIngredient,
    rxcuiMatch,
    exactBrandMatch,
    isComboLabel,
    genericCount: generics.length,
  };
}

function isAcceptableSingleIngredientCandidate(
  spec: LabelSpecificityScore
): boolean {
  if (spec.isComboLabel) return false;
  if (spec.exactSingleGenericMatch === 1) return true;
  if (spec.exactBrandMatch === 1) return true;
  // Allow verified non-combo RxCUI match only when generic_name does not name a different drug
  if (spec.rxcuiMatch === 1 && spec.genericCount === 0) return true;
  return false;
}

function isAcceptableMultiIngredientCandidate(
  spec: LabelSpecificityScore
): boolean {
  if (spec.exactSingleGenericMatch === 1) return true;
  // Allow verified RxCUI match only when generic_name does not name a different/superset combo
  if (spec.rxcuiMatch === 1 && spec.genericCount === 0) return true;
  return false;
}

function compareOpenFdaCandidates(
  specA: LabelSpecificityScore,
  scoreA: ClinicalSectionScore,
  specB: LabelSpecificityScore,
  scoreB: ClinicalSectionScore
): number {
  if (specA.exactSingleGenericMatch !== specB.exactSingleGenericMatch) {
    return specA.exactSingleGenericMatch - specB.exactSingleGenericMatch;
  }
  if (specA.singleIngredient !== specB.singleIngredient) {
    return specA.singleIngredient - specB.singleIngredient;
  }
  if (specA.rxcuiMatch !== specB.rxcuiMatch) {
    return specA.rxcuiMatch - specB.rxcuiMatch;
  }
  if (scoreA.hasRxInteractions !== scoreB.hasRxInteractions) {
    return scoreA.hasRxInteractions ? 1 : -1;
  }
  if (scoreA.hasSubstantialRxInteractions !== scoreB.hasSubstantialRxInteractions) {
    return scoreA.hasSubstantialRxInteractions ? 1 : -1;
  }
  if (scoreA.hasInteractions !== scoreB.hasInteractions) {
    return scoreA.hasInteractions ? 1 : -1;
  }
  if (scoreA.searchableCount !== scoreB.searchableCount) {
    return scoreA.searchableCount - scoreB.searchableCount;
  }
  if (scoreA.rxInteractionChars !== scoreB.rxInteractionChars) {
    return scoreA.rxInteractionChars - scoreB.rxInteractionChars;
  }
  return scoreA.totalChars - scoreB.totalChars;
}

function selectBestOpenFdaResult(
  results?: OpenFdaLabelResult[],
  context?: LabelMatchContext
): OpenFdaLabelResult | null {
  if (!Array.isArray(results) || results.length === 0) return null;

  const targetIsMulti = Boolean(
    context?.targetNames.some((n) => isComboGenericName(n))
  );

  let best: OpenFdaLabelResult | null = null;
  let bestSpec: LabelSpecificityScore = {
    exactSingleGenericMatch: -1,
    singleIngredient: -1,
    rxcuiMatch: -1,
    exactBrandMatch: -1,
    isComboLabel: false,
    genericCount: 0,
  };
  let bestScore: ClinicalSectionScore = {
    searchableCount: -1,
    hasRxInteractions: false,
    hasSubstantialRxInteractions: false,
    rxInteractionChars: -1,
    hasInteractions: false,
    totalChars: -1,
  };

  for (const candidate of results) {
    const score = scoreClinicalSections(candidate);
    if (score.searchableCount === 0) continue;

    const spec = scoreLabelSpecificity(candidate, context);
    if (context) {
      const acceptable = targetIsMulti
        ? isAcceptableMultiIngredientCandidate(spec)
        : isAcceptableSingleIngredientCandidate(spec);
      if (!acceptable) {
        continue;
      }
    }

    if (
      !best ||
      compareOpenFdaCandidates(spec, score, bestSpec, bestScore) > 0
    ) {
      best = candidate;
      bestSpec = spec;
      bestScore = score;
    }
  }

  return best;
}

async function queryOpenFda(
  searchExpression: string,
  timeoutMs: number,
  context?: LabelMatchContext
): Promise<{ status: number; result: OpenFdaLabelResult | null }> {
  const url = buildOpenFdaUrl(searchExpression);
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    cache: "no-store",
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
    result: selectBestOpenFdaResult(data.results, context),
  };
}

class UncacheableOpenFdaResult extends Error {
  readonly record: DrugLabelRecord;

  constructor(record: DrugLabelRecord) {
    super(record.errorCode ?? "UNCACHEABLE_OPENFDA_RESULT");
    this.name = "UncacheableOpenFdaResult";
    this.record = record;
  }
}

async function fetchOpenFdaLabelUncached(
  drug: SelectedDrug
): Promise<DrugLabelRecord> {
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
  const cleanRxcui = drug.rxcui?.trim();
  const targetNames = Array.from(
    new Set([primaryName, baseIngredient].filter(Boolean))
  );
  const targetIsMulti = targetNames.some((n) => isComboGenericName(n));
  const matchContext: LabelMatchContext = {
    targetRxcui: cleanRxcui && /^\d+$/.test(cleanRxcui) ? cleanRxcui : undefined,
    targetNames,
  };

  const searchAttempts: string[] = [];
  const addAttempt = (expr: string) => {
    if (expr && !searchAttempts.includes(expr)) {
      searchAttempts.push(expr);
    }
  };

  if (targetIsMulti) {
    const andForm = primaryName.includes("/")
      ? primaryName.replace(/\s*\/\s*/g, " and ")
      : null;
    const ingredients = splitIngredients(primaryName).slice(0, 5);
    const andQuery =
      ingredients.length >= 2
        ? ingredients.map((ing) => `openfda.generic_name:"${ing}"`).join(" AND ")
        : null;

    // Prioritize Rx labels with structured drug_interactions first
    if (matchContext.targetRxcui) {
      addAttempt(
        `openfda.rxcui:"${matchContext.targetRxcui}" AND _exists_:drug_interactions`
      );
    }
    if (andForm) {
      addAttempt(
        `openfda.generic_name:"${andForm}" AND _exists_:drug_interactions`
      );
    }
    if (andQuery) {
      addAttempt(`${andQuery} AND _exists_:drug_interactions`);
    }

    // Fall back to unconstrained queries for OTC / non-drug_interactions MIN labels
    if (matchContext.targetRxcui) {
      addAttempt(`openfda.rxcui:"${matchContext.targetRxcui}"`);
    }
    addAttempt(`openfda.generic_name.exact:"${primaryName.toUpperCase()}"`);
    addAttempt(`openfda.generic_name:"${primaryName}"`);
    if (andForm) {
      addAttempt(`openfda.generic_name:"${andForm}"`);
    }
    if (andQuery) {
      addAttempt(andQuery);
    }
  } else {
    // Prioritize single-ingredient Rx labels with drug_interactions before OTC/unconstrained fallbacks
    addAttempt(
      `openfda.generic_name.exact:"${primaryName.toUpperCase()}" AND _exists_:drug_interactions`
    );
    addAttempt(
      `openfda.generic_name:"${primaryName}" AND _exists_:drug_interactions`
    );
    if (baseIngredient && baseIngredient !== primaryName.toLowerCase()) {
      addAttempt(
        `openfda.generic_name:"${baseIngredient}" AND _exists_:drug_interactions`
      );
    }

    // Fall back to unconstrained queries for OTC / non-drug_interactions labels
    addAttempt(`openfda.generic_name.exact:"${primaryName.toUpperCase()}"`);
    if (matchContext.targetRxcui) {
      addAttempt(`openfda.rxcui:"${matchContext.targetRxcui}"`);
    }
    addAttempt(`openfda.generic_name:"${primaryName}"`);

    if (baseIngredient && baseIngredient !== primaryName.toLowerCase()) {
      addAttempt(`openfda.generic_name:"${baseIngredient}"`);
    }
  }

  addAttempt(`openfda.substance_name:"${baseIngredient || primaryName}"`);
  addAttempt(`openfda.brand_name:"${primaryName}"`);

  const deadline = Date.now() + TOTAL_FETCH_BUDGET_MS;
  let matchedResult: OpenFdaLabelResult | null = null;
  let interactionlessFallback: OpenFdaLabelResult | null = null;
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
      const { status, result } = await queryOpenFda(expression, timeoutMs, matchContext);

      if (status === 429) {
        if (interactionlessFallback) {
          matchedResult = interactionlessFallback;
          break;
        }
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

      if (result) {
        const resultScore = scoreClinicalSections(result);
        if (resultScore.searchableCount > 0) {
          const isInteractionRequiredQuery = expression.includes(
            "_exists_:drug_interactions"
          );
          if (
            !resultScore.hasInteractions &&
            (targetIsMulti || !isInteractionRequiredQuery)
          ) {
            if (!interactionlessFallback) {
              interactionlessFallback = result;
            }
            continue;
          }
          matchedResult = result;
          break;
        }
      }
    }
  } catch {
    if (interactionlessFallback) {
      matchedResult = interactionlessFallback;
    } else {
      return buildEmptyLabelRecord(
        drug,
        "UPSTREAM_ERROR",
        `Unable to retrieve the FDA label for ${drug.name} from openFDA right now.`
      );
    }
  }

  if (!matchedResult && interactionlessFallback) {
    matchedResult = interactionlessFallback;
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

  const drugInteractions = mergeUniqueTextBlocks(
    cleanTextArray(matchedResult.drug_interactions),
    cleanTextArray(matchedResult.ask_doctor_or_pharmacist)
  );
  const warnings = [
    ...cleanTextArray(matchedResult.warnings),
    ...cleanTextArray(matchedResult.warnings_and_cautions),
  ];
  const contraindications = mergeUniqueTextBlocks(
    cleanTextArray(matchedResult.contraindications),
    cleanTextArray(matchedResult.do_not_use)
  );
  const boxedWarning = cleanTextArray(matchedResult.boxed_warning);
  const genericNames = matchedResult.openfda?.generic_name ?? [];
  const rawPharmClasses = extractPharmClasses(
    matchedResult.openfda?.pharm_class_epc
  );
  const inferredPharmClasses = inferEnglishPharmClasses(
    [drug.name, drug.normalizedName, ...genericNames],
    rawPharmClasses
  );
  const pharmClasses = extractPharmClasses([
    ...rawPharmClasses,
    ...inferredPharmClasses,
  ]);
  const setId = matchedResult.set_id?.trim() || null;
  const dailyMedUrl = setId
    ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`
    : null;

  return {
    queryName: drug.name,
    rxcui: drug.rxcui,
    found: true,
    genericNames,
    brandNames: matchedResult.openfda?.brand_name ?? [],
    pharmClasses,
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
    },
  };
}

class NotFoundCacheMiss extends Error {
  constructor() {
    super("NOT_FOUND_CACHE_MISS");
    this.name = "NotFoundCacheMiss";
  }
}

const pendingNotFoundSeeds = new Map<string, DrugLabelRecord>();

const getOrPopulateOpenFdaNotFound = unstable_cache(
  async (
    primaryName: string,
    cleanRxcui: string,
    hourBucket: number
  ): Promise<DrugLabelRecord> => {
    const seedKey = `${primaryName}\0${cleanRxcui}\0${hourBucket}`;
    const seeded = pendingNotFoundSeeds.get(seedKey);
    if (seeded) {
      pendingNotFoundSeeds.delete(seedKey);
      return seeded;
    }
    throw new NotFoundCacheMiss();
  },
  ["openfda-label-not-found-v1"],
  { revalidate: NOT_FOUND_CACHE_TTL_SECONDS }
);

const getCachedOpenFdaLabel = unstable_cache(
  async (
    primaryName: string,
    cleanRxcui: string
  ): Promise<DrugLabelRecord> => {
    const record = await fetchOpenFdaLabelUncached({
      rxcui: cleanRxcui,
      name: toTitleCase(primaryName),
      normalizedName: primaryName,
    });
    if (!record.found) {
      throw new UncacheableOpenFdaResult(record);
    }
    return record;
  },
  ["openfda-label-v2"],
  { revalidate: CACHE_TTL_SECONDS }
);

/**
 * Fetches an official FDA Drug Label for a drug using openFDA.
 * Raw openFDA responses (`limit=5`) can exceed Next.js's 2 MB FetchCache ceiling,
 * so raw fetches use `cache: "no-store"`, found `DrugLabelRecord` entries are cached
 * for 7 days via `unstable_cache`, deterministic `NOT_FOUND` outcomes are cached for
 * 1 hour in a separate non-nested `unstable_cache`, and transient `RATE_LIMITED` /
 * `UPSTREAM_ERROR` failures remain strictly uncached (falling back to direct execution
 * when Next.js incremental cache is unavailable, e.g. in unit tests).
 */
export async function fetchOpenFdaLabel(
  drug: SelectedDrug
): Promise<DrugLabelRecord> {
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

  const cleanRxcui =
    drug.rxcui?.trim() && /^\d+$/.test(drug.rxcui.trim())
      ? drug.rxcui.trim()
      : "";
  const hourBucket = Math.floor(
    Date.now() / (NOT_FOUND_CACHE_TTL_SECONDS * 1000)
  );

  // 1. Check 1-hour deterministic NOT_FOUND cache (kept non-nested so Next.js never bypasses the 7-day cache)
  try {
    const cachedNotFound = await getOrPopulateOpenFdaNotFound(
      primaryName,
      cleanRxcui,
      hourBucket
    );
    return {
      ...cachedNotFound,
      queryName: drug.name,
      rxcui: drug.rxcui,
      errorMessage: `No structured FDA drug label found in openFDA for "${drug.name}".`,
    };
  } catch (error) {
    if (!(error instanceof NotFoundCacheMiss)) {
      return fetchOpenFdaLabelUncached(drug);
    }
  }

  // 2. Check or populate 7-day cache for found: true labels
  try {
    const cached = await getCachedOpenFdaLabel(primaryName, cleanRxcui);
    return {
      ...cached,
      queryName: drug.name,
      rxcui: drug.rxcui,
    };
  } catch (error) {
    if (error instanceof UncacheableOpenFdaResult) {
      if (error.record.errorCode === "NOT_FOUND") {
        const seedKey = `${primaryName}\0${cleanRxcui}\0${hourBucket}`;
        pendingNotFoundSeeds.set(seedKey, error.record);
        try {
          await getOrPopulateOpenFdaNotFound(
            primaryName,
            cleanRxcui,
            hourBucket
          );
        } catch {
          // Ignore negative-cache write failures and still return NOT_FOUND
        } finally {
          pendingNotFoundSeeds.delete(seedKey);
        }
      }
      return {
        ...error.record,
        queryName: drug.name,
        rxcui: drug.rxcui,
        errorMessage:
          error.record.errorCode === "NOT_FOUND"
            ? `No structured FDA drug label found in openFDA for "${drug.name}".`
            : error.record.errorMessage,
      };
    }
    return fetchOpenFdaLabelUncached(drug);
  }
}
