import type { DrugSuggestion, Region, SelectedDrug } from "./types";

export const MAX_SHARE_DRUGS = 8;

function foldForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function slugForMatch(value: string): string {
  return foldForMatch(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Parses the `drugs` query parameter into a deduplicated, normalized list
 * of up to MAX_SHARE_DRUGS terms, preserving order.
 */
export function parseShareDrugsParam(search: string): string[] {
  const params = new URLSearchParams(search);
  const raw = params.get("drugs");
  if (!raw) return [];

  const seen = new Set<string>();
  const terms: string[] = [];

  for (const part of raw.split(",")) {
    const cleaned = part.replace(/\s+/g, " ").trim();
    if (!cleaned) continue;

    const dedupeKey = foldForMatch(cleaned);
    if (!dedupeKey || seen.has(dedupeKey)) continue;

    seen.add(dedupeKey);
    terms.push(cleaned);

    if (terms.length >= MAX_SHARE_DRUGS) break;
  }

  return terms;
}

/**
 * Returns the canonical URL identifier for a selected drug.
 */
export function getDrugShareIdentifier(
  drug: Pick<SelectedDrug, "slug" | "normalizedName" | "name">,
  region: Region
): string {
  const raw =
    region === "br"
      ? drug.slug?.trim() || drug.normalizedName.trim() || drug.name.trim()
      : drug.normalizedName.trim() || drug.name.trim();
  return raw.toLowerCase().replace(/\s+/g, " ");
}

/**
 * Builds a shareable URL with `?region=...&drugs=...` (keeping commas readable
 * while URL-encoding each drug token).
 */
export function buildShareUrl(
  region: Region,
  drugs: Array<Pick<SelectedDrug, "slug" | "normalizedName" | "name">>,
  currentHref: string
): string {
  const url = new URL(currentHref);

  // Deduplicate and cap drug identifiers
  const seen = new Set<string>();
  const encodedDrugs: string[] = [];

  for (const drug of drugs) {
    const id = getDrugShareIdentifier(drug, region);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    encodedDrugs.push(encodeURIComponent(id));
    if (encodedDrugs.length >= MAX_SHARE_DRUGS) break;
  }

  const queryParts: string[] = [`region=${encodeURIComponent(region)}`];

  if (encodedDrugs.length > 0) {
    queryParts.push(`drugs=${encodedDrugs.join(",")}`);
  }

  const queryString = `?${queryParts.join("&")}`;
  return `${url.origin}${url.pathname}${queryString}${url.hash}`;
}

/**
 * Updates the browser URL in-place without adding a history entry.
 */
export function replaceShareUrl(
  region: Region,
  drugs: Array<Pick<SelectedDrug, "slug" | "normalizedName" | "name">>
): void {
  if (typeof window === "undefined") return;
  const nextUrl = buildShareUrl(region, drugs, window.location.href);
  window.history.replaceState(null, "", nextUrl);
}

/**
 * Parses a multi-drug search query separated by `+` or `,` into trimmed terms.
 * Returns terms only when there are 2 to MAX_SHARE_DRUGS (8) non-empty terms,
 * each at least 2 characters long; otherwise returns [].
 */
export function parseMultiDrugQuery(raw: string): string[] {
  if (!raw || (!raw.includes("+") && !raw.includes(","))) {
    return [];
  }

  const terms = raw
    .split(/[+,]/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter((part) => part.length > 0);

  if (terms.length < 2 || terms.length > MAX_SHARE_DRUGS) {
    return [];
  }

  if (terms.some((term) => term.length < 2)) {
    return [];
  }

  return terms;
}

/**
 * Returns true if two drug records represent the same medication.
 */
export function isSameSelectedDrug(
  a: Pick<SelectedDrug, "normalizedName" | "rxcui" | "slug">,
  b: Pick<SelectedDrug, "normalizedName" | "rxcui" | "slug">
): boolean {
  return (
    a.normalizedName.toLowerCase() === b.normalizedName.toLowerCase() ||
    Boolean(a.rxcui && b.rxcui && a.rxcui === b.rxcui) ||
    Boolean(a.slug && b.slug && a.slug === b.slug)
  );
}

const SUGGESTION_MATCH_STOPWORDS = new Set([
  "de",
  "da",
  "do",
  "dos",
  "das",
  "e",
  "and",
  "or",
  "with",
  "com",
  "sodium",
  "potassium",
  "hydrochloride",
  "hcl",
  "calcium",
  "magnesium",
  "oxalate",
  "bisulfate",
  "bitartrate",
  "hydrobromide",
  "sodica",
  "sodico",
  "potassica",
  "potassico",
  "calcica",
  "calcico",
  "magnesica",
  "magnesico",
  "monoidratada",
  "monoidratado",
  "cloridrato",
  "dicloridrato",
  "maleato",
  "oxalato",
  "sulfato",
  "bissulfato",
  "hidrogenossulfato",
  "mesilato",
  "besilato",
  "tartarato",
  "hemitartarato",
  "succinato",
  "fosfato",
  "acetato",
  "fumarato",
  "hemifumarato",
  "bromidrato",
  "citrato",
  "nitrato",
  "gluconato",
  "lactato",
  "carbonato",
]);

function tokenizeForMatch(value: string): string[] {
  return foldForMatch(value)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !SUGGESTION_MATCH_STOPWORDS.has(token));
}

/**
 * Picks the best matching suggestion from `/api/drugs` for a URL drug term.
 * Returns null if no candidate shares meaningful normalized or token overlap.
 */
export function pickBestDrugSuggestion(
  term: string,
  suggestions: DrugSuggestion[]
): DrugSuggestion | null {
  if (suggestions.length === 0) return null;

  const termFolded = foldForMatch(term);
  const termSlug = slugForMatch(term);
  if (!termFolded) return null;

  // 1. Exact match on slug, normalizedName, name, or RxCUI
  const exact = suggestions.find((s) => {
    if (s.slug && s.slug.toLowerCase() === termFolded) return true;
    if (s.slug && slugForMatch(s.slug) === termSlug) return true;
    if (foldForMatch(s.normalizedName) === termFolded) return true;
    if (foldForMatch(s.name) === termFolded) return true;
    if (s.rxcui && s.rxcui === term.trim()) return true;
    return false;
  });
  if (exact) return exact;

  // 2. Prefix match on normalizedName or name
  if (termFolded.length >= 3) {
    const prefix = suggestions.find(
      (s) =>
        foldForMatch(s.normalizedName).startsWith(termFolded) ||
        foldForMatch(s.name).startsWith(termFolded)
    );
    if (prefix) return prefix;
  }

  // 3. Require meaningful token overlap (never blindly return an unrelated suggestions[0])
  const termTokens = tokenizeForMatch(term);
  if (termTokens.length === 0) return null;

  let bestSuggestion: DrugSuggestion | null = null;
  let bestRatio = -1;
  let bestOverlap = -1;
  let bestExtra = Number.POSITIVE_INFINITY;

  for (const s of suggestions) {
    const sTokens = new Set([
      ...tokenizeForMatch(s.normalizedName),
      ...tokenizeForMatch(s.name),
      ...(s.subtitle ? tokenizeForMatch(s.subtitle) : []),
    ]);
    if (sTokens.size === 0) continue;

    const overlapCount = termTokens.filter((token) => sTokens.has(token)).length;
    if (overlapCount === 0) continue;

    const ratio = overlapCount / termTokens.length;
    if (termTokens.length === 1) {
      if (overlapCount !== 1) continue;
    } else if (overlapCount < 2 || ratio < 0.5) {
      continue;
    }

    const extraTokens = sTokens.size - overlapCount;
    if (
      ratio > bestRatio ||
      (ratio === bestRatio && overlapCount > bestOverlap) ||
      (ratio === bestRatio && overlapCount === bestOverlap && extraTokens < bestExtra)
    ) {
      bestSuggestion = s;
      bestRatio = ratio;
      bestOverlap = overlapCount;
      bestExtra = extraTokens;
    }
  }

  return bestSuggestion;
}
