import type { DrugSuggestion } from "./types";

const RXNORM_BASE_URL = "https://rxnav.nlm.nih.gov/REST";
const CACHE_TTL_SECONDS = 86400 * 7;
const FETCH_TIMEOUT_MS = 8000;
const MAX_PROPERTIES_LOOKUPS = 8;
const SUFFICIENT_PRIMARY_HITS = 6;

/**
 * Only accept pure active ingredients (IN) and multi-ingredient combinations (MIN).
 * Explicitly excludes dosage-form and clinical product groups (DFG, SCD, SBD, SCDG, SCDF, GPCK, BPCK, etc.).
 */
const ALLOWED_TTY = new Set(["IN", "MIN"]);

interface RxNormConceptProperty {
  rxcui?: string;
  name?: string;
  synonym?: string;
  tty?: string;
}

interface RxNormConceptGroup {
  tty?: string;
  conceptProperties?: RxNormConceptProperty[];
}

interface RxNormDrugsResponse {
  drugGroup?: {
    name?: string | null;
    conceptGroup?: RxNormConceptGroup[];
  };
}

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

/**
 * Removes common pharmaceutical salt forms to improve openFDA matching
 * (e.g., "warfarin sodium" -> "warfarin").
 */
export function stripSaltSuffix(name: string): string {
  const words = name.trim().toLowerCase().split(/\s+/);
  if (words.length <= 1) return name.trim().toLowerCase();

  while (words.length > 1 && SALT_SUFFIXES.includes(words[words.length - 1])) {
    words.pop();
  }
  return words.join(" ");
}

export function toTitleCase(text: string): string {
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (word === "/" ? "/" : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

async function fetchRxNormJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    next: { revalidate: CACHE_TTL_SECONDS },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`RxNorm API returned status ${response.status}`);
  }

  return (await response.json()) as T;
}

async function resolveRxcuiProperties(
  rxcui: string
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
      `${RXNORM_BASE_URL}/rxcui/${encodeURIComponent(trimmed)}/properties.json`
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

/**
 * Searches RxNorm and also reports whether either upstream endpoint failed
 * so HTTP routes can avoid long-TTL edge caching on partial/empty responses.
 */
export async function searchRxNormDrugsWithMeta(query: string): Promise<{
  suggestions: DrugSuggestion[];
  partialFailure: boolean;
}> {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length < 2) {
    return { suggestions: [], partialFailure: false };
  }

  const drugsUrl = `${RXNORM_BASE_URL}/drugs.json?name=${encodeURIComponent(normalizedQuery)}`;
  const approxUrl = `${RXNORM_BASE_URL}/approximateTerm.json?term=${encodeURIComponent(
    normalizedQuery
  )}&maxEntries=25`;

  // Query both RxNorm endpoints in parallel (cached 7d via Next.js fetch cache)
  const [drugsOutcome, approxOutcome] = await Promise.allSettled([
    fetchRxNormJson<RxNormDrugsResponse>(drugsUrl),
    fetchRxNormJson<RxNormApproximateResponse>(approxUrl),
  ]);

  if (drugsOutcome.status === "rejected" && approxOutcome.status === "rejected") {
    throw drugsOutcome.reason;
  }

  let partialFailure =
    drugsOutcome.status === "rejected" || approxOutcome.status === "rejected";

  const drugsData =
    drugsOutcome.status === "fulfilled" ? drugsOutcome.value : null;
  const approxData =
    approxOutcome.status === "fulfilled" ? approxOutcome.value : null;

  const seenNormalized = new Set<string>();
  const collected: DrugSuggestion[] = [];

  const addIfAllowed = (rxcui: string, rawName: string, tty?: string) => {
    if (!tty || !ALLOWED_TTY.has(tty)) return;

    const cleanName = normalizeDrugName(rawName);
    if (!cleanName || cleanName.length < 2) return;

    const dedupeKey = cleanName.toLowerCase();
    if (seenNormalized.has(dedupeKey)) return;
    seenNormalized.add(dedupeKey);

    const displayName = toTitleCase(cleanName);
    collected.push({
      rxcui,
      name: displayName,
      normalizedName: dedupeKey,
      displayLabel: displayName,
      termType: tty,
    });
  };

  // 1. Parse /REST/drugs.json strictly filtering conceptGroup.tty to IN / MIN
  const conceptGroups = drugsData?.drugGroup?.conceptGroup ?? [];
  for (const group of conceptGroups) {
    if (!group.tty || !ALLOWED_TTY.has(group.tty)) continue;
    for (const item of group.conceptProperties ?? []) {
      if (!item.rxcui || !item.name) continue;
      addIfAllowed(item.rxcui, item.name, item.tty ?? group.tty);
    }
  }

  // 2. Resolve unique RxCUIs from /REST/approximateTerm.json and keep ONLY tty IN / MIN
  // Skip follow-up /properties.json fan-out when primary /drugs.json already returns strong IN/MIN hits.
  if (collected.length < SUFFICIENT_PRIMARY_HITS) {
    const uniqueCandidateRxcuis: string[] = [];
    const seenRxcuis = new Set<string>();

    for (const cand of approxData?.approximateGroup?.candidate ?? []) {
      if (!cand.rxcui || seenRxcuis.has(cand.rxcui)) continue;
      seenRxcuis.add(cand.rxcui);
      uniqueCandidateRxcuis.push(cand.rxcui);
      if (uniqueCandidateRxcuis.length >= MAX_PROPERTIES_LOOKUPS) break;
    }

    if (uniqueCandidateRxcuis.length > 0) {
      const resolvedList = await Promise.all(
        uniqueCandidateRxcuis.map((rxcui) => resolveRxcuiProperties(rxcui))
      );

      for (const item of resolvedList) {
        if (item.failed) {
          partialFailure = true;
        }
        if (!item.props) continue;
        addIfAllowed(item.props.rxcui, item.props.name, item.props.tty);
      }
    }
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
    suggestions: collected.slice(0, 8),
    partialFailure,
  };
}

/**
 * Searches RxNorm using `/REST/drugs.json` and `/REST/approximateTerm.json`,
 * strictly filtering results to active ingredients (`IN`) and multi-ingredient
 * combinations (`MIN`), discarding dosage-form groups (`DFG`, `SCD`, `SBD`, `GPCK`, `BPCK`, etc.).
 */
export async function searchRxNormDrugs(query: string): Promise<DrugSuggestion[]> {
  const { suggestions } = await searchRxNormDrugsWithMeta(query);
  return suggestions;
}
