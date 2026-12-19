import { PT_SALT_PREFIXES } from "./interactions";
import { MAX_SHARE_DRUGS, pickBestDrugSuggestion } from "./share-url";
import type { DrugSuggestion, Region, SelectedDrug } from "./types";

interface AliasEntry {
  us: string;
  br: string;
  usAliases?: string[];
  brAliases?: string[];
}

const CROSS_REGION_ALIASES: AliasEntry[] = [
  { us: "dipyrone", br: "dipirona", usAliases: ["metamizole", "metamizol"] },
  { us: "acetaminophen", br: "paracetamol" },
  { us: "aspirin", br: "ácido acetilsalicílico" },
  { us: "albuterol", br: "salbutamol" },
  { us: "epinephrine", br: "adrenalina" },
  { us: "ibuprofen", br: "ibuprofeno" },
  { us: "naproxen", br: "naproxeno" },
  { us: "diclofenac", br: "diclofenaco" },
  { us: "warfarin", br: "varfarina" },
  { us: "simvastatin", br: "sinvastatina" },
  { us: "clarithromycin", br: "claritromicina" },
  { us: "azithromycin", br: "azitromicina" },
  { us: "amoxicillin", br: "amoxicilina" },
  { us: "fluoxetine", br: "fluoxetina" },
  { us: "sertraline", br: "sertralina" },
  { us: "omeprazole", br: "omeprazol" },
];

function foldKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const COMMON_SALT_SUFFIX_RE =
  /\s+(?:de\s+(?:sodio|potassio|calcio|magnesio)|sodium|potassium|calcium|magnesium|hydrochloride|hcl|sulfate|phosphate|maleate|tartrate|mesylate|besylate|succinate|fumarate|citrate|acetate|oxalate|bisulfate|bitartrate|hydrobromide|monohydrate|dihydrate|trihydrate|sodica|sodico|potassica|potassico|calcica|calcico|magnesica|magnesico|cloridrato|sulfato|bissulfato|hidrogenossulfato|fosfato|maleato|tartarato|mesilato|besilato|succinato|fumarato|citrato|acetato|monoidratada|monoidratado|di-hidratada|di-hidratado|diidratada|diidratado|tri-hidratada|tri-hidratado|triidratada|triidratado|anidra|anidro|dissodica|dissodico|hemidratada|hemidratado)$/i;

function stripCommonSaltSuffix(folded: string): string {
  let current = folded;
  for (const prefix of PT_SALT_PREFIXES) {
    if (current.startsWith(prefix)) {
      current = current.slice(prefix.length).trim();
      break;
    }
  }
  for (let i = 0; i < 2; i++) {
    const next = current.replace(COMMON_SALT_SUFFIX_RE, "").trim();
    if (next === current) break;
    current = next;
  }
  return current;
}

const TO_BR_MAP = new Map<string, string>();
const TO_US_MAP = new Map<string, string>();

for (const entry of CROSS_REGION_ALIASES) {
  const usKeys = [entry.us, ...(entry.usAliases ?? [])];
  const brKeys = [entry.br, ...(entry.brAliases ?? [])];

  for (const key of [...usKeys, ...brKeys]) {
    const folded = foldKey(key);
    TO_BR_MAP.set(folded, entry.br);
    TO_US_MAP.set(folded, entry.us);
  }
}

const EN_TO_PT_SUFFIXES: ReadonlyArray<[RegExp, string]> = [
  [/cycline$/i, "ciclina"],
  [/pramine$/i, "pramina"],
  [/cillin$/i, "cilina"],
  [/sartan$/i, "sartana"],
  [/statin$/i, "statina"],
  [/mycin$/i, "micina"],
  [/ine$/i, "ina"],
  [/ide$/i, "ida"],
  [/ate$/i, "ato"],
  [/ole$/i, "ol"],
  [/one$/i, "ona"],
  [/fen$/i, "feno"],
  [/xen$/i, "xeno"],
  [/fan$/i, "fano"],
];

const PT_TO_EN_SUFFIXES: ReadonlyArray<[RegExp, string]> = [
  [/statina$/i, "statin"],
  [/ciclina$/i, "cycline"],
  [/sartana$/i, "sartan"],
  [/pramina$/i, "pramine"],
  [/micina$/i, "mycin"],
  [/cilina$/i, "cillin"],
  [/feno$/i, "fen"],
  [/xeno$/i, "xen"],
  [/fano$/i, "fan"],
  [/ina$/i, "ine"],
  [/ida$/i, "ide"],
  [/ato$/i, "ate"],
  [/ona$/i, "one"],
  [/ol$/i, "ole"],
];

function lookupExplicitAlias(
  folded: string,
  targetRegion: Region
): string | null {
  const targetMap = targetRegion === "br" ? TO_BR_MAP : TO_US_MAP;
  const direct = targetMap.get(folded);
  if (direct) return direct;

  const stripped = stripCommonSaltSuffix(folded);
  if (stripped && stripped !== folded) {
    const strippedMatch = targetMap.get(stripped);
    if (strippedMatch) return strippedMatch;
  }

  return null;
}

function applySuffixSwap(
  word: string,
  rules: ReadonlyArray<[RegExp, string]>
): string {
  for (const [pattern, replacement] of rules) {
    if (pattern.test(word)) {
      return word.replace(pattern, replacement);
    }
  }
  return word;
}

