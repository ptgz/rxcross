import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInteractionReport } from "@/lib/interactions";
import {
  fetchPrescriBula,
  PrescriApiError,
  searchPrescriDrugs,
  stripPrescriPresentationSuffix,
} from "@/lib/prescri";
import type { SelectedDrug } from "@/lib/types";

const sampleDrug: SelectedDrug = {
  rxcui: "",
  slug: "varfarina",
  name: "Varfarina",
  normalizedName: "varfarina",
};

describe("prescri client (fetchPrescriBula)", () => {
  const originalApiKey = process.env.PRESCRI_API_KEY;

  beforeEach(() => {
    process.env.PRESCRI_API_KEY = "test-prescri-key";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (originalApiKey === undefined) {
      delete process.env.PRESCRI_API_KEY;
    } else {
      process.env.PRESCRI_API_KEY = originalApiKey;
    }
  });

  it("returns MISSING_API_KEY when PRESCRI_API_KEY is unset", async () => {
    delete process.env.PRESCRI_API_KEY;

    const record = await fetchPrescriBula(sampleDrug);
    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("MISSING_API_KEY");
  });

  it("strips HTML tags and decodes entities when parsing array-shaped secoes", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          dados: {
            principio: { nome: "Varfarina Sódica" },
            bula_fonte: {
              medicamento_nome: "Marevan",
              data_publicacao: "2025-01-10",
            },
            secoes: [
              {
                codigo: "interacoes_medicamentosas",
                conteudo:
                  "<p>Evite uso com <strong>aspirina</strong> &amp; AINEs.<br/>Risco de sangramento &quot;grave&quot; &nbsp;aumentado&#39;s.</p>",
              },
              {
                titulo: "Contraindicações",
                texto: "<ul><li>Hipersensibilidade &lt;grave&gt;</li></ul>",
              },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(record.found).toBe(true);
    expect(record.genericNames).toEqual(["Varfarina Sódica"]);
    expect(record.brandNames).toEqual(["Marevan"]);
    expect(record.effectiveTime).toBe("2025-01-10");
    expect(record.sections.drug_interactions).toEqual([
      "Evite uso com aspirina & AINEs. Risco de sangramento \"grave\" aumentado's.",
    ]);
    expect(record.sections.contraindications).toEqual([
      "Hipersensibilidade <grave>",
    ]);
  });

  it("extracts sections from object-map and top-level bula shapes", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          bula: {
            sections: {
              advertencias_e_precaucoes: "Monitorar RNI regularmente.",
              reacoes_adversas: ["Hemorragia", "Equimose"],
            },
            tarja_preta: "Uso sob prescrição médica.",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(record.found).toBe(true);
    expect(record.genericNames).toEqual(["Varfarina"]);
    expect(record.sections.warnings).toEqual(["Monitorar RNI regularmente."]);
    expect(record.sections.adverse_reactions).toBeUndefined();
    expect(record.hasBoxedWarning).toBe(true);
    expect(record.boxedWarningText).toBe("Uso sob prescrição médica.");
  });

  it("handles 404 with /busca fallback and returns NOT_FOUND when unresolved", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ resultados: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("NOT_FOUND");
  });

  it("handles empty/malformed bula payload gracefully", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(null), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("NOT_FOUND");
  });

  it("maps timeout/abort errors cleanly to UPSTREAM_ERROR", async () => {
    const timeoutError = new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError"
    );
    const fetchMock = vi.fn().mockRejectedValue(timeoutError);
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("UPSTREAM_ERROR");
  });

  it("maps HTTP 429 responses cleanly to RATE_LIMITED", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("RATE_LIMITED");
  });

  it("returns found: false (NOT_FOUND) when a Prescri bula has all 5 clinical sections empty", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            dados: {
              principio: { nome: "Varfarina" },
              secoes: [{ codigo: "posologia", conteudo: "Tomar 1 comprimido ao dia." }],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const varfarinaRecord = await fetchPrescriBula(sampleDrug);

    expect(varfarinaRecord.found).toBe(false);
    expect(varfarinaRecord.errorCode).toBe("NOT_FOUND");

    const losartanaDrug: SelectedDrug = {
      rxcui: "",
      slug: "losartana",
      name: "Losartana",
      normalizedName: "losartana",
    };
    const report = buildInteractionReport(
      [sampleDrug, losartanaDrug],
      [
        varfarinaRecord,
        {
          ...varfarinaRecord,
          queryName: "Losartana",
          slug: "losartana",
          found: true,
          errorCode: undefined,
          sections: {
            drug_interactions: ["Monitorar pressão arterial."],
            warnings: [],
            contraindications: [],
            boxed_warning: [],
            adverse_reactions: [],
          },
        },
      ],
      "br"
    );
    expect(report.pairs[0].status).toBe("incomplete_data");
    expect(report.pairs[0].missingLabels).toEqual(["Varfarina"]);
  });

  it("returns found: false (NOT_FOUND) when only adverse_reactions is populated", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            dados: {
              principio: { nome: "Varfarina" },
              secoes: [{ codigo: "reacoes_adversas", conteudo: "Náusea e cefaleia." }],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("NOT_FOUND");
  });

  it("ignores top-level tarja metadata and storage headings, classifies numeric codigo via titulo, and decodes Portuguese HTML entities", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          dados: {
            principio: { nome: "Varfarina" },
            tarja: "Sem tarja",
            secoes: [
              {
                codigo: "5",
                titulo: "Cuidados de armazenamento",
                conteudo: "Conservar em temperatura ambiente.",
              },
              {
                codigo: "4",
                titulo: "O que devo saber antes de usar este medicamento",
                conteudo:
                  "<p>Aten&ccedil;&atilde;o: risco de rea&ccedil;&atilde;o com &#225;lcool e a&ccedil;&#xFA;car &oacute;bvio.</p>",
              },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(record.found).toBe(true);
    expect(record.hasBoxedWarning).toBe(false);
    expect(record.boxedWarningText).toBeNull();
    expect(record.sections.warnings).toEqual([
      "Atenção: risco de reação com álcool e açúcar óbvio.",
    ]);
  });
});

