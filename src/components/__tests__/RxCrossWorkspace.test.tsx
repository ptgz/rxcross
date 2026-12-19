// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RxCrossWorkspace } from "../RxCrossWorkspace";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("RxCrossWorkspace", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it("preserves and resolves URL drug names when switching region during initial hydration", async () => {
    window.history.replaceState(
      null,
      "",
      "/?region=us&drugs=dipirona,ibuprofeno"
    );

    const pendingUsHydration = createDeferred<Response>();

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input) => {
        const url = String(input);
        if (url.includes("region=us")) {
          return pendingUsHydration.promise;
        }
        if (url.includes("region=br") && url.includes("dipirona")) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              suggestions: [
                {
                  rxcui: "",
                  slug: "dipirona",
                  name: "Dipirona",
                  normalizedName: "dipirona",
                  displayLabel: "Dipirona",
                },
              ],
            }),
          } as Response);
        }
        if (url.includes("region=br") && url.includes("ibuprofeno")) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              suggestions: [
                {
                  rxcui: "",
                  slug: "ibuprofeno",
                  name: "Ibuprofeno",
                  normalizedName: "ibuprofeno",
                  displayLabel: "Ibuprofeno",
                },
              ],
            }),
          } as Response);
        }
        if (url === "/api/check") {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              region: "br",
              checkedAt: "2026-12-18T10:00:00.000Z",
              drugs: [],
              pairs: [],
              summary: {
                totalDrugs: 2,
                totalPairs: 1,
                pairsWithMentions: 0,
                directMentionPairs: 0,
                classMentionPairs: 0,
                sharedRiskPairs: 0,
                crossSensitivityPairs: 0,
                drugsWithBoxedWarning: 0,
                drugsNotFound: 0,
                rateLimited: false,
              },
            }),
          } as Response);
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

    render(<RxCrossWorkspace initialRegion="us" />);

    const usRadio = screen.getByRole("radio", { name: /US \(FDA\)/i });
    const brRadio = screen.getByRole("radio", { name: /BR \(ANVISA\)/i });

    expect(usRadio.getAttribute("tabindex")).toBe("0");
    expect(brRadio.getAttribute("tabindex")).toBe("-1");

    // Switch region with ArrowRight while US hydration is still pending and activeDrugs is empty
    await act(async () => {
      fireEvent.keyDown(usRadio, { key: "ArrowRight" });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // Should have resolved the URL drugs in BR, executed POST /api/check, and rendered the BR dossier
    expect(window.location.search).toContain("region=br");
    expect(window.location.search).toContain("drugs=dipirona,ibuprofeno");
    const checkCalls = fetchMock.mock.calls.filter(
      ([u]) => String(u) === "/api/check"
    );
    expect(checkCalls).toHaveLength(1);
    const checkBody = JSON.parse(
      String((checkCalls[0]?.[1] as RequestInit | undefined)?.body ?? "{}")
    ) as { region?: string; drugs?: Array<{ normalizedName: string }> };
    expect(checkBody.region).toBe("br");
    expect(checkBody.drugs?.map((d) => d.normalizedName)).toEqual([
      "dipirona",
      "ibuprofeno",
    ]);
    expect(screen.getByText("Dossiê de referência cruzada")).toBeTruthy();
  });

  it("surfaces an error alert when a region switch partially fails instead of silently dropping failed drugs", async () => {
    window.history.replaceState(
      null,
      "",
      "/?region=us&drugs=dipyrone,ibuprofen"
    );

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("region=us") && url.includes("dipyrone")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            suggestions: [
              {
                rxcui: "3500",
                name: "Dipyrone",
                normalizedName: "dipyrone",
                displayLabel: "Dipyrone",
              },
            ],
          }),
        } as Response);
      }
      if (url.includes("region=us") && url.includes("ibuprofen")) {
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
          json: async () => ({
            region: "us",
            checkedAt: "2026-12-18T10:00:00.000Z",
            drugs: [],
            pairs: [],
            summary: {
              totalDrugs: 2,
              totalPairs: 1,
              pairsWithMentions: 0,
              directMentionPairs: 0,
              classMentionPairs: 0,
              sharedRiskPairs: 0,
              crossSensitivityPairs: 0,
              drugsWithBoxedWarning: 0,
              drugsNotFound: 0,
              rateLimited: false,
            },
          }),
        } as Response);
      }
      if (url.includes("region=br") && url.includes("dipirona")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            suggestions: [
              {
                rxcui: "",
                slug: "dipirona",
                name: "Dipirona",
                normalizedName: "dipirona",
                displayLabel: "Dipirona",
              },
            ],
          }),
        } as Response);
      }
      if (url.includes("region=br")) {
        return Promise.resolve({
          ok: false,
          status: 429,
          json: async () => ({
            error: "Too many search requests. Please wait a moment and try again.",
          }),
        } as Response);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    await act(async () => {
      render(<RxCrossWorkspace initialRegion="us" />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const brRadio = screen.getByRole("radio", { name: /BR \(ANVISA\)/i });
    await act(async () => {
      fireEvent.click(brRadio);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(window.location.search).toContain("region=br");
    expect(screen.getByText("Dipirona")).toBeTruthy();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Too many search requests");
  });

  it("re-hydrates region and URL drugs cleanly on browser popstate (Back/Forward)", async () => {
    window.history.replaceState(null, "", "/?region=us");

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("region=br") && url.includes("dipirona")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            suggestions: [
              {
                rxcui: "",
                slug: "dipirona",
                name: "Dipirona",
                normalizedName: "dipirona",
                displayLabel: "Dipirona",
              },
            ],
          }),
        } as Response);
      }
      if (url.includes("region=br") && url.includes("ibuprofeno")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            suggestions: [
              {
                rxcui: "",
                slug: "ibuprofeno",
                name: "Ibuprofeno",
                normalizedName: "ibuprofeno",
                displayLabel: "Ibuprofeno",
              },
            ],
          }),
        } as Response);
      }
      if (url === "/api/check") {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            region: "br",
            checkedAt: "2026-12-18T11:00:00.000Z",
            drugs: [
              {
                rxcui: "",
                slug: "dipirona",
                name: "Dipirona",
                normalizedName: "dipirona",
                foundInOpenFda: true,
                genericNames: ["Dipirona"],
                brandNames: [],
                pharmClasses: [],
                setId: "dipirona",
                dailyMedUrl: null,
                hasBoxedWarning: false,
                boxedWarningExcerpt: null,
              },
              {
                rxcui: "",
                slug: "ibuprofeno",
                name: "Ibuprofeno",
                normalizedName: "ibuprofeno",
                foundInOpenFda: true,
                genericNames: ["Ibuprofeno"],
                brandNames: [],
                pharmClasses: [],
                setId: "ibuprofeno",
                dailyMedUrl: null,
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
              drugsWithBoxedWarning: 0,
              drugsNotFound: 0,
              rateLimited: false,
            },
          }),
        } as Response);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    render(<RxCrossWorkspace initialRegion="us" />);
    expect(
      screen.getByRole("radio", { name: /US \(FDA\)/i }).getAttribute("aria-checked")
    ).toBe("true");

    // Simulate browser navigation to a BR shared URL via popstate
    window.history.replaceState(
      null,
      "",
      "/?region=br&drugs=dipirona,ibuprofeno"
    );
    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(
      screen.getByRole("radio", { name: /BR \(ANVISA\)/i }).getAttribute("aria-checked")
    ).toBe("true");
    expect(screen.getByText("Dossiê de referência cruzada")).toBeTruthy();
    expect(screen.getAllByText("Dipirona").length).toBeGreaterThan(0);

    // Simulate navigating back to empty US URL via popstate
    window.history.replaceState(null, "", "/?region=us");
    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(
      screen.getByRole("radio", { name: /US \(FDA\)/i }).getAttribute("aria-checked")
    ).toBe("true");
    expect(screen.queryByText("Dossiê de referência cruzada")).toBeNull();
  });
});
