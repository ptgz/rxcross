// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckInteractionsResponse } from "@/lib/types";
import { InteractionChecker } from "../InteractionChecker";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeReportFixture(): CheckInteractionsResponse {
  return {
    region: "us",
    checkedAt: "2026-12-18T10:00:00.000Z",
    drugs: [
      {
        rxcui: "11289",
        name: "Warfarin",
        normalizedName: "warfarin",
        foundInOpenFda: true,
        genericNames: ["WARFARIN SODIUM"],
        brandNames: ["COUMADIN"],
        pharmClasses: ["Vitamin K Antagonist [EPC]"],
        setId: "set-warfarin",
        dailyMedUrl: "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-warfarin",
        hasBoxedWarning: true,
        boxedWarningExcerpt: "Bleeding risk.",
      },
      {
        rxcui: "5640",
        name: "Ibuprofen",
        normalizedName: "ibuprofen",
        foundInOpenFda: true,
        genericNames: ["IBUPROFEN"],
        brandNames: ["ADVIL"],
        pharmClasses: ["Nonsteroidal Anti-inflammatory Drug [EPC]"],
        setId: "set-ibuprofen",
        dailyMedUrl: "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-ibuprofen",
        hasBoxedWarning: false,
        boxedWarningExcerpt: null,
      },
    ],
    pairs: [],
    summary: {
      totalDrugs: 2,
      totalPairs: 1,
      pairsWithMentions: 0,
      directMentionPairs: 0,
      classMentionPairs: 0,
      sharedRiskPairs: 0,
      crossSensitivityPairs: 0,
      drugsWithBoxedWarning: 1,
      drugsNotFound: 0,
      rateLimited: false,
    },
  };
}

describe("InteractionChecker", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    window.history.replaceState(null, "", "/");
  });

  it("aborts an in-flight POST /api/check when Clear list is clicked and never renders the stale dossier", async () => {
    const deferredResponse = createDeferred<Response>();
    let capturedSignal: AbortSignal | null | undefined;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      if (String(input) === "/api/check") {
        capturedSignal = init?.signal;
        return deferredResponse.promise;
      }
      return Promise.reject(new Error(`Unexpected fetch: ${String(input)}`));
    });

    render(<InteractionChecker region="us" />);

    fireEvent.click(
      screen.getByRole("button", { name: /Warfarin \+ Ibuprofen/i })
    );

    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Clear list" }));
    expect(capturedSignal?.aborted).toBe(true);

    await act(async () => {
      deferredResponse.resolve({
        ok: true,
        status: 200,
        json: async () => makeReportFixture(),
      } as Response);
      await Promise.resolve();
    });

    expect(screen.queryByText("Interaction Analysis")).toBeNull();
  });

  it("surfaces the specific 429 RATE_LIMITED error message instead of the generic fallback", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({
        error: "Rate limit exceeded. Please wait before retrying.",
        code: "RATE_LIMITED",
      }),
    } as Response);

    render(<InteractionChecker region="us" />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Warfarin \+ Ibuprofen/i })
      );
      await Promise.resolve();
    });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(
      "Rate limit exceeded. Please wait before retrying."
    );
    expect(alert.textContent).not.toContain(
      "Unable to run interaction check right now."
    );
  });

  it("surfaces /api/drugs 503 error during URL hydration instead of masking it as unmatched drugs", async () => {
    window.history.replaceState(
      null,
      "",
      "/?region=us&drugs=warfarin,ibuprofen"
    );

    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        error: "Drug lookup service unavailable (503)",
      }),
    } as Response);

    await act(async () => {
      render(<InteractionChecker region="us" />);
      await Promise.resolve();
    });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Drug lookup service unavailable (503)");
    expect(screen.queryByRole("status")).toBeNull();
  });
});
