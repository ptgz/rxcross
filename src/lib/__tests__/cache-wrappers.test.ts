import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface CacheEntry {
  value: unknown;
  revalidate?: number | false;
}

const cacheStore = new Map<string, CacheEntry>();

vi.mock("next/cache", () => ({
  unstable_cache: <Args extends unknown[], Result>(
    cb: (...args: Args) => Promise<Result>,
    keyParts?: string[],
    options?: { revalidate?: number | false; tags?: string[] }
  ) => {
    const prefix = (keyParts ?? []).join("::");
    return async (...args: Args): Promise<Result> => {
      const key = `${prefix}::${JSON.stringify(args)}`;
      const existing = cacheStore.get(key);
      if (existing) {
        return JSON.parse(JSON.stringify(existing.value)) as Result;
      }
      const result = await cb(...args);
      cacheStore.set(key, {
        value: JSON.parse(JSON.stringify(result)),
        revalidate: options?.revalidate,
      });
      return result;
    };
  },
}));

import { fetchOpenFdaLabel } from "@/lib/openfda";
import { fetchPrescriBula, searchPrescriDrugs } from "@/lib/prescri";
import { searchRxNormDrugsWithMeta } from "@/lib/rxnorm";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("unstable_cache wrappers", () => {
  const originalPrescriKey = process.env.PRESCRI_API_KEY;

  beforeEach(() => {
    cacheStore.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (originalPrescriKey === undefined) {
      delete process.env.PRESCRI_API_KEY;
    } else {
      process.env.PRESCRI_API_KEY = originalPrescriKey;
    }
  });

  describe("openfda (fetchOpenFdaLabel)", () => {
    it("caches found: true labels for 7 days and skips fetch on repeat calls", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          results: [
            {
              set_id: "cached-warfarin",
              openfda: {
                generic_name: ["WARFARIN"],
                pharm_class_epc: ["Vitamin K Antagonist [EPC]"],
              },
              drug_interactions: ["Avoid concomitant NSAIDs."],
            },
          ],
        })
      );
      vi.stubGlobal("fetch", fetchMock);

      const first = await fetchOpenFdaLabel({
        rxcui: "11289",
        name: "Warfarin",
        normalizedName: "warfarin",
      });
      const second = await fetchOpenFdaLabel({
        rxcui: "11289",
        name: "warfarin",
        normalizedName: "warfarin",
      });

      expect(first.found).toBe(true);
      expect(second.found).toBe(true);
      expect(second.setId).toBe("cached-warfarin");
      expect(second.queryName).toBe("warfarin");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const foundEntries = Array.from(cacheStore.entries()).filter(([k]) =>
        k.startsWith("openfda-label-v2::")
      );
      expect(foundEntries).toHaveLength(1);
      expect(foundEntries[0]?.[1].revalidate).toBe(86400 * 7);
    });

    it("caches deterministic NOT_FOUND results in the 1-hour negative cache and serves hits without refetching", async () => {
      const fetchMock = vi
        .fn()
        .mockImplementation(() => Promise.resolve(new Response(null, { status: 404 })));
      vi.stubGlobal("fetch", fetchMock);

      const first = await fetchOpenFdaLabel({
        rxcui: "999999",
        name: "UnknownDrug",
        normalizedName: "unknowndrug",
      });
      const callsAfterFirst = fetchMock.mock.calls.length;

      const second = await fetchOpenFdaLabel({
        rxcui: "999999",
        name: "unknowndrug",
        normalizedName: "unknowndrug",
      });

      expect(first.found).toBe(false);
      expect(first.errorCode).toBe("NOT_FOUND");
      expect(second.found).toBe(false);
      expect(second.errorCode).toBe("NOT_FOUND");
      expect(second.queryName).toBe("unknowndrug");
      expect(callsAfterFirst).toBeGreaterThan(0);
      expect(fetchMock).toHaveBeenCalledTimes(callsAfterFirst);

      const negEntries = Array.from(cacheStore.entries()).filter(([k]) =>
        k.startsWith("openfda-label-not-found-v1::")
      );
      expect(negEntries).toHaveLength(1);
      expect(negEntries[0]?.[1].revalidate).toBe(3600);
      expect(
        Array.from(cacheStore.keys()).some((k) => k.startsWith("openfda-label-v2::"))
      ).toBe(false);
    });

    it("leaves RATE_LIMITED and UPSTREAM_ERROR uncached", async () => {
      const rateLimitMock = vi
        .fn()
        .mockImplementation(() => Promise.resolve(new Response(null, { status: 429 })));
      vi.stubGlobal("fetch", rateLimitMock);

      const r1 = await fetchOpenFdaLabel({
        rxcui: "5640",
        name: "Ibuprofen",
        normalizedName: "ibuprofen",
      });
      const r2 = await fetchOpenFdaLabel({
        rxcui: "5640",
        name: "Ibuprofen",
        normalizedName: "ibuprofen",
      });

      expect(r1.errorCode).toBe("RATE_LIMITED");
      expect(r2.errorCode).toBe("RATE_LIMITED");
      expect(rateLimitMock).toHaveBeenCalledTimes(2);
      expect(cacheStore.size).toBe(0);

      const upstreamMock = vi
        .fn()
        .mockImplementation(() => Promise.resolve(new Response(null, { status: 503 })));
      vi.stubGlobal("fetch", upstreamMock);

      const u1 = await fetchOpenFdaLabel({
        rxcui: "161",
        name: "Acetaminophen",
        normalizedName: "acetaminophen",
      });
      const callsAfterFirst = upstreamMock.mock.calls.length;
      const u2 = await fetchOpenFdaLabel({
        rxcui: "161",
        name: "Acetaminophen",
        normalizedName: "acetaminophen",
      });

      expect(u1.errorCode).toBe("UPSTREAM_ERROR");
      expect(u2.errorCode).toBe("UPSTREAM_ERROR");
      expect(upstreamMock.mock.calls.length).toBe(callsAfterFirst * 2);
      expect(cacheStore.size).toBe(0);
    });
  });

  describe("rxnorm (searchRxNormDrugsWithMeta)", () => {
    it("caches non-empty, non-degraded results for 7 days", async () => {
      const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);
        if (url.includes("clinicaltables.nlm.nih.gov")) {
          return Promise.resolve(
            jsonResponse([
              6,
              ["161", "167", "14997", "17609", "54987", "56443"],
              null,
              [
                ["161", "acetaminophen"],
                ["167", "acetazolamide"],
                ["14997", "4-cresyl acetate"],
                ["17609", "aluminum acetate"],
                ["54987", "potassium acetate"],
                ["56443", "sodium acetate"],
              ],
            ])
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      });
      vi.stubGlobal("fetch", fetchMock);

      const first = await searchRxNormDrugsWithMeta("aceta");
      const second = await searchRxNormDrugsWithMeta("aceta");

      expect(first.partialFailure).toBe(false);
      expect(first.suggestions).toHaveLength(6);
      expect(second.suggestions).toHaveLength(6);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const entry = Array.from(cacheStore.entries()).find(([k]) =>
        k.startsWith("rxnorm-drugs-v1::")
      );
      expect(entry?.[1].revalidate).toBe(86400 * 7);
    });

    it("does not cache empty or degraded (partialFailure) results", async () => {
      const emptyMock = vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);
        if (url.includes("clinicaltables.nlm.nih.gov")) {
          return Promise.resolve(jsonResponse([0, [], null, []]));
        }
        return Promise.resolve(jsonResponse({ approximateGroup: {} }));
      });
      vi.stubGlobal("fetch", emptyMock);

      const e1 = await searchRxNormDrugsWithMeta("zzzznone");
      const emptyCallsAfterFirst = emptyMock.mock.calls.length;
      const e2 = await searchRxNormDrugsWithMeta("zzzznone");

      expect(e1.suggestions).toEqual([]);
      expect(e2.suggestions).toEqual([]);
      expect(emptyMock.mock.calls.length).toBe(emptyCallsAfterFirst * 2);
      expect(cacheStore.size).toBe(0);

      const degradedMock = vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);
        if (url.includes("clinicaltables.nlm.nih.gov")) {
          return Promise.resolve(
            jsonResponse([1, ["11289"], null, [["11289", "warfarin"]]])
          );
        }
        return Promise.resolve(new Response(null, { status: 503 }));
      });
      vi.stubGlobal("fetch", degradedMock);

      const d1 = await searchRxNormDrugsWithMeta("warfarin");
      const degradedCallsAfterFirst = degradedMock.mock.calls.length;
      const d2 = await searchRxNormDrugsWithMeta("warfarin");

      expect(d1.partialFailure).toBe(true);
      expect(d1.suggestions).toHaveLength(1);
      expect(d2.partialFailure).toBe(true);
      expect(degradedMock.mock.calls.length).toBe(degradedCallsAfterFirst * 2);
      expect(cacheStore.size).toBe(0);
    });
  });

  describe("prescri (searchPrescriDrugs)", () => {
    it("caches non-empty BR search results for 7 days", async () => {
      process.env.PRESCRI_API_KEY = "test-prescri-key";

      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          resultados: [
            { tipo: "principio_ativo", titulo: "Dipirona", slug: "dipirona" },
          ],
        })
      );
      vi.stubGlobal("fetch", fetchMock);

      const first = await searchPrescriDrugs("dipirona");
      const second = await searchPrescriDrugs("dipirona");

      expect(first).toHaveLength(1);
      expect(second[0]?.slug).toBe("dipirona");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const entry = Array.from(cacheStore.entries()).find(([k]) =>
        k.startsWith("prescri-drugs-v1::")
      );
      expect(entry?.[1].revalidate).toBe(86400 * 7);
    });

    it("does not cache empty BR search results", async () => {
      process.env.PRESCRI_API_KEY = "test-prescri-key";

      const fetchMock = vi
        .fn()
        .mockImplementation(() => Promise.resolve(jsonResponse({ resultados: [] })));
      vi.stubGlobal("fetch", fetchMock);

      const first = await searchPrescriDrugs("zzzzinexistente");
      const second = await searchPrescriDrugs("zzzzinexistente");

      expect(first).toEqual([]);
      expect(second).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(cacheStore.size).toBe(0);
    });
  });

  describe("prescri (fetchPrescriBula)", () => {
    it("caches populated BR bulas for 7 days and preserves caller queryName", async () => {
      process.env.PRESCRI_API_KEY = "test-prescri-key";

      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          dados: {
            principio: { nome: "varfarina sódica" },
            bula_fonte: { medicamento_nome: "MAREVAN" },
            secoes: [
              {
                codigo: "INTERACOES",
                texto: "Evite uso concomitante com AINEs.",
              },
            ],
          },
        })
      );
      vi.stubGlobal("fetch", fetchMock);

      const first = await fetchPrescriBula({
        rxcui: "",
        slug: "varfarina-sodica",
        name: "Varfarina Sódica",
        normalizedName: "varfarina sódica",
      });
      const second = await fetchPrescriBula({
        rxcui: "",
        slug: "varfarina-sodica",
        name: "varfarina sódica",
        normalizedName: "varfarina sódica",
      });

      expect(first.found).toBe(true);
      expect(second.found).toBe(true);
      expect(second.queryName).toBe("varfarina sódica");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const entry = Array.from(cacheStore.entries()).find(([k]) =>
        k.startsWith("prescri-bula-v1::")
      );
      expect(entry?.[1].revalidate).toBe(86400 * 7);
    });

    it("does not cache empty-shell 200 bulas or transient upstream errors", async () => {
      process.env.PRESCRI_API_KEY = "test-prescri-key";

      const emptyMock = vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);
        if (url.includes("/busca?")) {
          return Promise.resolve(jsonResponse({ resultados: [] }));
        }
        return Promise.resolve(
          jsonResponse({
            dados: {
              principio: { nome: "varfarina" },
              tem_conteudo: false,
              bula_fonte: null,
              secoes: [],
            },
          })
        );
      });
      vi.stubGlobal("fetch", emptyMock);

      const first = await fetchPrescriBula({
        rxcui: "",
        slug: "varfarina",
        name: "Varfarina",
        normalizedName: "varfarina",
      });
      const callsAfterFirst = emptyMock.mock.calls.length;
      const second = await fetchPrescriBula({
        rxcui: "",
        slug: "varfarina",
        name: "Varfarina",
        normalizedName: "varfarina",
      });

      expect(first.found).toBe(false);
      expect(first.errorCode).toBe("NOT_FOUND");
      expect(second.found).toBe(false);
      expect(emptyMock.mock.calls.length).toBe(callsAfterFirst * 2);
      expect(cacheStore.size).toBe(0);
    });
  });
});
