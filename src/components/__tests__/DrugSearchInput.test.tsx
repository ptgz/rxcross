// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translations } from "@/lib/i18n";
import { DrugSearchInput, resetDrugSearchCacheForTests } from "../DrugSearchInput";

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
  beforeEach(() => {
    resetDrugSearchCacheForTests();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("aborts an in-flight res.json() cleanly on input change without poisoning cache, and clears stale suggestions so Enter during debounce cannot select the previous drug", async () => {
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

    expect(screen.getByRole("option", { name: /Warfarin/i })).toBeTruthy();

    // 2. Change to an uncached query — stale suggestions clear immediately so Enter cannot add Warfarin
    fireEvent.change(input, { target: { value: "warfar" } });
    expect(screen.queryByRole("option", { name: /Warfarin/i })).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();

    // 3. Let the second fetch start with res.json() pending
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    expect(screen.getByText("Searching")).toBeTruthy();

    // 4. Clear input back below min length — aborts in-flight res.json() and clears spinner
    fireEvent.change(input, { target: { value: "" } });
    expect(screen.queryByText("Searching")).toBeNull();
    expect(secondSignal?.aborted).toBe(true);

    // 5. Resolve the aborted res.json() with empty array
    await act(async () => {
      deferredSecondJson.resolve({ suggestions: [] });
      await Promise.resolve();
    });

    // 6. Re-typing "warfar" must trigger a fresh fetch (cache was NOT poisoned)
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
    // Error banner must not be nested inside role="listbox"
    expect(alert.closest('[role="listbox"]')).toBeNull();
  });

  it("aborts an in-flight multi-drug batch when the user edits the input so query is never cleared", async () => {
    vi.useFakeTimers();

    const deferredMulti = createDeferred<Response>();
    let multiSignal: AbortSignal | null | undefined;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes("q=warfarin&") || url.includes("q=aspirin&")) {
        multiSignal = init?.signal;
        return deferredMulti.promise;
      }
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
    });

    render(
      <DrugSearchInput
        region="us"
        selectedDrugs={[]}
        maxDrugs={8}
        onSelect={vi.fn()}
        onSelectMany={vi.fn()}
      />
    );

    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "warfarin + aspirin" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(multiSignal?.aborted).toBe(false);

    // Edit input while multi batch is still resolving
    fireEvent.change(input, { target: { value: "ibuprofen" } });
    expect(multiSignal?.aborted).toBe(true);

    // Resolving the aborted batch must NOT clear the user's new input
    await act(async () => {
      deferredMulti.resolve({
        ok: true,
        status: 200,
        json: async () => ({ suggestions: [] }),
      } as Response);
      await Promise.resolve();
    });

    expect(input.value).toBe("ibuprofen");

    // Autocomplete resumes cleanly for the new input
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    expect(screen.getByRole("option", { name: /Ibuprofen/i })).toBeTruthy();
  });

  it("resets activeIndex on Escape, reopens with ArrowDown, uses 16px text-base, and keeps no nested buttons in options", async () => {
    vi.useFakeTimers();

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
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
          {
            rxcui: "5640",
            name: "Ibuprofen",
            normalizedName: "ibuprofen",
            displayLabel: "Ibuprofen",
          },
        ],
      }),
    } as Response);

    render(
      <DrugSearchInput
        region="us"
        selectedDrugs={[]}
        maxDrugs={8}
        onSelect={vi.fn()}
      />
    );

    const input = screen.getByRole("combobox");
    expect(input.className).toContain("text-base");

    fireEvent.change(input, { target: { value: "wa" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const option = screen.getByRole("option", { name: /Warfarin/i });
    expect(option.querySelector("button")).toBeNull();
    expect(screen.getByRole("option", { name: /Ibuprofen/i })).toBeTruthy();
    expect(input.getAttribute("aria-activedescendant")).toBeTruthy();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(input.getAttribute("aria-activedescendant")).toBeNull();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(input.getAttribute("aria-activedescendant")).toBeTruthy();
    expect(screen.getByRole("listbox", { name: translations.us.search.label })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Warfarin/i })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Ibuprofen/i })).toBeTruthy();
  });

  it("sets role=status on empty results with aria-expanded=false and aborts in-flight multi-drug batch when selectedDrugs changes externally", async () => {
    vi.useFakeTimers();

    const deferredMulti = createDeferred<Response>();
    let multiSignal: AbortSignal | null | undefined;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes("q=zzzznone&")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ suggestions: [] }),
        } as Response);
      }
      multiSignal = init?.signal;
      return deferredMulti.promise;
    });

    const onSelectMany = vi.fn();
    const { rerender } = render(
      <DrugSearchInput
        region="us"
        selectedDrugs={[]}
        maxDrugs={8}
        onSelect={vi.fn()}
        onSelectMany={onSelectMany}
      />
    );

    const input = screen.getByRole("combobox");

    // Empty-results panel announces via role="status" and keeps aria-expanded consistent with aria-controls
    fireEvent.change(input, { target: { value: "zzzznone" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("zzzznone");
    expect(input.getAttribute("aria-controls")).toBeNull();
    expect(input.getAttribute("aria-expanded")).toBe("false");

    // Start multi-drug lookup then change selectedDrugs externally
    fireEvent.change(input, { target: { value: "warfarin + aspirin" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(multiSignal?.aborted).toBe(false);

    rerender(
      <DrugSearchInput
        region="us"
        selectedDrugs={[
          { rxcui: "5640", name: "Ibuprofen", normalizedName: "ibuprofen" },
        ]}
        maxDrugs={8}
        onSelect={vi.fn()}
        onSelectMany={onSelectMany}
      />
    );
    expect(multiSignal?.aborted).toBe(true);
  });

  it("closes the dropdown on Tab, outside blur, and pointerdown while preserving option clicks inside the container", async () => {
    vi.useFakeTimers();

    vi.spyOn(globalThis, "fetch").mockResolvedValue({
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

    const onSelect = vi.fn();

    render(
      <div>
        <DrugSearchInput
          region="us"
          selectedDrugs={[]}
          maxDrugs={8}
          onSelect={onSelect}
        />
        <button type="button">Outside control</button>
      </div>
    );

    const input = screen.getByRole("combobox");
    const outsideButton = screen.getByRole("button", { name: "Outside control" });

    fireEvent.change(input, { target: { value: "wa" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });
    expect(screen.getByRole("option", { name: /Warfarin/i })).toBeTruthy();

    // 1. Tab closes dropdown
    fireEvent.keyDown(input, { key: "Tab" });
    expect(screen.queryByRole("option", { name: /Warfarin/i })).toBeNull();
    expect(input.getAttribute("aria-expanded")).toBe("false");

    // Reopen on focus
    fireEvent.focus(input);
    const option = screen.getByRole("option", { name: /Warfarin/i });
    expect(option).toBeTruthy();

    // 2. Blur moving focus inside container (e.g., iOS tap on option) keeps dropdown open
    fireEvent.blur(input, { relatedTarget: option });
    expect(screen.getByRole("option", { name: /Warfarin/i })).toBeTruthy();

    // 3. Blur moving focus outside container closes dropdown
    fireEvent.blur(input, { relatedTarget: outsideButton });
    expect(screen.queryByRole("option", { name: /Warfarin/i })).toBeNull();

    // Reopen and close via pointerdown outside (iOS Safari background tap)
    fireEvent.focus(input);
    expect(screen.getByRole("option", { name: /Warfarin/i })).toBeTruthy();
    fireEvent.pointerDown(outsideButton);
    expect(screen.queryByRole("option", { name: /Warfarin/i })).toBeNull();

    // Reopen and verify mouse selection still works cleanly
    fireEvent.focus(input);
    const selectableOption = screen.getByRole("option", { name: /Warfarin/i });
    fireEvent.mouseDown(selectableOption);
    fireEvent.click(selectableOption);
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ rxcui: "11289", normalizedName: "warfarin" })
    );
  });
});
