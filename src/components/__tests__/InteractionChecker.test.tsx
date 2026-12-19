// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translations } from "@/lib/i18n";
import type { CheckInteractionsResponse } from "@/lib/types";
import { resetDrugSearchCacheForTests } from "../DrugSearchInput";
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
  beforeEach(() => {
    resetDrugSearchCacheForTests();
  });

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

    expect(
      screen.queryByRole("region", {
        name: "Drug label cross-reference results",
      })
    ).toBeNull();
    expect(screen.queryByText("Cross-reference dossier")).toBeNull();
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
      translations.us.checker.apiErrorFallback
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

  it("aborts an in-flight POST /api/check when adding a new drug and never renders the stale dossier", async () => {
    vi.useFakeTimers();

    const deferredCheck = createDeferred<Response>();
    let capturedSignal: AbortSignal | null | undefined;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (url === "/api/check") {
        capturedSignal = init?.signal;
        return deferredCheck.promise;
      }
      if (url.startsWith("/api/drugs?")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            suggestions: [
              {
                rxcui: "1191",
                name: "Aspirin",
                normalizedName: "aspirin",
                displayLabel: "Aspirin",
              },
            ],
          }),
        } as Response);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    render(<InteractionChecker region="us" />);

    fireEvent.click(
      screen.getByRole("button", { name: /Warfarin \+ Ibuprofen/i })
    );

    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "aspirin" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });

    fireEvent.click(screen.getByRole("option", { name: /Aspirin/i }));

    expect(capturedSignal?.aborted).toBe(true);

    await act(async () => {
      deferredCheck.resolve({
        ok: true,
        status: 200,
        json: async () => makeReportFixture(),
      } as Response);
      await Promise.resolve();
    });

    expect(screen.queryByText("Cross-reference dossier")).toBeNull();
    expect(
      screen.queryByRole("region", {
        name: "Drug label cross-reference results",
      })
    ).toBeNull();
  });

  it("surfaces networkError during URL hydration when fetch rejects instead of unmatched-drug status", async () => {
    window.history.replaceState(
      null,
      "",
      "/?region=us&drugs=warfarin,ibuprofen"
    );

    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new TypeError("Failed to fetch")
    );

    await act(async () => {
      render(<InteractionChecker region="us" />);
      await Promise.resolve();
    });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(translations.us.checker.networkError);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("hydrates a single-drug ?drugs= URL into a selected chip without auto-running POST /api/check", async () => {
    window.history.replaceState(null, "", "/?region=us&drugs=warfarin");

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input) => {
        const url = String(input);
        if (url.startsWith("/api/drugs?")) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              suggestions: [
                {
                  rxcui: "11289",
                  name: "Warfarin",
                  normalizedName: "warfarin",
                  displayLabel: "Warfarin",
                },
              ],
            }),
          } as Response);
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

    await act(async () => {
      render(<InteractionChecker region="us" />);
      await Promise.resolve();
    });

    expect(screen.getByText("Warfarin")).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(([url]) => String(url) === "/api/check")
    ).toBe(false);
    expect(screen.queryByText("Cross-reference dossier")).toBeNull();
  });

  it("updates and clears ?drugs= in the URL when chips are removed individually", async () => {
    window.history.replaceState(
      null,
      "",
      "/?region=us&drugs=warfarin,ibuprofen"
    );

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("q=warfarin&")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            suggestions: [
              {
                rxcui: "11289",
                name: "Warfarin",
                normalizedName: "warfarin",
                displayLabel: "Warfarin",
              },
            ],
          }),
        } as Response);
      }
      if (url.includes("q=ibuprofen&")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            suggestions: [
              {
                rxcui: "5640",
                name: "Ibuprofen",
                normalizedName: "ibuprofen",
                displayLabel: "Ibuprofen",
              },
            ],
          }),
        } as Response);
      }
      if (url === "/api/check") {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => makeReportFixture(),
        } as Response);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    await act(async () => {
      render(<InteractionChecker region="us" />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // Remove first chip -> URL keeps only remaining drug
    fireEvent.click(screen.getByRole("button", { name: "Remove Warfarin" }));
    expect(window.location.search).toBe("?region=us&drugs=ibuprofen");

    // Remove final chip -> ?drugs= is cleared completely from URL
    fireEvent.click(screen.getByRole("button", { name: "Remove Ibuprofen" }));
    expect(window.location.search).toBe("?region=us");
  });

  it("updates ?drugs= in the URL immediately when adding chips via search", async () => {
    vi.useFakeTimers();

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("q=warfarin&")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            suggestions: [
              {
                rxcui: "11289",
                name: "Warfarin",
                normalizedName: "warfarin",
                displayLabel: "Warfarin",
              },
            ],
          }),
        } as Response);
      }
      if (url.includes("q=aspirin&")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            suggestions: [
              {
                rxcui: "1191",
                name: "Aspirin",
                normalizedName: "aspirin",
                displayLabel: "Aspirin",
              },
            ],
          }),
        } as Response);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    render(<InteractionChecker region="us" />);

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "warfarin" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    fireEvent.click(screen.getByRole("option", { name: /Warfarin/i }));
    expect(window.location.search).toBe("?region=us&drugs=warfarin");

    fireEvent.change(input, { target: { value: "aspirin" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes("q=aspirin&"))
    ).toBe(true);
    fireEvent.click(screen.getByRole("option", { name: /Aspirin/i }));
    expect(window.location.search).toBe("?region=us&drugs=warfarin,aspirin");
  });

  it("deduplicates Sertralina and Cloridrato De Sertralina in BR mode", async () => {
    vi.useFakeTimers();

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("q=sertralina&")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            suggestions: [
              {
                rxcui: "",
                slug: "sertralina",
                name: "Sertralina",
                normalizedName: "sertralina",
                displayLabel: "Sertralina",
              },
              {
                rxcui: "",
                slug: "cloridrato-de-sertralina",
                name: "Cloridrato De Sertralina",
                normalizedName: "cloridrato de sertralina",
                displayLabel: "Cloridrato De Sertralina",
              },
            ],
          }),
        } as Response);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    render(<InteractionChecker region="br" />);

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "sertralina" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    fireEvent.click(screen.getByRole("option", { name: /^Sertralina\b/i }));

    fireEvent.change(input, { target: { value: "sertralina" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    fireEvent.click(
      screen.getByRole("option", { name: /Cloridrato De Sertralina/i })
    );

    expect(screen.getByText("(1/8)")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Remover Sertralina/i })
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: /Remover Cloridrato De Sertralina/i,
      })
    ).toBeNull();
  });
});
