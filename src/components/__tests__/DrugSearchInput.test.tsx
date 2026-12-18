// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translations } from "@/lib/i18n";
import { DrugSearchInput } from "../DrugSearchInput";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("DrugSearchInput", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("clears the searching spinner immediately on selection and does not poison cache when an in-flight res.json() is aborted", async () => {
    vi.useFakeTimers();

    const deferredSecondJson = createDeferred<{
      suggestions?: unknown[];
      error?: string;
    }>();
    let secondSignal: AbortSignal | null | undefined;

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input, init) => {
        const url = String(input);
        if (url.includes("q=wa&")) {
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

        if (url.includes("q=warfar&") && !secondSignal) {
          secondSignal = init?.signal;
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => deferredSecondJson.promise,
          } as unknown as Response);
        }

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
      });

    const onSelect = vi.fn();

    render(
      <DrugSearchInput
        region="us"
        selectedDrugs={[]}
        maxDrugs={8}
        onSelect={onSelect}
      />
    );

    const input = screen.getByRole("combobox");

    // 1. Type initial query and resolve suggestions
    fireEvent.change(input, { target: { value: "wa" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });

    const suggestionBtn = screen.getByRole("button", { name: /Warfarin/i });
    expect(suggestionBtn).toBeTruthy();

    // 2. Trigger second in-flight keystroke fetch whose res.json() stays pending
    fireEvent.change(input, { target: { value: "warfar" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });

    expect(screen.getByText("Searching")).toBeTruthy();

    // 3. Select the suggestion before the second fetch's res.json() resolves
    fireEvent.click(suggestionBtn);

    expect(onSelect).toHaveBeenCalledWith({
      rxcui: "11289",
      slug: undefined,
      name: "Warfarin",
      normalizedName: "warfarin",
    });
    expect(screen.queryByText("Searching")).toBeNull();
    expect((input as HTMLInputElement).value).toBe("");
    expect(secondSignal?.aborted).toBe(true);

    // 4. Resolve the aborted res.json() with empty array
    await act(async () => {
      deferredSecondJson.resolve({ suggestions: [] });
      await Promise.resolve();
    });

    // 5. Re-typing "warfar" must trigger a fresh fetch (cache was NOT poisoned)
    const callsBeforeRetype = fetchMock.mock.calls.length;
    fireEvent.change(input, { target: { value: "warfar" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });

    expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBeforeRetype);
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain("q=warfar&");
  });

  it("renders the API error message for multi-drug +/, batch lookup failures instead of a not-found notice", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        error: "Drug directory temporarily unavailable (503)",
      }),
    } as Response);

    render(
      <DrugSearchInput
        region="us"
        selectedDrugs={[]}
        maxDrugs={8}
        onSelect={vi.fn()}
        onSelectMany={vi.fn()}
      />
    );

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "dipirona + ibuprofeno" } });

    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
      await Promise.resolve();
    });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "Drug directory temporarily unavailable (503)"
    );
    expect(screen.queryByText(/Could not find/i)).toBeNull();
  });

  it("surfaces networkError for multi-drug +/, batch lookup when fetch rejects instead of not-found notice", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new TypeError("Failed to fetch")
    );

    render(
      <DrugSearchInput
        region="us"
        selectedDrugs={[]}
        maxDrugs={8}
        onSelect={vi.fn()}
        onSelectMany={vi.fn()}
      />
    );

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "warfarin + aspirin" } });

    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
      await Promise.resolve();
    });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(translations.us.search.networkError);
    expect(screen.queryByText(/Could not find/i)).toBeNull();
  });
});
