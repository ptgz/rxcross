import { afterEach, describe, expect, it, vi } from "vitest";
import {
  searchRxNormDrugs,
  searchRxNormDrugsWithMeta,
  stripSaltSuffix,
} from "@/lib/rxnorm";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("RxNorm client (searchRxNormDrugs)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("filters strictly to IN and MIN concepts and discards dosage-form groups", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("/drugs.json")) {
        return Promise.resolve(
          jsonResponse({
            drugGroup: {
              conceptGroup: [
                {
                  tty: "IN",
                  conceptProperties: [
                    { rxcui: "11289", name: "warfarin", tty: "IN" },
                  ],
                },
                {
                  tty: "MIN",
                  conceptProperties: [
                    {
                      rxcui: "197381",
                      name: "amoxicillin / clavulanate",
                      tty: "MIN",
                    },
                  ],
                },
                {
                  tty: "SCD",
                  conceptProperties: [
                    { rxcui: "855332", name: "warfarin sodium 5 MG Oral Tablet", tty: "SCD" },
                  ],
                },
                {
                  tty: "DFG",
                  conceptProperties: [
                    { rxcui: "1156789", name: "Warfarin Oral Product", tty: "DFG" },
                  ],
                },
              ],
            },
          })
        );
      }

      if (url.includes("/approximateTerm.json")) {
        return Promise.resolve(
          jsonResponse({
            approximateGroup: {
              candidate: [
                { rxcui: "9991" },
                { rxcui: "9992" },
              ],
            },
          })
        );
      }

      if (url.includes("/rxcui/9991/properties.json")) {
        return Promise.resolve(
          jsonResponse({
            properties: { rxcui: "9991", name: "warfarin 5 MG Tablet [Coumadin]", tty: "SBD" },
          })
        );
      }

      if (url.includes("/rxcui/9992/properties.json")) {
        return Promise.resolve(
          jsonResponse({
            properties: { rxcui: "9992", name: "warfarin potassium", tty: "IN" },
          })
        );
      }

      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchRxNormDrugs("warfarin");

    expect(results.map((r) => r.termType)).toEqual(["IN", "IN", "MIN"]);
    expect(results.map((r) => r.normalizedName)).toEqual([
      "warfarin",
      "warfarin potassium",
      "amoxicillin / clavulanate",
    ]);
  });

  it("caps /properties.json candidate lookups at 8 when primary IN/MIN hits are sparse", async () => {
    const candidates = Array.from({ length: 15 }, (_, idx) => ({
      rxcui: String(1000 + idx),
    }));

    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("/drugs.json")) {
        return Promise.resolve(
          jsonResponse({
            drugGroup: {
              conceptGroup: [
                {
                  tty: "IN",
                  conceptProperties: [{ rxcui: "5640", name: "ibuprofen", tty: "IN" }],
                },
              ],
            },
          })
        );
      }

      if (url.includes("/approximateTerm.json")) {
        return Promise.resolve(
          jsonResponse({ approximateGroup: { candidate: candidates } })
        );
      }

      if (url.includes("/properties.json")) {
        const match = /\/rxcui\/(\d+)\/properties\.json/.exec(url);
        const idx = Number(match?.[1] ?? "1000") - 1000;
        const suffix = String.fromCharCode(97 + idx);
        return Promise.resolve(
          jsonResponse({
            properties: {
              rxcui: match?.[1] ?? "0",
              name: `ibuprofen variant ${suffix}`,
              tty: "IN",
            },
          })
        );
      }

      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchRxNormDrugs("ibuprofen");

    const propertiesCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes("/properties.json")
    );
    expect(propertiesCalls).toHaveLength(8);
    expect(results).toHaveLength(8);
  });

  it("skips /properties.json follow-up pass when primary /drugs.json returns 6+ IN/MIN hits", async () => {
    const primaryItems = Array.from({ length: 6 }, (_, idx) => ({
      rxcui: String(2000 + idx),
      name: `statin-${idx + 1}`,
      tty: "IN",
    }));

    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("/drugs.json")) {
        return Promise.resolve(
          jsonResponse({
            drugGroup: {
              conceptGroup: [{ tty: "IN", conceptProperties: primaryItems }],
            },
          })
        );
      }

      if (url.includes("/approximateTerm.json")) {
        return Promise.resolve(
          jsonResponse({
            approximateGroup: {
              candidate: [{ rxcui: "9001" }, { rxcui: "9002" }],
            },
          })
        );
      }

      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchRxNormDrugs("statin");

    const propertiesCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes("/properties.json")
    );
    expect(propertiesCalls).toHaveLength(0);
    expect(results).toHaveLength(6);
  });

  it("propagates upstream HTTP errors and timeouts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 503 }))
    );

    await expect(searchRxNormDrugs("warfarin")).rejects.toThrow(
      /RxNorm API returned status 503/
    );

    const timeoutError = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(timeoutError));

    await expect(searchRxNormDrugs("warfarin")).rejects.toThrow(/aborted/i);
  });

  it("returns results when only one of /drugs.json or /approximateTerm.json fails", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("/drugs.json")) {
        return Promise.resolve(
          jsonResponse({
            drugGroup: {
              conceptGroup: [
                {
                  tty: "IN",
                  conceptProperties: [
                    { rxcui: "11289", name: "warfarin", tty: "IN" },
                  ],
                },
              ],
            },
          })
        );
      }
      if (url.includes("/approximateTerm.json")) {
        return Promise.resolve(new Response(null, { status: 503 }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchRxNormDrugs("warfarin");
    expect(results.map((r) => r.normalizedName)).toEqual(["warfarin"]);
  });

  it("reports partialFailure when only one RxNorm endpoint rejects", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("/drugs.json")) {
        return Promise.resolve(
          jsonResponse({
            drugGroup: {
              conceptGroup: [
                {
                  tty: "IN",
                  conceptProperties: [
                    { rxcui: "11289", name: "warfarin", tty: "IN" },
                  ],
                },
              ],
            },
          })
        );
      }
      return Promise.resolve(new Response(null, { status: 503 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const meta = await searchRxNormDrugsWithMeta("warfarin");
    expect(meta.partialFailure).toBe(true);
    expect(meta.suggestions.map((r) => r.normalizedName)).toEqual(["warfarin"]);
  });

  it("strips newly added common FDA salts (oxalate, bisulfate, bitartrate, hydrobromide, magnesium)", () => {
    expect(stripSaltSuffix("escitalopram oxalate")).toBe("escitalopram");
    expect(stripSaltSuffix("clopidogrel bisulfate")).toBe("clopidogrel");
    expect(stripSaltSuffix("hydrocodone bitartrate")).toBe("hydrocodone");
    expect(stripSaltSuffix("dextromethorphan hydrobromide")).toBe(
      "dextromethorphan"
    );
    expect(stripSaltSuffix("omeprazole magnesium")).toBe("omeprazole");
  });

  it("sets partialFailure when any /properties.json lookup fails or times out", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("/drugs.json")) {
        return Promise.resolve(
          jsonResponse({ drugGroup: { conceptGroup: [] } })
        );
      }
      if (url.includes("/approximateTerm.json")) {
        return Promise.resolve(
          jsonResponse({
            approximateGroup: {
              candidate: [{ rxcui: "9001" }, { rxcui: "9002" }],
            },
          })
        );
      }
      if (url.includes("/rxcui/9001/properties.json")) {
        return Promise.resolve(new Response(null, { status: 503 }));
      }
      if (url.includes("/rxcui/9002/properties.json")) {
        return Promise.resolve(
          jsonResponse({
            properties: { rxcui: "9002", name: "warfarin", tty: "IN" },
          })
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const meta = await searchRxNormDrugsWithMeta("warfarin");
    expect(meta.partialFailure).toBe(true);
    expect(meta.suggestions.map((r) => r.normalizedName)).toEqual(["warfarin"]);
  });
});
