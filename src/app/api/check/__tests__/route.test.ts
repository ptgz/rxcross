import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/check/route";

let ipCounter = 1;

function createCheckRequest(rawBody: string): NextRequest {
  const ip = `198.51.100.${ipCounter++}`;
  return new NextRequest("http://localhost:3000/api/check", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
    },
    body: rawBody,
  });
}

function createJsonRequest(payload: unknown): NextRequest {
  return createCheckRequest(JSON.stringify(payload));
}

describe("POST /api/check input validation", () => {
  it("returns 400 for invalid JSON body", async () => {
    const response = await POST(createCheckRequest("{invalid-json"));
    const data = (await response.json()) as { error?: string };

    expect(response.status).toBe(400);
    expect(data.error).toMatch(/invalid request body/i);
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
