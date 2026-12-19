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

  it("combines NLM Clinical Tables prefix hits with RxNorm IN/MIN fallback and discards dosage-form groups", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("clinicaltables.nlm.nih.gov")) {
        return Promise.resolve(
          jsonResponse([
            1,
            ["11289"],
            null,
            [["11289", "warfarin"]],
          ])
        );
      }

      if (url.includes("/approximateTerm.json")) {
        return Promise.resolve(
          jsonResponse({
            approximateGroup: {
              candidate: [
                { rxcui: "9991" },
                { rxcui: "9992" },
                { rxcui: "19711" },
              ],
            },
          })
        );
      }

      if (url.includes("/rxcui/9991/properties.json")) {
        return Promise.resolve(
          jsonResponse({
            properties: {
              rxcui: "9991",
              name: "warfarin 5 MG Tablet [Coumadin]",
              tty: "SBD",
            },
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

      if (url.includes("/rxcui/19711/properties.json")) {
        return Promise.resolve(
          jsonResponse({
            properties: {
              rxcui: "19711",
              name: "amoxicillin / clavulanate",
              tty: "MIN",
            },
          })
        );
      }

      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchRxNormDrugs("warfarin");

    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes("/drugs.json"))
    ).toBe(false);
    expect(results.map((r) => r.termType)).toEqual(["IN", "IN", "MIN"]);
    expect(results.map((r) => r.normalizedName)).toEqual([
      "warfarin",
      "warfarin potassium",
      "amoxicillin / clavulanate",
    ]);
  });

  it("caps /properties.json candidate lookups at 8 when Clinical Tables hits are sparse", async () => {
    const candidates = Array.from({ length: 15 }, (_, idx) => ({
      rxcui: String(1000 + idx),
    }));

    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("clinicaltables.nlm.nih.gov")) {
        return Promise.resolve(
          jsonResponse([1, ["5640"], null, [["5640", "ibuprofen"]]])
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

  it("resolves prefix queries in a single Clinical Tables request and skips RxNorm fallback when 6+ hits return", async () => {
    const ctRows: Array<[string, string]> = [
      ["161", "acetaminophen"],
      ["167", "acetazolamide"],
      ["14997", "4-cresyl acetate"],
      ["17609", "aluminum acetate"],
      ["54987", "potassium acetate"],
      ["56443", "sodium acetate"],
    ];

    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("clinicaltables.nlm.nih.gov")) {
        return Promise.resolve(
          jsonResponse([ctRows.length, ctRows.map(([c]) => c), null, ctRows])
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const meta = await searchRxNormDrugsWithMeta("aceta");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      "clinicaltables.nlm.nih.gov/api/drug_ingredients/v3/search?terms=aceta&df=code,name&maxList=12"
    );
    expect(meta.partialFailure).toBe(false);
    expect(meta.suggestions).toHaveLength(6);
    expect(meta.suggestions[0]).toMatchObject({
      rxcui: "161",
      name: "Acetaminophen",
      normalizedName: "acetaminophen",
      termType: "IN",
    });
  });

  it("propagates upstream HTTP errors and timeouts when both primary and fallback fail", async () => {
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

  it("returns results and sets partialFailure when Clinical Tables succeeds (<6 hits) and /approximateTerm.json fails", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("clinicaltables.nlm.nih.gov")) {
        return Promise.resolve(
          jsonResponse([1, ["11289"], null, [["11289", "warfarin"]]])
        );
      }
      if (url.includes("/approximateTerm.json")) {
        return Promise.resolve(new Response(null, { status: 503 }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const meta = await searchRxNormDrugsWithMeta("warfarin");
    expect(meta.partialFailure).toBe(true);
    expect(meta.suggestions.map((r) => r.normalizedName)).toEqual(["warfarin"]);
  });

  it("falls back to RxNorm /approximateTerm.json with partialFailure when Clinical Tables rejects", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("clinicaltables.nlm.nih.gov")) {
        return Promise.resolve(new Response(null, { status: 503 }));
      }
      if (url.includes("/approximateTerm.json")) {
        return Promise.resolve(
          jsonResponse({
            approximateGroup: {
              candidate: [{ rxcui: "11289" }],
            },
          })
        );
      }
      if (url.includes("/rxcui/11289/properties.json")) {
        return Promise.resolve(
          jsonResponse({
            properties: { rxcui: "11289", name: "warfarin", tty: "IN" },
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
      if (url.includes("clinicaltables.nlm.nih.gov")) {
        return Promise.resolve(jsonResponse([0, [], null, []]));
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

  it("stops fallback lookups once the shared 10s timeout budget is exhausted", async () => {
    let now = 3_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");

    const fetchMock = vi.fn().mockImplementation(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("clinicaltables.nlm.nih.gov")) {
        now += 6_000;
        return jsonResponse([1, ["11289"], null, [["11289", "warfarin"]]]);
      }
      if (url.includes("/approximateTerm.json")) {
        now += 5_000;
        return jsonResponse({
          approximateGroup: { candidate: [{ rxcui: "9001" }] },
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const meta = await searchRxNormDrugsWithMeta("warfarin");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(timeoutSpy).toHaveBeenNthCalledWith(1, 8_000);
    expect(timeoutSpy).toHaveBeenNthCalledWith(2, 4_000);
    expect(meta.partialFailure).toBe(true);
    expect(meta.suggestions.map((r) => r.normalizedName)).toEqual(["warfarin"]);
  });

  it("strips chained USAN ester/prodrug/salt modifiers cleanly", () => {
    expect(stripSaltSuffix("dabigatran etexilate mesylate")).toBe("dabigatran");
    expect(stripSaltSuffix("candesartan cilexetil")).toBe("candesartan");
    expect(stripSaltSuffix("olmesartan medoxomil")).toBe("olmesartan");
    expect(stripSaltSuffix("perindopril erbumine")).toBe("perindopril");
    expect(stripSaltSuffix("edoxaban tosylate")).toBe("edoxaban");
    expect(stripSaltSuffix("levocetirizine dihydrochloride")).toBe("levocetirizine");
    expect(stripSaltSuffix("fluticasone propionate")).toBe("fluticasone");
    expect(stripSaltSuffix("omeprazole magnesium hemihydrate")).toBe("omeprazole");
  });

  it("throws an upstream error when primary Clinical Tables fails and all fallback /properties.json lookups fail with zero suggestions", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("clinicaltables.nlm.nih.gov")) {
        return Promise.resolve(new Response(null, { status: 503 }));
      }
      if (url.includes("/approximateTerm.json")) {
        return Promise.resolve(
          jsonResponse({
            approximateGroup: {
              candidate: [{ rxcui: "11289" }, { rxcui: "5640" }],
            },
          })
        );
      }
      if (url.includes("/properties.json")) {
        return Promise.resolve(new Response(null, { status: 503 }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(searchRxNormDrugsWithMeta("warfarin")).rejects.toThrow(
      /RxNorm API returned status 503/
    );
  });

  it("guards inorganic/mineral salts from collapsing to bare counterions while stripping organic salts and lithium carbonate", () => {
    // Inorganic mineral salts must stay intact
    expect(stripSaltSuffix("calcium carbonate")).toBe("calcium carbonate");
    expect(stripSaltSuffix("sodium bicarbonate")).toBe("sodium bicarbonate");
    expect(stripSaltSuffix("magnesium hydroxide")).toBe("magnesium hydroxide");
    expect(stripSaltSuffix("potassium citrate")).toBe("potassium citrate");
    expect(stripSaltSuffix("ferrous sulfate")).toBe("ferrous sulfate");
    expect(stripSaltSuffix("aluminum hydroxide")).toBe("aluminum hydroxide");
    expect(stripSaltSuffix("zinc oxide")).toBe("zinc oxide");
    expect(stripSaltSuffix("calcium carbonate monohydrate")).toBe(
      "calcium carbonate"
    );

    // Lithium carbonate and organic counterion salts must still strip cleanly
    expect(stripSaltSuffix("lithium carbonate")).toBe("lithium");
    expect(stripSaltSuffix("warfarin sodium")).toBe("warfarin");
    expect(stripSaltSuffix("atorvastatin calcium")).toBe("atorvastatin");
    expect(stripSaltSuffix("losartan potassium")).toBe("losartan");
    expect(stripSaltSuffix("esomeprazole magnesium")).toBe("esomeprazole");
  });

  it("uses cache: no-store on raw upstream autocomplete fetches so empty results are not pinned for 7 days", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("clinicaltables.nlm.nih.gov")) {
        return Promise.resolve(jsonResponse([0, [], null, []]));
      }
      return Promise.resolve(jsonResponse({ approximateGroup: {} }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const meta = await searchRxNormDrugsWithMeta("zzzzunknown");
    expect(meta.suggestions).toEqual([]);
    expect(fetchMock).toHaveBeenCalled();
    for (const [, init] of fetchMock.mock.calls) {
      expect((init as RequestInit | undefined)?.cache).toBe("no-store");
    }
  });
});
