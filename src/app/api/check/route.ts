import { NextRequest, NextResponse } from "next/server";
import { buildInteractionReport } from "@/lib/interactions";
import { fetchOpenFdaLabel } from "@/lib/openfda";
import { fetchPrescriBula, getPrescriApiKey } from "@/lib/prescri";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";
import { parseExplicitRegion } from "@/lib/region";
import { normalizeDrugName, toTitleCase } from "@/lib/rxnorm";
import type { Region, SelectedDrug } from "@/lib/types";

interface ValidatedDrugInput {
  rxcui?: string;
  slug?: string;
  name: string;
  normalizedName: string;
}

const MAX_DRUGS_PER_CHECK = 8;
const MAX_DRUG_FIELD_LENGTH = 100;
const MAX_REQUEST_BODY_BYTES = 16 * 1024;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const checkRateLimiter = createRateLimiter({
  limit: 20,
  windowMs: 60_000,
});

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateDrugItem(
  item: unknown
): { ok: true; value: ValidatedDrugInput } | { ok: false; error: string } {
  if (!isPlainObject(item)) {
    return { ok: false, error: "Each medication entry must be a valid object." };
  }

  if (typeof item.name !== "string" || item.name.trim().length === 0) {
    return {
      ok: false,
      error: "Each medication entry must include a non-empty string name.",
    };
  }

  const trimmedName = item.name.trim();
  if (trimmedName.length > MAX_DRUG_FIELD_LENGTH) {
    return {
      ok: false,
      error: `Medication name must be at most ${MAX_DRUG_FIELD_LENGTH} characters.`,
    };
  }

  const optionalFields = ["normalizedName", "rxcui", "slug"] as const;
  for (const field of optionalFields) {
    const val = item[field];
    if (val === undefined) continue;
    if (typeof val !== "string") {
      return {
        ok: false,
        error: `Medication ${field} must be a string when provided.`,
      };
    }
    if (val.trim().length > MAX_DRUG_FIELD_LENGTH) {
      return {
        ok: false,
        error: `Medication ${field} must be at most ${MAX_DRUG_FIELD_LENGTH} characters.`,
      };
    }
  }

  const trimmedRxcui =
    typeof item.rxcui === "string" ? item.rxcui.trim() : undefined;
  if (trimmedRxcui && !/^\d+$/.test(trimmedRxcui)) {
    return {
      ok: false,
      error: "Medication rxcui must contain only digits when provided.",
    };
  }

  const trimmedSlug =
    typeof item.slug === "string" ? item.slug.trim() : undefined;
  if (trimmedSlug && !/^[a-zA-Z0-9_-]+$/.test(trimmedSlug)) {
    return {
      ok: false,
      error: "Medication slug contains invalid characters.",
    };
  }

  const trimmedNormalizedName =
    typeof item.normalizedName === "string" ? item.normalizedName.trim() : "";
  const normalizedName = normalizeDrugName(
    trimmedNormalizedName || trimmedName
  ).toLowerCase();

  return {
    ok: true,
    value: {
      name: trimmedName,
      normalizedName,
      rxcui: trimmedRxcui || undefined,
      slug: trimmedSlug || undefined,
    },
  };
}

type BodyReadResult =
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 413; error: string };

async function readJsonBodyWithLimit(
  request: NextRequest,
  maxBytes: number
): Promise<BodyReadResult> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "Request body is too large.",
      };
    }
  }

  let rawText: string;
  try {
    if (request.body) {
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return {
            ok: false,
            status: 413,
            error: "Request body is too large.",
          };
        }
        chunks.push(value);
      }

      const combined = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }
      rawText = new TextDecoder().decode(combined);
    } else {
      rawText = await request.text();
      if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
        return {
          ok: false,
          status: 413,
          error: "Request body is too large.",
        };
      }
    }
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Invalid request body. Send a JSON payload with a list of drugs.",
    };
  }

  try {
    return { ok: true, value: JSON.parse(rawText) as unknown };
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Invalid request body. Send a JSON payload with a list of drugs.",
    };
  }
}

