import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/check/route";
import * as openfda from "@/lib/openfda";

let ipCounter = 1;

function createCheckRequest(rawBody: string, ip?: string): NextRequest {
  const clientIp = ip ?? `198.51.100.${ipCounter++}`;
  return new NextRequest("http://localhost:3000/api/check", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": clientIp,
    },
    body: rawBody,
  });
}

function createJsonRequest(payload: unknown, ip?: string): NextRequest {
  return createCheckRequest(JSON.stringify(payload), ip);
}

describe("POST /api/check input validation", () => {
  it("returns 400 for invalid JSON body", async () => {
    const response = await POST(createCheckRequest("{invalid-json"));
    const data = (await response.json()) as { error?: string };

    expect(response.status).toBe(400);
    expect(data.error).toMatch(/invalid request body/i);
  });

  it("returns 413 when request body exceeds the maximum size limit even without Content-Length", async () => {
    const oversizedPayload = JSON.stringify({
      drugs: [{ name: "Aspirin" }, { name: "Ibuprofen" }],
      padding: "x".repeat(17 * 1024),
    });

    const response = await POST(createCheckRequest(oversizedPayload));
    const data = (await response.json()) as { error?: string };

    expect(response.status).toBe(413);
    expect(data.error).toMatch(/too large/i);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 400 when JSON body is not a plain object", async () => {
    for (const payload of [null, [], "aspirin", 42]) {
      const response = await POST(createJsonRequest(payload));
      expect(response.status).toBe(400);
    }
  });

  it("returns 400 when region is not a string", async () => {
    const response = await POST(
      createJsonRequest({
        region: 123,
        drugs: [{ name: "Aspirin" }, { name: "Ibuprofen" }],
      })
    );
    expect(response.status).toBe(400);
  });

  it("returns 400 when region is an unsupported string such as 'eu'", async () => {
    const response = await POST(
      createJsonRequest({
        region: "eu",
        drugs: [{ name: "Aspirin" }, { name: "Ibuprofen" }],
      })
    );
    const data = (await response.json()) as { error?: string };

    expect(response.status).toBe(400);
    expect(data.error).toMatch(/expected 'us' or 'br'/i);
  });

  it("returns 400 when fewer than 2 drugs are provided", async () => {
    for (const drugs of [undefined, [], [{ name: "Aspirin" }]]) {
      const response = await POST(createJsonRequest({ drugs }));
      expect(response.status).toBe(400);
    }
  });

  it("returns 400 when more than 8 drugs are provided", async () => {
    const nineDrugs = Array.from({ length: 9 }, (_, i) => ({
      name: `Drug${i + 1}`,
    }));
    const response = await POST(createJsonRequest({ drugs: nineDrugs }));
    const data = (await response.json()) as { error?: string };

    expect(response.status).toBe(400);
    expect(data.error).toMatch(/up to 8/i);
  });

  it("returns 400 for malformed drug array items", async () => {
    const malformedPayloads = [
      { drugs: [null, 123] },
      { drugs: [["Aspirin"], { name: "Ibuprofen" }] },
      { drugs: [{ name: 123 }, { name: "Ibuprofen" }] },
      { drugs: [{ name: "   " }, { name: "Ibuprofen" }] },
      { drugs: [{ normalizedName: "aspirin" }, { name: "Ibuprofen" }] },
      { drugs: [{ name: "Aspirin", rxcui: 1191 }, { name: "Ibuprofen" }] },
      { drugs: [{ name: "Aspirin", slug: ["bad"] }, { name: "Ibuprofen" }] },
      { drugs: [{ name: "Aspirin", normalizedName: { x: 1 } }, { name: "Ibuprofen" }] },
    ];

    for (const payload of malformedPayloads) {
      const response = await POST(createJsonRequest(payload));
      const data = (await response.json()) as { error?: string };
      expect(response.status).toBe(400);
      expect(typeof data.error).toBe("string");
    }
  });

  it("returns 400 when any drug string field exceeds 100 characters", async () => {
    const overLength = "a".repeat(101);
    const overLengthPayloads = [
      { drugs: [{ name: overLength }, { name: "Ibuprofen" }] },
      { drugs: [{ name: "Aspirin", normalizedName: overLength }, { name: "Ibuprofen" }] },
      { drugs: [{ name: "Aspirin", rxcui: overLength }, { name: "Ibuprofen" }] },
      { drugs: [{ name: "Aspirin", slug: overLength }, { name: "Ibuprofen" }] },
    ];

    for (const payload of overLengthPayloads) {
      const response = await POST(createJsonRequest(payload));
      const data = (await response.json()) as { error?: string };
      expect(response.status).toBe(400);
      expect(data.error).toMatch(/100 characters/i);
    }
  });

  it("returns 400 when rxcui contains non-digit characters", async () => {
    const invalidRxcuis = ["abc", "../1191", "1191/properties", "1191&limit=1", "1191 22"];
    for (const rxcui of invalidRxcuis) {
      const response = await POST(
        createJsonRequest({
          drugs: [{ name: "Aspirin", rxcui }, { name: "Ibuprofen" }],
        })
      );
      const data = (await response.json()) as { error?: string };
      expect(response.status).toBe(400);
      expect(data.error).toMatch(/rxcui/i);
    }
  });

  it("returns 400 when slug contains unsafe characters", async () => {
    const invalidSlugs = ["../admin", "foo/bar", "dipirona?limit=1", "dipirona sodica", "a.b"];
    for (const slug of invalidSlugs) {
      const response = await POST(
        createJsonRequest({
          drugs: [{ name: "Dipirona", slug }, { name: "Varfarina" }],
        })
      );
      const data = (await response.json()) as { error?: string };
      expect(response.status).toBe(400);
      expect(data.error).toMatch(/slug/i);
    }
  });
});

