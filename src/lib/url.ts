/**
 * Validates that an external URL uses an explicit http:// or https:// scheme.
 * Blocks javascript:, data:, vbscript:, and malformed URLs before rendering as an href.
 */
export function sanitizeExternalUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return trimmed;
    }
  } catch {
    return null;
  }

  return null;
}
