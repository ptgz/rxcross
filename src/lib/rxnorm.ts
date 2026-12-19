import { unstable_cache } from "next/cache";
import type { DrugSuggestion } from "./types";

const RXNORM_BASE_URL = "https://rxnav.nlm.nih.gov/REST";
const CLINICAL_TABLES_BASE_URL =
  "https://clinicaltables.nlm.nih.gov/api/drug_ingredients/v3/search";
const CACHE_TTL_SECONDS = 86400 * 7;
const FETCH_TIMEOUT_MS = 8000;
const TOTAL_FETCH_BUDGET_MS = 10_000;
const MAX_PROPERTIES_LOOKUPS = 8;
const SUFFICIENT_PRIMARY_HITS = 6;
const CLINICAL_TABLES_MAX_LIST = 12;
const MAX_SUGGESTIONS = 8;

/**
 * Only accept pure active ingredients (IN) and multi-ingredient combinations (MIN).
 * Explicitly excludes dosage-form and clinical product groups (DFG, SCD, SBD, SCDG, SCDF, GPCK, BPCK, etc.).
 */
const ALLOWED_TTY = new Set(["IN", "MIN"]);

type ClinicalTablesResponse = [
  number?,
  string[]?,
  unknown?,
  Array<[string?, string?] | unknown>?
];

interface RxNormApproximateCandidate {
  rxcui?: string;
  name?: string | null;
  score?: string;
}

interface RxNormApproximateResponse {
  approximateGroup?: {
    candidate?: RxNormApproximateCandidate[];
  };
}

interface RxNormPropertiesResponse {
  properties?: {
    rxcui?: string;
    name?: string;
    tty?: string;
  };
}

const SALT_SUFFIXES = [
  "sodium",
  "potassium",
  "hydrochloride",
  "hcl",
  "calcium",
  "mesylate",
  "tartrate",
  "succinate",
  "sulfate",
  "maleate",
  "besylate",
  "citrate",
  "phosphate",
  "acetate",
  "chloride",
  "fumarate",
  "malate",
  "nitrate",
  "bromide",
  "gluconate",
  "lactate",
  "monohydrate",
  "dihydrate",
  "trihydrate",
  "anhydrous",
  "disodium",
  "tromethamine",
  "meglumine",
  "olamine",
  "pamoate",
  "oxalate",
  "bisulfate",
  "bitartrate",
  "hydrobromide",
  "magnesium",
  "carbonate",
  "bicarbonate",
  "oxide",
  "hydroxide",
  "hyclate",
  "cilexetil",
  "medoxomil",
  "erbumine",
  "etexilate",
  "tosylate",
  "dihydrochloride",
  "propionate",
  "furoate",
  "dipropionate",
  "axetil",
  "proxetil",
  "mofetil",
  "benzoate",
  "valerate",
  "hemihydrate",
];

/**
 * Normalizes a drug/ingredient name by collapsing whitespace and stripping any
 * accidental dosage or bracketed brand suffixes.
 */
export function normalizeDrugName(rawName: string): string {
  let cleaned = rawName.trim();

  // Remove trailing brand bracket e.g. "[Coumadin]"
  cleaned = cleaned.replace(/\s*\[[^\]]+\]\s*/g, " ");

  // Cut at first numeric dosage / strength token (e.g., "5 MG", "100 MG/ML", "24 HR")
  cleaned = cleaned.replace(/\s+\d[\d.,/\s-]*.*$/i, "");

  // Normalize slash spacing for MIN combinations (e.g. "amoxicillin / clavulanate")
  cleaned = cleaned.replace(/\s*\/\s*/g, " / ");

  // Collapse repeated whitespace
  cleaned = cleaned.replace(/\s+/g, " ").trim();

  return cleaned;
}

export const BARE_MINERAL_BASES = new Set([
  "sodium",
  "potassium",
  "calcium",
  "magnesium",
  "aluminum",
  "aluminium",
  "ferrous",
  "ferric",
  "iron",
  "zinc",
]);

/**
 * Removes common pharmaceutical salt forms to improve openFDA matching
 * (e.g., "warfarin sodium" -> "warfarin"), while refusing to collapse
 * inorganic/mineral salts down to bare counterion elements (e.g.,
 * "calcium carbonate" stays "calcium carbonate", whereas "lithium carbonate"
 * still strips to "lithium").
 */
export function stripSaltSuffix(name: string): string {
  const trimmed = name.trim().toLowerCase();
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return trimmed;

  while (words.length > 1 && SALT_SUFFIXES.includes(words[words.length - 1])) {
    const candidate = words.slice(0, -1).join(" ");
    if (BARE_MINERAL_BASES.has(candidate)) {
      break;
    }
    words.pop();
  }
  return words.join(" ");
}

/**
 * Returns true when `candidate` is an inorganic salt whose leading element is `bareBase`
 * followed exclusively by recognized salt suffixes (e.g., "potassium chloride" for "potassium"),
 * preventing organic drug salts like "losartan potassium" from matching bare "potassium".
 */
