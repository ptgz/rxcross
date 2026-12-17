import { NextRequest, NextResponse } from "next/server";
import { searchRxNormDrugs } from "@/lib/rxnorm";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  if (query.length < 2) {
    return NextResponse.json(
      { suggestions: [], query },
      { status: 200 }
    );
  }

  if (query.length > 80) {
    return NextResponse.json(
      { error: "Search query is too long. Enter only the drug name." },
      { status: 400 }
    );
  }

  try {
    const suggestions = await searchRxNormDrugs(query);
    return NextResponse.json(
      {
        query,
        source: "RxNorm (NLM/NIH)",
        suggestions,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=3600",
        },
      }
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to query the RxNorm API.";

    return NextResponse.json(
      {
        error: "Unable to fetch drug suggestions from RxNorm right now.",
        details: message,
        suggestions: [],
      },
      { status: 502 }
    );
  }
}
