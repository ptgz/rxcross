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

    // Should have resolved the URL drugs in BR instead of wiping ?drugs=
    expect(window.location.search).toContain("region=br");
    expect(window.location.search).toContain("drugs=dipirona,ibuprofeno");
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes("region=br"))
    ).toBe(true);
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
});