export function isBareMineralSaltOf(
  candidate: string,
  bareBase: string
): boolean {
  const normalizedBase = bareBase.trim().toLowerCase();
  if (!BARE_MINERAL_BASES.has(normalizedBase)) return false;

  const words = candidate.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length < 2 || words[0] !== normalizedBase) return false;

  return words.slice(1).every((word) => SALT_SUFFIXES.includes(word));
}

export function toTitleCase(text: string): string {
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (word === "/" ? "/" : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

async function fetchRxNormJson<T>(
  url: string,
  timeoutMs: number = FETCH_TIMEOUT_MS
): Promise<T | null> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`RxNorm API returned status ${response.status}`);
  }

  return (await response.json()) as T;
}

async function resolveRxcuiProperties(
  rxcui: string,
  timeoutMs: number = FETCH_TIMEOUT_MS
): Promise<{
  props: { rxcui: string; name: string; tty: string } | null;
  failed: boolean;
}> {
  const trimmed = rxcui.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { props: null, failed: false };
  }

  try {
    const data = await fetchRxNormJson<RxNormPropertiesResponse>(
      `${RXNORM_BASE_URL}/rxcui/${encodeURIComponent(trimmed)}/properties.json`,
      timeoutMs
    );
    const props = data?.properties;
    if (props?.rxcui && props?.name && props?.tty) {
      return {
        props: { rxcui: props.rxcui, name: props.name, tty: props.tty },
        failed: false,
      };
    }
  } catch {
    return { props: null, failed: true };
  }
  return { props: null, failed: false };
}

interface RxNormSearchMetaResult {
  suggestions: DrugSuggestion[];
  partialFailure: boolean;
}

class UncacheableRxNormResult extends Error {
  readonly result: RxNormSearchMetaResult;

  constructor(result: RxNormSearchMetaResult) {
    super("UNCACHEABLE_RXNORM_RESULT");
    this.name = "UncacheableRxNormResult";
    this.result = result;
  }
}

class UpstreamRxNormError extends Error {
  readonly upstreamError: unknown;

  constructor(upstreamError: unknown) {
    super("UPSTREAM_RXNORM_ERROR");
    this.name = "UpstreamRxNormError";
    this.upstreamError = upstreamError;
  }
}