function heuristicTranslate(name: string, targetRegion: Region): string {
  const base = stripCommonSaltSuffix(foldKey(name));
  if (!base) return "";

  if (targetRegion === "br") {
    let result = applySuffixSwap(base, EN_TO_PT_SUFFIXES);
    result = result
      .replace(/ph/g, "f")
      .replace(/th/g, "t")
      .replace(/ch(?=[aeiou])/g, "c")
      .replace(/y/g, "i")
      .replace(/([lmnprst])\1/g, "$1");
    return result;
  }

  return applySuffixSwap(base, PT_TO_EN_SUFFIXES);
}

/**
 * Returns an ordered, deduplicated list of search queries to try in the target region:
 * 1. Explicit alias (accent- and case-insensitive) if one exists
 * 2. Original name as-is (so identical INN names like escitalopram match safely first)
 * 3. Heuristic spelling guess (only if different from the above)
 */
export function getDrugSearchCandidates(
  name: string,
  targetRegion: Region
): string[] {
  const trimmed = name.trim();
  if (!trimmed) return [];

  const candidates: string[] = [];
  const seen = new Set<string>();

  function add(candidate: string | null) {
    if (!candidate) return;
    const cleaned = candidate.trim();
    if (!cleaned) return;
    const key = foldKey(cleaned);
    if (!key || seen.has(key)) return;
    seen.add(key);
    candidates.push(cleaned);
  }

  const folded = foldKey(trimmed);

  // 1. Explicit alias
  add(lookupExplicitAlias(folded, targetRegion));

  // 2. Original name as-is
  add(trimmed);

  // 3. Heuristic spelling guess
  add(heuristicTranslate(trimmed, targetRegion));

  return candidates;
}

/**
 * Translates common active ingredient names between US (English) and BR (Portuguese)
 * using the explicit alias map first, then falling back to the heuristic spelling guess.
 */
export function translateDrugName(name: string, targetRegion: Region): string {
  const trimmed = name.trim();
  if (!trimmed) return "";

  const folded = foldKey(trimmed);
  const explicit = lookupExplicitAlias(folded, targetRegion);
  if (explicit) return explicit;

  const heuristic = heuristicTranslate(trimmed, targetRegion);
  if (heuristic && heuristic !== folded) return heuristic;

  return trimmed;
}

export interface RegionDrugResolutionResult {
  drugs: SelectedDrug[];
  unmatchedTerms: string[];
  firstApiError: string | null;
  hadNetworkError: boolean;
}

/**
 * Translates and resolves a list of selected drugs into the target region via `/api/drugs`,
 * deduplicating matches up to `MAX_SHARE_DRUGS` and tracking any unmatched terms.
 */
export async function resolveDrugsForRegion(
  sourceDrugs: SelectedDrug[],
  targetRegion: Region,
  signal?: AbortSignal
): Promise<RegionDrugResolutionResult> {
  const lookups = await Promise.all(
    sourceDrugs.map(async (drug) => {
      const candidates = getDrugSearchCandidates(
        drug.normalizedName || drug.name,
        targetRegion
      );
      let apiError: string | null = null;
      let hadNetworkError = false;

      for (const candidate of candidates) {
        if (signal?.aborted) {
          throw new DOMException("The operation was aborted.", "AbortError");
        }

        try {
          const res = await fetch(
            `/api/drugs?q=${encodeURIComponent(candidate)}&region=${targetRegion}`,
            { signal }
          );
          const data = (await res.json()) as {
            suggestions?: DrugSuggestion[];
            error?: string;
          };
          if (!res.ok) {
            if (!apiError && data.error) {
              apiError = data.error;
            }
            continue;
          }
          const best = pickBestDrugSuggestion(
            candidate,
            data.suggestions ?? []
          );
          if (best) {
            return {
              term: drug.name,
              drug: {
                rxcui: best.rxcui,
                slug: best.slug,
                name: best.name,
                normalizedName: best.normalizedName,
              } as SelectedDrug,
              apiError: null,
              hadNetworkError: false,
            };
          }
        } catch (err) {
          if ((err as Error).name === "AbortError" || signal?.aborted) {
            throw err;
          }
          hadNetworkError = true;
        }
      }

      return {
        term: drug.name,
        drug: null as SelectedDrug | null,
        apiError,
        hadNetworkError,
      };
    })
  );

  const resolved: SelectedDrug[] = [];
  const unmatchedTerms: string[] = [];
  let firstApiError: string | null = null;
  let hadNetworkError = false;

  for (const item of lookups) {
    if (item.apiError && !firstApiError) {
      firstApiError = item.apiError;
    }
    if (item.hadNetworkError) {
      hadNetworkError = true;
    }
    if (!item.drug) {
      if (!item.apiError && !item.hadNetworkError) {
        unmatchedTerms.push(item.term);
      }
      continue;
    }
    const isDuplicate = resolved.some(
      (existing) =>
        existing.normalizedName.toLowerCase() ===
          item.drug!.normalizedName.toLowerCase() ||
        (existing.rxcui &&
          item.drug!.rxcui &&
          existing.rxcui === item.drug!.rxcui) ||
        (existing.slug &&
          item.drug!.slug &&
          existing.slug === item.drug!.slug)
    );
    if (!isDuplicate && resolved.length < MAX_SHARE_DRUGS) {
      resolved.push(item.drug);
    }
  }

  return {
    drugs: resolved,
    unmatchedTerms,
    firstApiError,
    hadNetworkError,
  };
}