describe("POST /api/check execution paths", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns 200 with a valid interaction report on happy path", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("warfarin")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "warfarin-set",
                  openfda: {
                    generic_name: ["WARFARIN"],
                    pharm_class_epc: ["Vitamin K Antagonist [EPC]"],
                  },
                  drug_interactions: [
                    "Concomitant use of ibuprofen or other NSAIDs increases bleeding risk.",
                  ],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }

      if (url.includes("ibuprofen")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "ibuprofen-set",
                  openfda: {
                    generic_name: ["IBUPROFEN"],
                    pharm_class_epc: ["Nonsteroidal Anti-inflammatory Drug [EPC]"],
                  },
                  drug_interactions: [
                    "Monitor patients taking warfarin closely for signs of bleeding.",
                  ],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }

      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      createJsonRequest({
        region: "us",
        drugs: [
          { name: "Warfarin", rxcui: "11289" },
          { name: "Ibuprofen", rxcui: "5640" },
        ],
      })
    );
    const data = (await response.json()) as {
      region: string;
      drugs: Array<{ name: string; foundInOpenFda: boolean }>;
      pairs: Array<{ status: string; matches: unknown[] }>;
      summary: { totalDrugs: number; drugsNotFound: number; pairsWithMentions: number };
    };

    expect(response.status).toBe(200);
    expect(data.region).toBe("us");
    expect(data.drugs).toHaveLength(2);
    expect(data.drugs.every((d) => d.foundInOpenFda)).toBe(true);
    expect(data.summary.totalDrugs).toBe(2);
    expect(data.summary.drugsNotFound).toBe(0);
    expect(data.pairs).toHaveLength(1);
    expect(data.pairs[0]?.status).toBe("mention_found");
    expect(data.pairs[0]?.matches.length).toBeGreaterThan(0);
    expect(data.summary.pairsWithMentions).toBe(1);
  });

  it("returns 503 MISSING_API_KEY when PRESCRI_API_KEY is missing in BR mode", async () => {
    vi.stubEnv("PRESCRI_API_KEY", "");

    const response = await POST(
      createJsonRequest({
        region: "br",
        drugs: [{ name: "Dipirona" }, { name: "Varfarina" }],
      })
    );
    const data = (await response.json()) as { code?: string; error?: string };

    expect(response.status).toBe(503);
    expect(data.code).toBe("MISSING_API_KEY");
    expect(data.error).toMatch(/PRESCRI_API_KEY/);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 429 RATE_LIMITED when exceeding 20 requests per minute from the same IP", async () => {
    const ip = "203.0.113.88";

    for (let i = 0; i < 20; i++) {
      const res = await POST(createJsonRequest({ drugs: [] }, ip));
      expect(res.status).toBe(400);
    }

    const limitedRes = await POST(createJsonRequest({ drugs: [] }, ip));
    const data = (await limitedRes.json()) as { code?: string; error?: string };

    expect(limitedRes.status).toBe(429);
    expect(data.code).toBe("RATE_LIMITED");
    expect(limitedRes.headers.get("Cache-Control")).toBe("no-store");
    expect(limitedRes.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(Number(limitedRes.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
  });

  it("returns 502 on unexpected upstream failure", async () => {
    vi.spyOn(openfda, "fetchOpenFdaLabel").mockRejectedValueOnce(
      new Error("Unexpected upstream failure")
    );

    const response = await POST(
      createJsonRequest({
        region: "us",
        drugs: [{ name: "Warfarin" }, { name: "Ibuprofen" }],
      })
    );
    const data = (await response.json()) as { error?: string };

    expect(response.status).toBe(502);
    expect(data.error).toMatch(/unable to complete/i);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 502 UPSTREAM_ERROR when all drug label lookups fail with UPSTREAM_ERROR", async () => {
    vi.spyOn(openfda, "fetchOpenFdaLabel").mockImplementation(async (drug) => ({
      queryName: drug.name,
      rxcui: drug.rxcui,
      found: false,
      errorCode: "UPSTREAM_ERROR",
      errorMessage: "openFDA returned 503",
      genericNames: [],
      brandNames: [],
      pharmClasses: [],
      setId: null,
      dailyMedUrl: null,
      hasBoxedWarning: false,
      boxedWarningText: null,
      sections: {
        drug_interactions: [],
        warnings: [],
        contraindications: [],
        boxed_warning: [],
      },
    }));

    const response = await POST(
      createJsonRequest({
        region: "us",
        drugs: [{ name: "Warfarin" }, { name: "Ibuprofen" }],
      })
    );
    const data = (await response.json()) as { code?: string; error?: string };

    expect(response.status).toBe(502);
    expect(data.code).toBe("UPSTREAM_ERROR");
    expect(typeof data.error).toBe("string");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 429 RATE_LIMITED with top-level error when upstream rate-limits all drugs", async () => {
    vi.spyOn(openfda, "fetchOpenFdaLabel").mockImplementation(async (drug) => ({
      queryName: drug.name,
      rxcui: drug.rxcui,
      found: false,
      errorCode: "RATE_LIMITED",
      errorMessage:
        "Temporary openFDA API rate limit reached. Try again shortly or configure OPENFDA_API_KEY.",
      genericNames: [],
      brandNames: [],
      pharmClasses: [],
      setId: null,
      dailyMedUrl: null,
      hasBoxedWarning: false,
      boxedWarningText: null,
      sections: {
        drug_interactions: [],
        warnings: [],
        contraindications: [],
        boxed_warning: [],
      },
    }));

    const response = await POST(
      createJsonRequest({
        region: "us",
        drugs: [{ name: "Warfarin" }, { name: "Ibuprofen" }],
      })
    );
    const data = (await response.json()) as {
      code?: string;
      error?: string;
      summary?: { rateLimited?: boolean; drugsNotFound?: number };
    };

    expect(response.status).toBe(429);
    expect(data.code).toBe("RATE_LIMITED");
    expect(typeof data.error).toBe("string");
    expect(data.error?.trim().length).toBeGreaterThan(0);
    expect(data.summary?.rateLimited).toBe(true);
    expect(data.summary?.drugsNotFound).toBe(2);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 200 with a valid BR interaction report on ANVISA/Prescri happy path", async () => {
    vi.stubEnv("PRESCRI_API_KEY", "test-prescri-key");

    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/bulas/escitalopram")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              dados: {
                principio: { nome: "Escitalopram" },
                secoes: [
                  {
                    codigo: "advertencias",
                    conteudo:
                      "Escitalopram pode causar prolongamento do intervalo QT dose-dependente.",
                  },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      if (url.endsWith("/bulas/azitromicina")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              dados: {
                principio: { nome: "Azitromicina" },
                secoes: [
                  {
                    codigo: "advertencias",
                    conteudo:
                      "Prolongamento do intervalo QT e torsades de pointes foram relatados com macrolídeos.",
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

    const response = await POST(
      createJsonRequest({
        region: "br",
        drugs: [
          { name: "Escitalopram", slug: "escitalopram" },
          { name: "Azitromicina", slug: "azitromicina" },
        ],
      })
    );
    const data = (await response.json()) as {
      region: string;
      drugs: Array<{ name: string; foundInOpenFda: boolean }>;
      pairs: Array<{ status: string; matchType: string; matches: unknown[] }>;
      summary: { pairsWithMentions: number; sharedRiskPairs: number };
    };

    expect(response.status).toBe(200);
    expect(data.region).toBe("br");
    expect(data.drugs.every((d) => d.foundInOpenFda)).toBe(true);
    expect(data.pairs[0]?.status).toBe("mention_found");
    expect(data.pairs[0]?.matchType).toBe("shared_risk");
    expect(data.summary.pairsWithMentions).toBe(1);
    expect(data.summary.sharedRiskPairs).toBe(1);
  });

  it("returns 400 when duplicate drug entries collapse to fewer than 2 distinct medications", async () => {
    const response = await POST(
      createJsonRequest({
        region: "us",
        drugs: [{ name: "Warfarin" }, { name: "warfarin" }],
      })
    );
    const data = (await response.json()) as { error?: string };

    expect(response.status).toBe(400);
    expect(data.error).toMatch(/at least 2 distinct medications/i);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