describe("prescri client (searchPrescriDrugs)", () => {
  const originalApiKey = process.env.PRESCRI_API_KEY;

  beforeEach(() => {
    process.env.PRESCRI_API_KEY = "test-prescri-key";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (originalApiKey === undefined) {
      delete process.env.PRESCRI_API_KEY;
    } else {
      process.env.PRESCRI_API_KEY = originalApiKey;
    }
  });

  it("returns [] for queries shorter than 3 characters without calling fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect(await searchPrescriDrugs("di")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws PrescriApiError MISSING_API_KEY when PRESCRI_API_KEY is unset", async () => {
    delete process.env.PRESCRI_API_KEY;

    await expect(searchPrescriDrugs("dipirona")).rejects.toMatchObject({
      name: "PrescriApiError",
      code: "MISSING_API_KEY",
      statusCode: 503,
    });
  });

  it("maps HTTP 429 and 401/403 to PrescriApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 }))
    );
    await expect(searchPrescriDrugs("dipirona")).rejects.toMatchObject({
      code: "RATE_LIMITED",
      statusCode: 429,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 }))
    );
    await expect(searchPrescriDrugs("dipirona")).rejects.toBeInstanceOf(
      PrescriApiError
    );
  });

  it("parses, deduplicates, and ranks BR drug suggestions with commercial brand hints", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          resultados: [
            {
              tipo: "medicamento",
              titulo: "Novalgina 500mg",
              principio_ativo: "Dipirona Monoidratada",
              slug: "novalgina",
            },
            {
              tipo: "principio_ativo",
              titulo: "Dipirona",
              slug: "dipirona",
            },
            {
              tipo: "principio_ativo",
              titulo: "Dipirona",
              slug: "dipirona-dup",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const suggestions = await searchPrescriDrugs("dipirona");

    expect(suggestions).toHaveLength(2);
    expect(suggestions[0]).toMatchObject({
      name: "Dipirona",
      normalizedName: "dipirona",
      slug: "dipirona",
      termType: "IN",
    });
    expect(suggestions[1]).toMatchObject({
      name: "Dipirona Monoidratada",
      slug: "novalgina",
      subtitle: "Novalgina",
    });
  });

  it("preserves full multi-ingredient combinations (Dorflex, Bactrim, Clavulin) without colliding with single ingredients", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          resultados: [
            {
              tipo: "medicamento",
              titulo: "Novalgina 500mg",
              principio_ativo: "Dipirona Monoidratada",
              slug: "novalgina",
            },
            {
              tipo: "medicamento",
              titulo: "Dorflex",
              principio_ativo:
                "Dipirona Monoidratada 300mg + Citrato de Orfenadrina 35mg + Cafeína 50mg",
              slug: "dorflex",
            },
            {
              tipo: "medicamento",
              titulo: "Bactrim",
              principio_ativo: "Sulfametoxazol + Trimetoprima",
              slug: "bactrim",
            },
            {
              tipo: "medicamento",
              titulo: "Sulfametoxazol 400mg",
              principio_ativo: "Sulfametoxazol",
              slug: "sulfametoxazol",
            },
            {
              tipo: "medicamento",
              titulo: "Clavulin",
              principio_ativo: "Amoxicilina + Clavulanato de Potássio",
              slug: "clavulin",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const suggestions = await searchPrescriDrugs("dipirona");
    const slugs = suggestions.map((s) => s.slug);

    expect(slugs).toContain("novalgina");
    expect(slugs).toContain("dorflex");
    expect(slugs).toContain("bactrim");
    expect(slugs).toContain("sulfametoxazol");
    expect(slugs).toContain("clavulin");

    const dorflex = suggestions.find((s) => s.slug === "dorflex");
    expect(dorflex?.normalizedName).toBe(
      "dipirona monoidratada + citrato de orfenadrina + cafeína"
    );
    expect(dorflex?.subtitle).toBe("Dorflex");

    const bactrim = suggestions.find((s) => s.slug === "bactrim");
    expect(bactrim?.normalizedName).toBe("sulfametoxazol + trimetoprima");
    expect(bactrim?.subtitle).toBe("Bactrim");
  });

  it("rejects unrelated /busca fallback candidates on bula 404 instead of fetching candidates[0]", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            resultados: [
              {
                tipo: "principio_ativo",
                titulo: "Ibuprofeno",
                slug: "ibuprofeno",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("NOT_FOUND");
  });

  it("stops sequential fallback calls once the shared 10s timeout budget is exhausted", async () => {
    let now = 2_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");

    const fetchMock = vi.fn().mockImplementation(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/bulas/")) {
        // Initial /bulas lookup takes 6s (leaving 4s budget)
        now += 6_000;
        return new Response(null, { status: 404 });
      }
      // /busca takes 5s, exhausting the shared 10s budget before retry /bulas
      now += 5_000;
      return new Response(
        JSON.stringify({
          resultados: [
            {
              tipo: "principio_ativo",
              titulo: "Varfarina",
              slug: "varfarina-sodica",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(timeoutSpy).toHaveBeenNthCalledWith(1, 8_000);
    expect(timeoutSpy).toHaveBeenNthCalledWith(2, 4_000);
    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("UPSTREAM_ERROR");
  });

  it("matches bare /busca fallback candidates for Portuguese salt-prefixed drugs (Cloridrato, Oxalato, Bissulfato, Carbonato)", async () => {
    const cases: Array<{
      drug: SelectedDrug;
      bareTitle: string;
      bareSlug: string;
    }> = [
      {
        drug: {
          rxcui: "",
          slug: "cloridrato-de-fluoxetina",
          name: "Cloridrato de Fluoxetina",
          normalizedName: "cloridrato de fluoxetina",
        },
        bareTitle: "Fluoxetina",
        bareSlug: "fluoxetina",
      },
      {
        drug: {
          rxcui: "",
          slug: "oxalato-de-escitalopram",
          name: "Oxalato de Escitalopram",
          normalizedName: "oxalato de escitalopram",
        },
        bareTitle: "Escitalopram",
        bareSlug: "escitalopram",
      },
      {
        drug: {
          rxcui: "",
          slug: "bissulfato-de-clopidogrel",
          name: "Bissulfato de Clopidogrel",
          normalizedName: "bissulfato de clopidogrel",
        },
        bareTitle: "Clopidogrel",
        bareSlug: "clopidogrel",
      },
      {
        drug: {
          rxcui: "",
          slug: "carbonato-de-litio",
          name: "Carbonato de Lítio",
          normalizedName: "carbonato de lítio",
        },
        bareTitle: "Lítio",
        bareSlug: "litio",
      },
    ];

    for (const item of cases) {
      const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);
        if (url.endsWith(`/bulas/${item.drug.slug}`)) {
          return Promise.resolve(new Response(null, { status: 404 }));
        }
        if (url.includes("/busca?")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                resultados: [
                  {
                    tipo: "principio_ativo",
                    titulo: item.bareTitle,
                    slug: item.bareSlug,
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        if (url.endsWith(`/bulas/${item.bareSlug}`)) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                dados: {
                  principio: { nome: item.bareTitle },
                  secoes: [
                    {
                      codigo: "interacoes_medicamentosas",
                      conteudo: "Monitorar uso concomitante.",
                    },
                  ],
                },
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      });
      vi.stubGlobal("fetch", fetchMock);

      const record = await fetchPrescriBula(item.drug);
      expect(record.found).toBe(true);
      expect(record.slug).toBe(item.bareSlug);
    }
  });

  it("falls back to /busca + salt-stripped base ingredient when an initial 200 bula has no structured clinical sections (Clopidogrel Hidrogenossulfato -> clopidogrel)", async () => {
    const clopidogrelHidro: SelectedDrug = {
      rxcui: "",
      slug: "clopidogrel-hidrogenossulfato",
      name: "Clopidogrel Hidrogenossulfato",
      normalizedName: "clopidogrel hidrogenossulfato",
    };

    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/bulas/clopidogrel-hidrogenossulfato")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              dados: {
                principio: { nome: "Clopidogrel Hidrogenossulfato" },
                secoes: [
                  { codigo: "posologia", conteudo: "Tomar 75 mg ao dia." },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      if (url.includes("/busca?q=clopidogrel%20hidrogenossulfato")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              resultados: [
                {
                  tipo: "principio_ativo",
                  titulo: "Clopidogrel Hidrogenossulfato",
                  slug: "clopidogrel-hidrogenossulfato",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      if (url.includes("/busca?q=clopidogrel&")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              resultados: [
                {
                  tipo: "principio_ativo",
                  titulo: "Clopidogrel",
                  slug: "clopidogrel",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      if (url.endsWith("/bulas/clopidogrel")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              dados: {
                principio: { nome: "Clopidogrel" },
                secoes: [
                  {
                    codigo: "interacoes_medicamentosas",
                    conteudo: "Evitar uso concomitante com omeprazol.",
                  },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(clopidogrelHidro);

    expect(record.found).toBe(true);
    expect(record.slug).toBe("clopidogrel");
    expect(record.sections.drug_interactions).toEqual([
      "Evitar uso concomitante com omeprazol.",
    ]);
  });

  it("preserves clinical inequalities (< 30 ... > 65) while stripping real HTML tags", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          dados: {
            principio: { nome: "Varfarina" },
            secoes: [
              {
                codigo: "advertencias",
                conteudo:
                  "<p>Contraindicado se <strong>ClCr < 30 mL/min</strong> e idade > 65 anos.</p>",
              },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(record.found).toBe(true);
    expect(record.sections.warnings).toEqual([
      "Contraindicado se ClCr < 30 mL/min e idade > 65 anos.",
    ]);
  });

  it("uses cache: no-store on raw /busca fetches so empty search results are not cached for 7 days", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ resultados: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const suggestions = await searchPrescriDrugs("zzzzinexistente");
    expect(suggestions).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect((init as RequestInit | undefined)?.cache).toBe("no-store");
  });
});

describe("stripPrescriPresentationSuffix", () => {
  it("strips dosage/form and trailing numeric suffixes while leaving canonical slugs untouched", () => {
    expect(
      stripPrescriPresentationSuffix(
        "oxalato-de-escitalopram-15mg-comprimido-revestido-8"
      )
    ).toBe("oxalato-de-escitalopram");
    expect(
      stripPrescriPresentationSuffix("oxalato-de-escitalopram-10-mg-comprimido")
    ).toBe("oxalato-de-escitalopram");
    expect(stripPrescriPresentationSuffix("omega-3-1000mg-capsula-60")).toBe(
      "omega-3"
    );
    expect(stripPrescriPresentationSuffix("oxalato-de-escitalopram-8")).toBe(
      "oxalato-de-escitalopram"
    );
    expect(stripPrescriPresentationSuffix("oxalato-de-escitalopram")).toBeNull();
    expect(stripPrescriPresentationSuffix("vitamina-b12")).toBeNull();
    expect(stripPrescriPresentationSuffix("-15mg")).toBeNull();
    expect(stripPrescriPresentationSuffix("")).toBeNull();
  });
});

describe("fetchPrescriBula presentation-slug fallback", () => {
  const originalApiKey = process.env.PRESCRI_API_KEY;

  beforeEach(() => {
    process.env.PRESCRI_API_KEY = "test-prescri-key";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (originalApiKey === undefined) {
      delete process.env.PRESCRI_API_KEY;
    } else {
      process.env.PRESCRI_API_KEY = originalApiKey;
    }
  });

  it("retries with the stripped base slug on 404 and preserves canonical slug, generic name, and ISRS class", async () => {
    const reconter: SelectedDrug = {
      rxcui: "",
      slug: "oxalato-de-escitalopram-15mg-comprimido-revestido-8",
      name: "Reconter",
      normalizedName: "reconter",
    };

    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (
        url.endsWith("/bulas/oxalato-de-escitalopram-15mg-comprimido-revestido-8")
      ) {
        return Promise.resolve(new Response(null, { status: 404 }));
      }
      if (url.endsWith("/bulas/oxalato-de-escitalopram")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              dados: {
                principio: { nome: "Oxalato de Escitalopram" },
                secoes: [
                  {
                    codigo: "interacoes_medicamentosas",
                    conteudo: "Evitar uso concomitante com IMAO.",
                  },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(reconter);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      "/bulas/oxalato-de-escitalopram-15mg-comprimido-revestido-8"
    );
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(
      "/bulas/oxalato-de-escitalopram"
    );
    expect(record.found).toBe(true);
    expect(record.slug).toBe("oxalato-de-escitalopram");
    expect(record.setId).toBe("oxalato-de-escitalopram");
    expect(record.genericNames).toEqual(["Oxalato de Escitalopram"]);
    expect(record.pharmClasses.some((c) => c.includes("ISRS"))).toBe(true);
  });

  it("returns UPSTREAM_ERROR instead of NOT_FOUND when the stripped-slug retry fails transiently", async () => {
    const reconter: SelectedDrug = {
      rxcui: "",
      slug: "oxalato-de-escitalopram-15mg-comprimido-revestido-8",
      name: "Reconter",
      normalizedName: "reconter",
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(reconter);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("UPSTREAM_ERROR");
  });

  it("skips multiple empty-shell 200 bula candidates from /busca until a populated salt variant is found", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/bulas/varfarina")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              dados: {
                principio: { nome: "varfarina" },
                tem_conteudo: false,
                bula_fonte: null,
                secoes: [],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      if (url.includes("/busca?q=varfarina")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              resultados: [
                { tipo: "principio_ativo", titulo: "varfarina", slug: "varfarina" },
                {
                  tipo: "principio_ativo",
                  titulo: "varfarina sódica cristalina",
                  slug: "varfarina-sodica-cristalina",
                },
                {
                  tipo: "principio_ativo",
                  titulo: "varfarina sódica",
                  slug: "varfarina-sodica",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      if (url.endsWith("/bulas/varfarina-sodica-cristalina")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              dados: {
                principio: { nome: "varfarina sódica cristalina" },
                tem_conteudo: false,
                bula_fonte: null,
                secoes: [],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      if (url.endsWith("/bulas/varfarina-sodica")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              dados: {
                principio: { nome: "varfarina sódica" },
                tem_conteudo: true,
                bula_fonte: { medicamento_nome: "MAREVAN" },
                secoes: [
                  {
                    codigo: "INTERACOES",
                    texto: "A atividade da varfarina pode ser potencializada por antibióticos.",
                  },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchPrescriBula(sampleDrug);

    expect(record.found).toBe(true);
    expect(record.slug).toBe("varfarina-sodica");
    expect(record.genericNames).toEqual(["varfarina sódica"]);
    expect(record.brandNames).toEqual(["MAREVAN"]);
    expect(record.sections.drug_interactions).toEqual([
      "A atividade da varfarina pode ser potencializada por antibióticos.",
    ]);
    // Verify raw /bulas fetches use cache: no-store so empty 200 shells are never pinned
    const bulaCall = fetchMock.mock.calls.find(([u]) =>
      String(u).includes("/bulas/varfarina")
    );
    expect((bulaCall?.[1] as RequestInit | undefined)?.cache).toBe("no-store");
  });
});