async function searchRxNormDrugsWithMetaUncached(
  normalizedQuery: string
): Promise<RxNormSearchMetaResult> {
  const clinicalTablesUrl = `${CLINICAL_TABLES_BASE_URL}?terms=${encodeURIComponent(
    normalizedQuery
  )}&df=code,name&maxList=${CLINICAL_TABLES_MAX_LIST}`;

  const seenNormalized = new Set<string>();
  const seenRxcuis = new Set<string>();
  const collected: DrugSuggestion[] = [];

  const addIfAllowed = (rxcui: string, rawName: string, tty?: string) => {
    if (!tty || !ALLOWED_TTY.has(tty)) return;
    const trimmedRxcui = rxcui.trim();
    if (!/^\d+$/.test(trimmedRxcui)) return;

    const cleanName = normalizeDrugName(rawName);
    if (!cleanName || cleanName.length < 2) return;

    const dedupeKey = cleanName.toLowerCase();
    if (seenNormalized.has(dedupeKey)) return;
    seenNormalized.add(dedupeKey);
    seenRxcuis.add(trimmedRxcui);

    const displayName = toTitleCase(cleanName);
    collected.push({
      rxcui: trimmedRxcui,
      name: displayName,
      normalizedName: dedupeKey,
      displayLabel: displayName,
      termType: tty,
    });
  };

  let partialFailure = false;
  let fallbackFailed = false;
  let primaryError: unknown = null;
  const deadline = Date.now() + TOTAL_FETCH_BUDGET_MS;

  const getRemainingTimeoutMs = (): number | null => {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) return null;
    return Math.min(FETCH_TIMEOUT_MS, remainingMs);
  };

  // 1. Primary single-request prefix autocomplete via NLM Clinical Tables Drug Ingredients API
  const primaryTimeoutMs = getRemainingTimeoutMs();
  if (primaryTimeoutMs === null) {
    partialFailure = true;
  } else {
    try {
      const ctData = await fetchRxNormJson<ClinicalTablesResponse>(
        clinicalTablesUrl,
        primaryTimeoutMs
      );
      const rows = Array.isArray(ctData?.[3]) ? ctData[3] : [];
      for (const row of rows) {
        if (!Array.isArray(row) || row.length < 2) continue;
        const code = typeof row[0] === "string" ? row[0] : "";
        const name = typeof row[1] === "string" ? row[1] : "";
        if (!code || !name) continue;
        addIfAllowed(code, name, "IN");
      }
    } catch (err) {
      primaryError = err;
      partialFailure = true;
    }
  }

  // 2. Fallback to RxNorm /approximateTerm.json + /properties.json when Clinical Tables returns < 6 hits
  // (covers typos and multi-ingredient MIN combos).
  if (collected.length < SUFFICIENT_PRIMARY_HITS) {
    const approxTimeoutMs = getRemainingTimeoutMs();
    if (approxTimeoutMs === null) {
      partialFailure = true;
      fallbackFailed = true;
      if (primaryError !== null) {
        throw primaryError;
      }
    } else {
      const approxUrl = `${RXNORM_BASE_URL}/approximateTerm.json?term=${encodeURIComponent(
        normalizedQuery
      )}&maxEntries=25`;

      let approxData: RxNormApproximateResponse | null = null;
      try {
        approxData = await fetchRxNormJson<RxNormApproximateResponse>(
          approxUrl,
          approxTimeoutMs
        );
      } catch (err) {
        if (primaryError !== null) {
          throw primaryError;
        }
        void err;
        partialFailure = true;
        fallbackFailed = true;
      }

      if (approxData) {
        const uniqueCandidateRxcuis: string[] = [];

        for (const cand of approxData.approximateGroup?.candidate ?? []) {
          if (!cand.rxcui || seenRxcuis.has(cand.rxcui)) continue;
          seenRxcuis.add(cand.rxcui);
          uniqueCandidateRxcuis.push(cand.rxcui);
          if (uniqueCandidateRxcuis.length >= MAX_PROPERTIES_LOOKUPS) break;
        }

        if (uniqueCandidateRxcuis.length > 0) {
          const propertiesTimeoutMs = getRemainingTimeoutMs();
          if (propertiesTimeoutMs === null) {
            partialFailure = true;
            fallbackFailed = true;
          } else {
            const resolvedList = await Promise.all(
              uniqueCandidateRxcuis.map((rxcui) =>
                resolveRxcuiProperties(rxcui, propertiesTimeoutMs)
              )
            );

            for (const item of resolvedList) {
              if (item.failed) {
                partialFailure = true;
                fallbackFailed = true;
              }
              if (!item.props) continue;
              addIfAllowed(item.props.rxcui, item.props.name, item.props.tty);
            }
          }
        }
      }
    }
  }

  if (primaryError !== null && collected.length === 0 && fallbackFailed) {
    throw primaryError;
  }

  // 3. Sort: exact match -> prefix match -> IN before MIN -> shorter name -> alphabetical
  const lowerQuery = normalizedQuery;
  collected.sort((a, b) => {
    const aExact = a.normalizedName === lowerQuery ? 0 : 1;
    const bExact = b.normalizedName === lowerQuery ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;

    const aStarts = a.normalizedName.startsWith(lowerQuery) ? 0 : 1;
    const bStarts = b.normalizedName.startsWith(lowerQuery) ? 0 : 1;
    if (aStarts !== bStarts) return aStarts - bStarts;

    const aTtyRank = a.termType === "IN" ? 0 : 1;
    const bTtyRank = b.termType === "IN" ? 0 : 1;
    if (aTtyRank !== bTtyRank) return aTtyRank - bTtyRank;

    if (a.normalizedName.length !== b.normalizedName.length) {
      return a.normalizedName.length - b.normalizedName.length;
    }

    return a.normalizedName.localeCompare(b.normalizedName);
  });

  return {
    suggestions: collected.slice(0, MAX_SUGGESTIONS),
    partialFailure,
  };
}

const getCachedRxNormSearch = unstable_cache(
  async (normalizedQuery: string): Promise<RxNormSearchMetaResult> => {
    let result: RxNormSearchMetaResult;
    try {
      result = await searchRxNormDrugsWithMetaUncached(normalizedQuery);
    } catch (error) {
      throw new UpstreamRxNormError(error);
    }
    if (result.suggestions.length === 0 || result.partialFailure) {
      throw new UncacheableRxNormResult(result);
    }
    return result;
  },
  ["rxnorm-drugs-v1"],
  { revalidate: CACHE_TTL_SECONDS }
);

/**
 * Searches NLM Clinical Tables (primary prefix autocomplete for RxNorm active ingredients)
 * with RxNorm `/approximateTerm.json` + `/properties.json` fallback when primary hits are sparse.
 * Only caches non-empty, non-degraded suggestion lists for 7 days via `unstable_cache` so
 * empty or degraded responses honor `/api/drugs`'s short/no-store cache headers.
 */
export async function searchRxNormDrugsWithMeta(
  query: string
): Promise<RxNormSearchMetaResult> {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length < 2) {
    return { suggestions: [], partialFailure: false };
  }

  try {
    return await getCachedRxNormSearch(normalizedQuery);
  } catch (error) {
    if (error instanceof UncacheableRxNormResult) {
      return error.result;
    }
    if (error instanceof UpstreamRxNormError) {
      throw error.upstreamError;
    }
    return searchRxNormDrugsWithMetaUncached(normalizedQuery);
  }
}

/**
 * Searches NLM Clinical Tables Drug Ingredients API with RxNorm `/approximateTerm.json` fallback,
 * strictly filtering results to active ingredients (`IN`) and multi-ingredient
 * combinations (`MIN`), discarding dosage-form groups (`DFG`, `SCD`, `SBD`, `GPCK`, `BPCK`, etc.).
 */
export async function searchRxNormDrugs(query: string): Promise<DrugSuggestion[]> {
  const { suggestions } = await searchRxNormDrugsWithMeta(query);
  return suggestions;
}
