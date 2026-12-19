"use client";

import { useEffect, useId, useRef, useState } from "react";
import { translations } from "@/lib/i18n";
import {
  isSameSelectedDrug,
  parseMultiDrugQuery,
  pickBestDrugSuggestion,
} from "@/lib/share-url";
import type { DrugSuggestion, Region, SelectedDrug } from "@/lib/types";

const MAX_CACHE_ENTRIES = 100;
const drugSearchCache = new Map<string, DrugSuggestion[]>();

export function resetDrugSearchCacheForTests(): void {
  drugSearchCache.clear();
}

function setCachedSuggestions(key: string, items: DrugSuggestion[]) {
  if (items.length === 0) {
    drugSearchCache.delete(key);
    return;
  }
  if (drugSearchCache.size >= MAX_CACHE_ENTRIES && !drugSearchCache.has(key)) {
    const oldestKey = drugSearchCache.keys().next().value;
    if (oldestKey !== undefined) {
      drugSearchCache.delete(oldestKey);
    }
  }
  drugSearchCache.set(key, items);
}

interface DrugSearchInputProps {
  region: Region;
  selectedDrugs: SelectedDrug[];
  maxDrugs: number;
  onSelect: (drug: SelectedDrug) => void;
  onSelectMany?: (drugs: SelectedDrug[]) => void;
}

