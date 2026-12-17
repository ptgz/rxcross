import type { DrugSuggestion, Region, SelectedDrug } from "./types";

export const MAX_SHARE_DRUGS = 8;

export function parseRegionParam(raw: string | null): Region {
  return raw?.toLowerCase() === "br" ? "br" : "us";
}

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

  const queryParts: string[] = [];

  if (encodedDrugs.length > 0) {
    queryParts.push(`region=${encodeURIComponent(region)}`);
    queryParts.push(`drugs=${encodedDrugs.join(",")}`);
  } else if (region === "br") {
    queryParts.push("region=br");
  }

  const queryString = queryParts.length > 0 ? `?${queryParts.join("&")}` : "";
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
 * Picks the best matching suggestion from `/api/drugs` for a URL drug term.
 */
export function pickBestDrugSuggestion(
  term: string,
  suggestions: DrugSuggestion[]
): DrugSuggestion | null {
  if (suggestions.length === 0) return null;

  const termFolded = foldForMatch(term);
  const termSlug = slugForMatch(term);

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
  const prefix = suggestions.find(
    (s) =>
      foldForMatch(s.normalizedName).startsWith(termFolded) ||
      foldForMatch(s.name).startsWith(termFolded)
  );
  if (prefix) return prefix;

  // 3. Fallback to highest-ranked API suggestion
  return suggestions[0];
}
