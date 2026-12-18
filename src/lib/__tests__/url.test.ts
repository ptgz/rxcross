import { describe, expect, it } from "vitest";
import { sanitizeExternalUrl } from "@/lib/url";

describe("sanitizeExternalUrl", () => {
  it("allows http and https URLs and trims surrounding whitespace", () => {
    expect(sanitizeExternalUrl("https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=123")).toBe(
      "https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=123"
    );
    expect(sanitizeExternalUrl("  http://example.com/bula  ")).toBe(
      "http://example.com/bula"
    );
  });

  it("blocks javascript:, data:, vbscript:, relative, and malformed URLs", () => {
    expect(sanitizeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeExternalUrl("JAVASCRIPT:alert(1)")).toBeNull();
    expect(sanitizeExternalUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeExternalUrl("vbscript:msgbox(1)")).toBeNull();
    expect(sanitizeExternalUrl("/relative/path")).toBeNull();
    expect(sanitizeExternalUrl("not a valid url")).toBeNull();
    expect(sanitizeExternalUrl("")).toBeNull();
    expect(sanitizeExternalUrl(null)).toBeNull();
    expect(sanitizeExternalUrl(undefined)).toBeNull();
  });
});