export function DrugSearchInput({
  region,
  selectedDrugs,
  maxDrugs,
  onSelect,
  onSelectMany,
}: DrugSearchInputProps) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<DrugSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isResolvingMulti, setIsResolvingMulti] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [multiNotice, setMultiNotice] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const searchAbortRef = useRef<AbortController | null>(null);
  const multiAbortRef = useRef<AbortController | null>(null);
  const listboxId = useId();
  const isAtLimit = selectedDrugs.length >= maxDrugs;
  const isBr = region === "br";
  const t = translations[region].search;
  const minQueryLength = isBr ? 3 : 2;
  const debounceMs = isBr ? 400 : 260;
  const multiTerms = parseMultiDrugQuery(query);
  const isMultiMode = multiTerms.length >= 2;
  const hasListboxOptions = isMultiMode || (!errorMessage && suggestions.length > 0);

  // Close dropdown on outside pointer/mouse/focus interaction (handles desktop & iOS Safari)
  useEffect(() => {
    function handleOutsideInteraction(event: Event) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener("pointerdown", handleOutsideInteraction);
    document.addEventListener("mousedown", handleOutsideInteraction);
    document.addEventListener("focusin", handleOutsideInteraction);
    return () => {
      document.removeEventListener("pointerdown", handleOutsideInteraction);
      document.removeEventListener("mousedown", handleOutsideInteraction);
      document.removeEventListener("focusin", handleOutsideInteraction);
      multiAbortRef.current?.abort();
    };
  }, []);

  // Abort any in-flight multi-drug batch if selectedDrugs changes externally
  useEffect(() => {
    if (multiAbortRef.current) {
      multiAbortRef.current.abort();
      multiAbortRef.current = null;
      setIsResolvingMulti(false);
    }
  }, [selectedDrugs]);

  // Keep keyboard-highlighted option scrolled into view
  useEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [isOpen, activeIndex]);

  // Debounced search against GET /api/drugs?q=...&region=us|br
  useEffect(() => {
    if (parseMultiDrugQuery(query).length >= 2 || isResolvingMulti) {
      return;
    }

    const normalizedQuery = query.trim().toLowerCase();
    if (normalizedQuery.length < minQueryLength) {
      return;
    }

    const cacheKey = `${region}:${normalizedQuery}`;
    if (drugSearchCache.has(cacheKey)) {
      return;
    }

    const controller = new AbortController();
    searchAbortRef.current = controller;
    const timer = setTimeout(async () => {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const res = await fetch(
          `/api/drugs?q=${encodeURIComponent(normalizedQuery)}&region=${region}`,
          { signal: controller.signal }
        );
        const data = (await res.json().catch(() => null)) as {
          suggestions?: DrugSuggestion[];
          error?: string;
        } | null;

        if (controller.signal.aborted) return;

        if (!res.ok || !data) {
          setSuggestions([]);
          setErrorMessage(data?.error ?? t.apiErrorFallback);
          setIsOpen(true);
          return;
        }

        const list = data.suggestions ?? [];
        setCachedSuggestions(cacheKey, list);
        setSuggestions(list);
        setActiveIndex(list.length > 0 ? 0 : -1);
        setIsOpen(true);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setSuggestions([]);
          setErrorMessage(t.networkError);
          setIsOpen(true);
        }
      } finally {
        if (searchAbortRef.current === controller) {
          searchAbortRef.current = null;
          setIsLoading(false);
        }
      }
    }, debounceMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, region, minQueryLength, debounceMs, t, isResolvingMulti]);

  function isAlreadySelected(suggestion: DrugSuggestion): boolean {
    return selectedDrugs.some((item) => isSameSelectedDrug(item, suggestion));
  }

  function handleChoose(suggestion: DrugSuggestion) {
    if (isAtLimit || isAlreadySelected(suggestion)) return;
    onSelect({
      rxcui: suggestion.rxcui,
      slug: suggestion.slug,
      name: suggestion.name,
      normalizedName: suggestion.normalizedName,
    });
    setQuery("");
    setSuggestions([]);
    setIsLoading(false);
    setMultiNotice(null);
    setIsOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }

  async function lookupTermSuggestion(
    term: string,
    signal: AbortSignal
  ): Promise<{ suggestion: DrugSuggestion | null; apiError: string | null }> {
    const normalized = term.trim().toLowerCase();
    const cacheKey = `${region}:${normalized}`;
    const cached = drugSearchCache.get(cacheKey);
    if (cached) {
      return {
        suggestion: pickBestDrugSuggestion(term, cached),
        apiError: null,
      };
    }

    const res = await fetch(
      `/api/drugs?q=${encodeURIComponent(normalized)}&region=${region}`,
      { signal }
    );
    const data = (await res.json().catch(() => null)) as {
      suggestions?: DrugSuggestion[];
      error?: string;
    } | null;

    if (signal.aborted) {
      return { suggestion: null, apiError: null };
    }

    if (!res.ok || !data) {
      return {
        suggestion: null,
        apiError: data?.error ?? t.apiErrorFallback,
      };
    }

    const list = data.suggestions ?? [];
    setCachedSuggestions(cacheKey, list);
    return {
      suggestion: pickBestDrugSuggestion(term, list),
      apiError: null,
    };
  }

  async function handleChooseMulti() {
    if (isAtLimit || isResolvingMulti || multiTerms.length < 2) return;

    multiAbortRef.current?.abort();
    const controller = new AbortController();
    multiAbortRef.current = controller;

    setIsResolvingMulti(true);
    setErrorMessage(null);
    setMultiNotice(null);

    try {
      const lookups = await Promise.all(
        multiTerms.map(async (term) => {
          try {
            const { suggestion: best, apiError } = await lookupTermSuggestion(
              term,
              controller.signal
            );
            if (!best) {
              return {
                term,
                drug: null as SelectedDrug | null,
                apiError,
              };
            }
            return {
              term,
              drug: {
                rxcui: best.rxcui,
                slug: best.slug,
                name: best.name,
                normalizedName: best.normalizedName,
              } as SelectedDrug,
              apiError: null as string | null,
            };
          } catch (err) {
            if ((err as Error).name === "AbortError") {
              throw err;
            }
            return {
              term,
              drug: null as SelectedDrug | null,
              apiError: t.networkError,
            };
          }
        })
      );

      if (controller.signal.aborted) return;

      const resolved: SelectedDrug[] = [];
      const unmatched: string[] = [];
      let firstApiError: string | null = null;

      for (const item of lookups) {
        if (item.apiError && !firstApiError) {
          firstApiError = item.apiError;
        }
        if (!item.drug) {
          if (!item.apiError) {
            unmatched.push(item.term);
          }
          continue;
        }
        const isDuplicate =
          selectedDrugs.some((existing) =>
            isSameSelectedDrug(existing, item.drug!)
          ) ||
          resolved.some((existing) => isSameSelectedDrug(existing, item.drug!));

        if (!isDuplicate && selectedDrugs.length + resolved.length < maxDrugs) {
          resolved.push(item.drug);
        }
      }

      if (multiAbortRef.current === controller) {
        multiAbortRef.current = null;
      }

      if (resolved.length > 0) {
        if (onSelectMany) {
          onSelectMany(resolved);
        } else {
          resolved.forEach(onSelect);
        }
      }

      if (resolved.length > 0 || !firstApiError) {
        setQuery("");
      }
      setSuggestions([]);
      setActiveIndex(-1);
      if (unmatched.length > 0) {
        setMultiNotice(t.multiAddNotFound(unmatched));
      }
      if (firstApiError) {
        setErrorMessage(firstApiError);
        setIsOpen(true);
      } else {
        setIsOpen(false);
      }
      inputRef.current?.focus();
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setErrorMessage(t.networkError);
        setIsOpen(true);
      }
    } finally {
      if (multiAbortRef.current === controller) {
        multiAbortRef.current = null;
      }
      if (!controller.signal.aborted) {
        setIsResolvingMulti(false);
      }
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Tab") {
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (isMultiMode) {
      if (event.key === "Enter") {
        event.preventDefault();
        void handleChooseMulti();
      } else if (event.key === "Escape") {
        setIsOpen(false);
        setActiveIndex(-1);
      } else if (event.key === "ArrowDown" && !isOpen) {
        event.preventDefault();
        setIsOpen(true);
        setActiveIndex(0);
      }
      return;
    }

    if (!isOpen) {
      if (event.key === "ArrowDown" && suggestions.length > 0) {
        event.preventDefault();
        setIsOpen(true);
        setActiveIndex(0);
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) =>
        suggestions.length === 0 ? -1 : (prev + 1) % suggestions.length
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) =>
        suggestions.length === 0
          ? -1
          : (prev - 1 + suggestions.length) % suggestions.length
      );
    } else if (event.key === "Enter") {
      if (activeIndex >= 0 && suggestions[activeIndex]) {
        event.preventDefault();
        handleChoose(suggestions[activeIndex]);
      }
    } else if (event.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <label
        htmlFor="drug-search-input"
        className="mb-2 block text-sm font-medium text-ink"
      >
        {t.label}
      </label>

      <div className="relative flex items-center">
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted"
        >
          <path
            d="M17.5 17.5L13.875 13.875M15.833 9.167a6.667 6.667 0 1 1-13.333 0 6.667 6.667 0 0 1 13.333 0Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

        <input
          ref={inputRef}
          id="drug-search-input"
          type="text"
          role="combobox"
          aria-expanded={isOpen && hasListboxOptions}
          aria-controls={isOpen && hasListboxOptions ? listboxId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            isOpen && hasListboxOptions && activeIndex >= 0
              ? `${listboxId}-opt-${activeIndex}`
              : undefined
          }
          disabled={isAtLimit}
          value={query}
          onChange={(e) => {
            if (multiAbortRef.current) {
              multiAbortRef.current.abort();
              multiAbortRef.current = null;
            }
            if (isResolvingMulti) {
              setIsResolvingMulti(false);
            }

            const nextValue = e.target.value;
            setQuery(nextValue);
            setMultiNotice(null);

            if (parseMultiDrugQuery(nextValue).length >= 2) {
              setSuggestions([]);
              setErrorMessage(null);
              setIsLoading(false);
              setActiveIndex(0);
              setIsOpen(true);
              return;
            }

            const normalizedNext = nextValue.trim().toLowerCase();
            if (normalizedNext.length < minQueryLength) {
              setSuggestions([]);
              setIsOpen(false);
              setIsLoading(false);
              setErrorMessage(null);
              setActiveIndex(-1);
              return;
            }

            const cached = drugSearchCache.get(`${region}:${normalizedNext}`);
            if (cached) {
              setSuggestions(cached);
              setErrorMessage(null);
              setIsLoading(false);
              setActiveIndex(cached.length > 0 ? 0 : -1);
              setIsOpen(true);
            } else {
              setSuggestions([]);
              setActiveIndex(-1);
              setErrorMessage(null);
              setIsOpen(false);
            }
          }}
          onFocus={() => {
            if (isMultiMode || suggestions.length > 0 || errorMessage) {
              setIsOpen(true);
            }
          }}
          onBlur={(event) => {
            const nextFocused = event.relatedTarget as Node | null;
            if (!nextFocused || !containerRef.current?.contains(nextFocused)) {
              setIsOpen(false);
              setActiveIndex(-1);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            isAtLimit ? t.limitPlaceholder(maxDrugs) : t.placeholder
          }
          autoComplete="off"
          spellCheck={false}
          className={`w-full rounded-md border border-border-strong bg-surface py-3 pl-10 text-base text-ink placeholder:text-muted/70 transition-colors focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:bg-paper disabled:text-muted ${
            isLoading && !isMultiMode && query.trim().length >= minQueryLength
              ? "pr-24"
              : "pr-3.5"
          }`}
        />

        {isLoading &&
          !isMultiMode &&
          query.trim().length >= minQueryLength && (
          <div className="pointer-events-none absolute right-3 flex items-center text-xs text-accent">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
              {t.searching}
            </span>
          </div>
        )}
      </div>

      {!isMultiMode &&
        query.trim().length > 0 &&
        query.trim().length < minQueryLength && (
          <p className="mt-1.5 text-xs text-muted">
            {t.minCharsHint(minQueryLength)}
          </p>
        )}

      {multiNotice && (
        <p
          role="status"
          className="mt-2 rounded-sm border border-amber-border bg-amber-highlight/45 px-3 py-2 text-xs text-amber-ink"
        >
          {multiNotice}
        </p>
      )}

      {isOpen && (
        <div className="absolute z-20 mt-1.5 w-full overflow-hidden rounded-md border border-border-strong bg-surface shadow-[0_8px_24px_rgba(20,34,32,0.08)]">
          {isMultiMode ? (
            <>
              {errorMessage && (
                <div
                  role="alert"
                  className="border-b border-border/60 px-4 py-3 text-sm text-crimson"
                >
                  {errorMessage}
                </div>
              )}
              <ul
                id={listboxId}
                role="listbox"
                aria-label={t.label}
                className="divide-y divide-border/60"
              >
                <li
                  ref={(el) => {
                    optionRefs.current[0] = el;
                  }}
                  id={`${listboxId}-opt-0`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={activeIndex === 0}
                  aria-disabled={isResolvingMulti}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (!isResolvingMulti) {
                      void handleChooseMulti();
                    }
                  }}
                  className={`flex w-full items-center justify-between gap-3 bg-accent-soft/75 px-4 py-3 text-left text-sm text-ink transition-colors hover:bg-accent-soft ${
                    isResolvingMulti ? "cursor-wait opacity-80" : "cursor-pointer"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block font-medium text-ink">
                      {isResolvingMulti
                        ? t.multiAddLoading(multiTerms.length)
                        : t.multiAddTitle(
                            multiTerms.length,
                            multiTerms.join(", ")
                          )}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {t.multiAddSubtitle}
                    </span>
                  </span>
                  {isResolvingMulti && (
                    <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
                  )}
                </li>
              </ul>
            </>
          ) : errorMessage ? (
            <div role="alert" className="px-4 py-3 text-sm text-crimson">
              {errorMessage}
            </div>
          ) : suggestions.length === 0 && !isLoading ? (
            <div
              role="status"
              aria-live="polite"
              className="px-4 py-3 text-sm text-muted"
            >
              {t.emptyPrefix}{" "}
              <span className="font-medium text-ink">
                &ldquo;{query}&rdquo;
              </span>
              . {t.emptySuffix}{" "}
              <span className="text-ink">{t.emptyExamples[0]}</span>,{" "}
              <span className="text-ink">{t.emptyExamples[1]}</span>).
            </div>
          ) : (
            <ul
              id={listboxId}
              role="listbox"
              aria-label={t.label}
              className="max-h-72 divide-y divide-border/60 overflow-y-auto"
            >
              {suggestions.map((item, idx) => {
                const alreadyAdded = isAlreadySelected(item);
                const isActive = idx === activeIndex;

                return (
                  <li
                    key={`${item.rxcui || item.slug || idx}-${item.normalizedName}`}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={isActive}
                    aria-disabled={alreadyAdded}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      if (!alreadyAdded) {
                        handleChoose(item);
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                      alreadyAdded
                        ? "cursor-not-allowed bg-paper/70 text-muted"
                        : isActive
                          ? "cursor-pointer bg-accent-soft text-ink"
                          : "cursor-pointer bg-surface text-ink hover:bg-paper"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="font-medium">{item.name}</span>
                      {item.subtitle && (
                        <span className="ml-2 text-xs text-muted">
                          {item.subtitle}
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-xs text-muted tabular-nums">
                      {alreadyAdded ? (
                        <span className="text-accent">{t.addedBadge}</span>
                      ) : isBr ? (
                        <span>ANVISA</span>
                      ) : (
                        <span>RxCUI {item.rxcui}</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