export async function POST(request: NextRequest) {
  const rateLimit = checkRateLimiter.check(getClientIp(request));
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: "Too many interaction checks. Please wait a moment and try again.",
        code: "RATE_LIMITED",
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(rateLimit.retryAfterSeconds),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }

  const parsedBody = await readJsonBodyWithLimit(request, MAX_REQUEST_BODY_BYTES);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.error },
      { status: parsedBody.status, headers: NO_STORE_HEADERS }
    );
  }
  const body = parsedBody.value;

  if (!isPlainObject(body)) {
    return NextResponse.json(
      { error: "Invalid request body. Expected a JSON object." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let region: Region = "us";
  if (body.region !== undefined) {
    if (typeof body.region !== "string") {
      return NextResponse.json(
        { error: "Invalid region parameter. Expected 'us' or 'br'." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const parsedRegion = parseExplicitRegion(body.region);
    if (!parsedRegion) {
      return NextResponse.json(
        { error: "Invalid region parameter. Expected 'us' or 'br'." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    region = parsedRegion;
  }

  if (!Array.isArray(body.drugs) || body.drugs.length < 2) {
    return NextResponse.json(
      { error: "Select at least 2 medications to check for interactions." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (body.drugs.length > MAX_DRUGS_PER_CHECK) {
    return NextResponse.json(
      {
        error: `Select up to ${MAX_DRUGS_PER_CHECK} medications per check.`,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const validatedDrugs: ValidatedDrugInput[] = [];
  for (const item of body.drugs) {
    const result = validateDrugItem(item);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    validatedDrugs.push(result.value);
  }

  if (region === "br" && !getPrescriApiKey()) {
    return NextResponse.json(
      {
        error:
          "ANVISA (BR) interaction checking requires PRESCRI_API_KEY to be configured on the server.",
        code: "MISSING_API_KEY",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  // Normalize and deduplicate requested drugs
  const deduped = new Map<string, SelectedDrug>();
  for (const raw of validatedDrugs) {
    const normalized = raw.normalizedName;
    if (!normalized) continue;

    if (!deduped.has(normalized)) {
      deduped.set(normalized, {
        rxcui: raw.rxcui ?? "",
        slug: raw.slug || undefined,
        name: toTitleCase(normalized),
        normalizedName: normalized,
      });
    }
  }

  const drugs = Array.from(deduped.values());
  if (drugs.length < 2) {
    return NextResponse.json(
      { error: "Provide at least 2 distinct medications to cross-check." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const labels =
      region === "br"
        ? await Promise.all(drugs.map((drug) => fetchPrescriBula(drug)))
        : await Promise.all(drugs.map((drug) => fetchOpenFdaLabel(drug)));

    if (
      labels.length > 0 &&
      labels.every((l) => l.errorCode === "UPSTREAM_ERROR")
    ) {
      return NextResponse.json(
        {
          error:
            "Upstream drug database failed to respond. Please try again shortly.",
          code: "UPSTREAM_ERROR",
        },
        { status: 502, headers: NO_STORE_HEADERS }
      );
    }

    const report = buildInteractionReport(drugs, labels, region);

    if (
      report.summary.rateLimited &&
      report.summary.drugsNotFound === drugs.length
    ) {
      const rateLimitMessage =
        labels.find((l) => l.errorCode === "RATE_LIMITED")?.errorMessage ??
        (region === "br"
          ? "ANVISA (Prescri API) rate limit reached. Please wait a moment and try again."
          : "openFDA API rate limit reached. Please wait a moment and try again.");

      return NextResponse.json(
        {
          ...report,
          error: rateLimitMessage,
          code: "RATE_LIMITED",
        },
        {
          status: 429,
          headers: NO_STORE_HEADERS,
        }
      );
    }

    return NextResponse.json(report, { status: 200 });
  } catch {
    return NextResponse.json(
      {
        error: "Unable to complete the interaction check right now.",
      },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}
