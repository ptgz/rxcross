import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInteractionReport } from "@/lib/interactions";
import { fetchPrescriBula } from "@/lib/prescri";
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
    expect(record.sections.adverse_reactions).toEqual(["Hemorragia", "Equimose"]);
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
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(null), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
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
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          dados: {
            principio: { nome: "Varfarina" },
            secoes: [{ codigo: "posologia", conteudo: "Tomar 1 comprimido ao dia." }],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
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
});
