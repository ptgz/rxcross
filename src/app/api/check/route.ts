import { NextRequest, NextResponse } from "next/server";
import { buildInteractionReport } from "@/lib/interactions";
import { fetchOpenFdaLabel } from "@/lib/openfda";
import { fetchPrescriBula, getPrescriApiKey } from "@/lib/prescri";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";
import { normalizeDrugName, toTitleCase } from "@/lib/rxnorm";
import type { Region, SelectedDrug } from "@/lib/types";

interface CheckRequestBody {
  region?: Region;
  drugs?: Array<{
    rxcui?: string;
    slug?: string;
    name?: string;
    normalizedName?: string;
  }>;
}

const MAX_DRUGS_PER_CHECK = 8;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const checkRateLimiter = createRateLimiter({
  limit: 20,
  windowMs: 60_000,
});

function parseRegion(raw?: string): Region {
  return raw?.toLowerCase() === "br" ? "br" : "us";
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

  let body: CheckRequestBody;

  try {
    body = (await request.json()) as CheckRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid request body. Send a JSON payload with a list of drugs." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const region = parseRegion(body.region);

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
  for (const raw of body.drugs) {
    const rawName = (raw.name ?? raw.normalizedName ?? "").trim();
    if (!rawName) continue;

    const normalized = normalizeDrugName(raw.normalizedName || rawName).toLowerCase();
    if (!normalized) continue;

    if (!deduped.has(normalized)) {
      deduped.set(normalized, {
        rxcui: (raw.rxcui ?? "").trim(),
        slug: raw.slug?.trim() || undefined,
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

    const report = buildInteractionReport(drugs, labels, region);

    const statusCode =
      report.summary.rateLimited && report.summary.drugsNotFound === drugs.length
        ? 429
        : 200;

    return NextResponse.json(report, {
      status: statusCode,
      headers: statusCode >= 400 ? NO_STORE_HEADERS : undefined,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : region === "br"
          ? "Unexpected error while querying ANVISA bulas via Prescri API."
          : "Unexpected error while querying FDA labels in openFDA.";

    return NextResponse.json(
      {
        error: "Unable to complete the interaction check right now.",
        details: message,
      },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}
