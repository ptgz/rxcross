import { NextRequest, NextResponse } from "next/server";
import { buildInteractionReport } from "@/lib/interactions";
import { fetchOpenFdaLabel } from "@/lib/openfda";
import { normalizeDrugName, toTitleCase } from "@/lib/rxnorm";
import type { SelectedDrug } from "@/lib/types";

interface CheckRequestBody {
  drugs?: Array<{
    rxcui?: string;
    name?: string;
    normalizedName?: string;
  }>;
}

const MAX_DRUGS_PER_CHECK = 8;

export async function POST(request: NextRequest) {
  let body: CheckRequestBody;

  try {
    body = (await request.json()) as CheckRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid request body. Send a JSON payload with a list of drugs." },
      { status: 400 }
    );
  }

  if (!Array.isArray(body.drugs) || body.drugs.length < 2) {
    return NextResponse.json(
      { error: "Select at least 2 medications to check for interactions." },
      { status: 400 }
    );
  }

  if (body.drugs.length > MAX_DRUGS_PER_CHECK) {
    return NextResponse.json(
      {
        error: `Select up to ${MAX_DRUGS_PER_CHECK} medications per check.`,
      },
      { status: 400 }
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
        name: toTitleCase(normalized),
        normalizedName: normalized,
      });
    }
  }

  const drugs = Array.from(deduped.values());
  if (drugs.length < 2) {
    return NextResponse.json(
      { error: "Provide at least 2 distinct medications to cross-check." },
      { status: 400 }
    );
  }

  try {
    const labels = await Promise.all(drugs.map((drug) => fetchOpenFdaLabel(drug)));
    const report = buildInteractionReport(drugs, labels);

    const statusCode = report.summary.rateLimited && report.summary.drugsNotFound === drugs.length
      ? 429
      : 200;

    return NextResponse.json(report, { status: statusCode });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unexpected error while querying FDA labels in openFDA.";

    return NextResponse.json(
      {
        error: "Unable to complete the interaction check right now.",
        details: message,
      },
      { status: 502 }
    );
  }
}
