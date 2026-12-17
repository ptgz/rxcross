import type { Region } from "./types";

export interface ResolveInitialRegionInput {
  urlRegion?: string | string[] | null;
  countryHeader?: string | null;
  acceptLanguage?: string | null;
}

/**
 * Parses an explicit `?region=` query value, returning `null` when absent or invalid.
 */
export function parseExplicitRegion(
  raw?: string | string[] | null
): Region | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const normalized = value?.trim().toLowerCase();
  if (normalized === "us" || normalized === "br") {
    return normalized;
  }
  return null;
}

function prefersPortuguese(acceptLanguage?: string | null): boolean {
  if (!acceptLanguage) return false;

  let bestTag = "";
  let bestQ = -1;

  for (const part of acceptLanguage.split(",")) {
    const segments = part.split(";");
    const tag = segments[0]?.trim().toLowerCase();
    if (!tag) continue;

    let q = 1;
    for (let i = 1; i < segments.length; i++) {
      const match = segments[i]?.trim().match(/^q=([0-9.]+)$/i);
      if (match) {
        const parsed = Number.parseFloat(match[1]);
        if (Number.isFinite(parsed)) {
          q = parsed;
        }
      }
    }

    if (q > bestQ) {
      bestQ = q;
      bestTag = tag;
    }
  }

  return bestQ > 0 && (bestTag === "pt" || bestTag.startsWith("pt-"));
}

/**
 * Resolves the initial region for a request with explicit URL precedence:
 * 1. Explicit `?region=us|br`
 * 2. Vercel geo header `x-vercel-ip-country: BR`
 * 3. `Accept-Language` prioritizing `pt` / `pt-BR` when country header is absent (local dev)
 * 4. Default `"us"`
 */
export function resolveInitialRegion({
  urlRegion,
  countryHeader,
  acceptLanguage,
}: ResolveInitialRegionInput): Region {
  const explicit = parseExplicitRegion(urlRegion);
  if (explicit) return explicit;

  const normalizedCountry = countryHeader?.trim().toUpperCase();
  if (normalizedCountry === "BR") return "br";

  if (!normalizedCountry && prefersPortuguese(acceptLanguage)) {
    return "br";
  }

  return "us";
}
