import { NextRequest, NextResponse } from "next/server";
import { PrescriApiError, searchPrescriDrugs } from "@/lib/prescri";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";
import { searchRxNormDrugsWithMeta } from "@/lib/rxnorm";
import type { Region } from "@/lib/types";

const SUCCESS_CACHE_CONTROL =
  "public, s-maxage=86400, stale-while-revalidate=604800";
const EMPTY_CACHE_CONTROL = "public, max-age=60";
const ERROR_CACHE_CONTROL = "no-store";

const drugsRateLimiter = createRateLimiter({
  limit: 60,
  windowMs: 60_000,
});

function parseRegion(raw: string | null): Region {
  return raw?.toLowerCase() === "br" ? "br" : "us";
}

export async function GET(request: NextRequest) {
  const rateLimit = drugsRateLimiter.check(getClientIp(request));
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: "Too many search requests. Please wait a moment and try again.",
        code: "RATE_LIMITED",
        suggestions: [],
      },
      {
        status: 429,
        headers: {
          "Cache-Control": ERROR_CACHE_CONTROL,
          "Retry-After": String(rateLimit.retryAfterSeconds),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }

  const query = (request.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();
  const region = parseRegion(request.nextUrl.searchParams.get("region"));
  const minLength = region === "br" ? 3 : 2;

  if (query.length < minLength) {
    return NextResponse.json(
      { suggestions: [], query, region },
      {
        status: 200,
        headers: {
          "Cache-Control": SUCCESS_CACHE_CONTROL,
        },
      }
    );
  }

  if (query.length > 80) {
    return NextResponse.json(
      { error: "Search query is too long. Enter only the drug name." },
      {
        status: 400,
        headers: {
          "Cache-Control": ERROR_CACHE_CONTROL,
        },
      }
    );
  }

  if (region === "br") {
    try {
      const suggestions = await searchPrescriDrugs(query);
      return NextResponse.json(
        {
          query,
          region,
          source: "ANVISA (via Prescri API)",
          suggestions,
        },
        {
          status: 200,
          headers: {
            "Cache-Control":
              suggestions.length > 0
                ? SUCCESS_CACHE_CONTROL
                : EMPTY_CACHE_CONTROL,
          },
        }
      );
    } catch (error) {
      if (error instanceof PrescriApiError) {
        return NextResponse.json(
          {
            error: error.message,
            code: error.code,
            suggestions: [],
          },
          {
            status: error.statusCode,
            headers: {
              "Cache-Control": ERROR_CACHE_CONTROL,
            },
          }
        );
      }

      return NextResponse.json(
        {
          error: "Unable to fetch drug suggestions from ANVISA (Prescri API) right now.",
          suggestions: [],
        },
        {
          status: 502,
          headers: {
            "Cache-Control": ERROR_CACHE_CONTROL,
          },
        }
      );
    }
  }

  // Default: US (RxNorm IN / MIN)
  try {
    const { suggestions, partialFailure } =
      await searchRxNormDrugsWithMeta(query);
    const cacheControl = partialFailure
      ? ERROR_CACHE_CONTROL
      : suggestions.length > 0
        ? SUCCESS_CACHE_CONTROL
        : EMPTY_CACHE_CONTROL;
    return NextResponse.json(
      {
        query,
        region,
        source: "RxNorm (NLM/NIH)",
        suggestions,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": cacheControl,
        },
      }
    );
  } catch {
    return NextResponse.json(
      {
        error: "Unable to fetch drug suggestions from RxNorm right now.",
        suggestions: [],
      },
      {
        status: 502,
        headers: {
          "Cache-Control": ERROR_CACHE_CONTROL,
        },
      }
    );
  }
}
