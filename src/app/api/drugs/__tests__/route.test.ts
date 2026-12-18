import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/drugs/route";

let ipCounter = 1;

function createDrugsRequest(queryString: string, ip?: string): NextRequest {
  const clientIp = ip ?? `198.51.101.${ipCounter++}`;
  const url = queryString
    ? `http://localhost:3000/api/drugs?${queryString}`
    : "http://localhost:3000/api/drugs";

  return new NextRequest(url, {
    method: "GET",
    headers: {
      "x-forwarded-for": clientIp,
    },
  });
}

describe("GET /api/drugs", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns empty suggestions with s-maxage Cache-Control for missing or too-short queries", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const cases = [
      "",
      "q=a&region=us",
      "q=ab&region=br",
    ];

    for (const qs of cases) {
      const response = await GET(createDrugsRequest(qs));
      const data = (await response.json()) as { suggestions: unknown[] };

      expect(response.status).toBe(200);
      expect(data.suggestions).toEqual([]);
      expect(response.headers.get("Cache-Control")).toContain("s-maxage=86400");
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns 400 with no-store Cache-Control when q exceeds 80 characters", async () => {
    const overLength = "a".repeat(81);
    const response = await GET(createDrugsRequest(`q=${overLength}&region=us`));
    const data = (await response.json()) as { error?: string };

    expect(response.status).toBe(400);
    expect(data.error).toMatch(/too long/i);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns RxNorm suggestions with s-maxage Cache-Control on successful US lookup", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("/drugs.json")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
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
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }

      if (url.includes("/approximateTerm.json")) {
        return Promise.resolve(
          new Response(JSON.stringify({ approximateGroup: { candidate: [] } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          })
        );
      }

      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(createDrugsRequest("q=warfarin&region=us"));
    const data = (await response.json()) as {
      region: string;
      suggestions: Array<{ name: string; rxcui: string }>;
    };

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=86400");
    expect(data.region).toBe("us");
    expect(data.suggestions).toHaveLength(1);
    expect(data.suggestions[0]?.name).toBe("Warfarin");
  });

  it("returns 429 RATE_LIMITED when exceeding 60 requests per minute from the same IP", async () => {
    const ip = "203.0.113.77";

    for (let i = 0; i < 60; i++) {
      const res = await GET(createDrugsRequest("q=a&region=us", ip));
      expect(res.status).toBe(200);
    }

    const limitedRes = await GET(createDrugsRequest("q=a&region=us", ip));
    const data = (await limitedRes.json()) as { code?: string; suggestions: unknown[] };

    expect(limitedRes.status).toBe(429);
    expect(data.code).toBe("RATE_LIMITED");
    expect(data.suggestions).toEqual([]);
    expect(limitedRes.headers.get("Cache-Control")).toBe("no-store");
    expect(limitedRes.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(Number(limitedRes.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
  });

  it("handles BR region: 200 suggestions, 503 MISSING_API_KEY, and 429 RATE_LIMITED", async () => {
    vi.stubEnv("PRESCRI_API_KEY", "");
    const missingRes = await GET(createDrugsRequest("q=dipirona&region=br"));
    const missingData = (await missingRes.json()) as { code?: string };
    expect(missingRes.status).toBe(503);
    expect(missingData.code).toBe("MISSING_API_KEY");
    expect(missingRes.headers.get("Cache-Control")).toBe("no-store");

    vi.stubEnv("PRESCRI_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            resultados: [
              { tipo: "principio_ativo", titulo: "Dipirona", slug: "dipirona" },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    const okRes = await GET(createDrugsRequest("q=dipirona&region=br"));
    const okData = (await okRes.json()) as {
      region: string;
      suggestions: Array<{ name: string; slug?: string }>;
    };
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Cache-Control")).toContain("s-maxage=86400");
    expect(okData.region).toBe("br");
    expect(okData.suggestions[0]).toMatchObject({
      name: "Dipirona",
      slug: "dipirona",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 }))
    );
    const rateRes = await GET(createDrugsRequest("q=dipirona&region=br"));
    const rateData = (await rateRes.json()) as { code?: string };
    expect(rateRes.status).toBe(429);
    expect(rateData.code).toBe("RATE_LIMITED");
  });

  it("does not cache empty upstream results or partial RxNorm failures for 24 hours", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);
        if (url.includes("/drugs.json")) {
          return Promise.resolve(
            new Response(JSON.stringify({ drugGroup: {} }), {
              status: 200,
              headers: { "content-type": "application/json" },
            })
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ approximateGroup: {} }), {
            status: 200,
            headers: { "content-type": "application/json" },
          })
        );
      })
    );

    const emptyRes = await GET(createDrugsRequest("q=nonexistentdrug&region=us"));
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.headers.get("Cache-Control")).not.toContain("s-maxage=86400");
    expect(emptyRes.headers.get("Cache-Control")).toContain("max-age=60");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);
        if (url.includes("/drugs.json")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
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
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        return Promise.resolve(new Response(null, { status: 503 }));
      })
    );

    const partialRes = await GET(createDrugsRequest("q=warfarin&region=us"));
    expect(partialRes.status).toBe(200);
    expect(partialRes.headers.get("Cache-Control")).toBe("no-store");
  });
});
