import { describe, expect, it } from "vitest";
import { resolveInitialRegion } from "@/lib/region";

describe("resolveInitialRegion", () => {
  it("prioritizes explicit ?region=us over x-vercel-ip-country: BR", () => {
    expect(
      resolveInitialRegion({
        urlRegion: "us",
        countryHeader: "BR",
        acceptLanguage: "pt-BR,pt;q=0.9",
      })
    ).toBe("us");

    expect(
      resolveInitialRegion({
        urlRegion: "US",
        countryHeader: "BR",
        acceptLanguage: "pt-BR",
      })
    ).toBe("us");
  });

  it("prioritizes explicit ?region=br over x-vercel-ip-country: US", () => {
    expect(
      resolveInitialRegion({
        urlRegion: "br",
        countryHeader: "US",
        acceptLanguage: "en-US,en;q=0.9",
      })
    ).toBe("br");

    expect(
      resolveInitialRegion({
        urlRegion: "BR",
        countryHeader: "US",
        acceptLanguage: "en-US",
      })
    ).toBe("br");
  });

  it('defaults to "br" when x-vercel-ip-country is BR and ?region is omitted', () => {
    expect(
      resolveInitialRegion({
        urlRegion: undefined,
        countryHeader: "BR",
        acceptLanguage: "en-US,en;q=0.9",
      })
    ).toBe("br");

    expect(
      resolveInitialRegion({
        urlRegion: null,
        countryHeader: "br",
        acceptLanguage: null,
      })
    ).toBe("br");
  });

  it('defaults to "us" when x-vercel-ip-country is US or missing with en-US', () => {
    expect(
      resolveInitialRegion({
        urlRegion: undefined,
        countryHeader: "US",
        acceptLanguage: "pt-BR,pt;q=0.9",
      })
    ).toBe("us");

    expect(
      resolveInitialRegion({
        urlRegion: undefined,
        countryHeader: null,
        acceptLanguage: "en-US,en;q=0.9",
      })
    ).toBe("us");

    expect(
      resolveInitialRegion({
        urlRegion: undefined,
        countryHeader: null,
        acceptLanguage: "en-US,en;q=0.9,pt-BR;q=0.8",
      })
    ).toBe("us");

    expect(
      resolveInitialRegion({
        urlRegion: "invalid",
        countryHeader: null,
        acceptLanguage: null,
      })
    ).toBe("us");
  });

  it('falls back to "br" in local dev when country header is missing and accept-language prioritizes pt-BR / pt', () => {
    expect(
      resolveInitialRegion({
        urlRegion: undefined,
        countryHeader: null,
        acceptLanguage: "pt-BR,pt;q=0.9",
      })
    ).toBe("br");

    expect(
      resolveInitialRegion({
        urlRegion: undefined,
        countryHeader: undefined,
        acceptLanguage: "pt,en-US;q=0.8,en;q=0.7",
      })
    ).toBe("br");
  });
});
