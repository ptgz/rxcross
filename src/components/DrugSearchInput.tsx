"use client";

import { useEffect, useId, useRef, useState } from "react";
import { translations } from "@/lib/i18n";
import type { DrugSuggestion, Region, SelectedDrug } from "@/lib/types";

const MAX_CACHE_ENTRIES = 100;
const drugSearchCache = new Map<string, DrugSuggestion[]>();

function setCachedSuggestions(key: string, items: DrugSuggestion[]) {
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
}

export function DrugSearchInput({
  region,
  selectedDrugs,
  maxDrugs,
  onSelect,
}: DrugSearchInputProps) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<DrugSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const isAtLimit = selectedDrugs.length >= maxDrugs;
  const isBr = region === "br";
  const t = translations[region].search;
  const minQueryLength = isBr ? 3 : 2;
  const debounceMs = isBr ? 400 : 260;

  // Close dropdown on outside click
  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Debounced search against GET /api/drugs?q=...&region=us|br
  useEffect(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (normalizedQuery.length < minQueryLength) {
      return;
    }

    const cacheKey = `${region}:${normalizedQuery}`;
    if (drugSearchCache.has(cacheKey)) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const res = await fetch(
          `/api/drugs?q=${encodeURIComponent(normalizedQuery)}&region=${region}`,
          { signal: controller.signal }
        );
        const data = (await res.json()) as {
          suggestions?: DrugSuggestion[];
          error?: string;
        };

        if (!res.ok) {
          setSuggestions([]);
          setErrorMessage(data.error ?? t.apiErrorFallback);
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
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, debounceMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, region, minQueryLength, debounceMs, t]);

  function isAlreadySelected(suggestion: DrugSuggestion): boolean {
    return selectedDrugs.some(
      (item) =>
        item.normalizedName.toLowerCase() ===
          suggestion.normalizedName.toLowerCase() ||
        (item.rxcui && suggestion.rxcui && item.rxcui === suggestion.rxcui) ||
        (item.slug && suggestion.slug && item.slug === suggestion.slug)
    );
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
    setIsOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen) return;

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
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
          }
          disabled={isAtLimit}
          value={query}
          onChange={(e) => {
            const nextValue = e.target.value;
            setQuery(nextValue);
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
            }
          }}
          onFocus={() => {
            if (suggestions.length > 0 || errorMessage) {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            isAtLimit ? t.limitPlaceholder(maxDrugs) : t.placeholder
          }
          autoComplete="off"
          spellCheck={false}
          className="w-full rounded-md border border-border-strong bg-surface py-3 pr-24 pl-10 text-[15px] text-ink placeholder:text-muted/70 transition-colors focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:bg-paper disabled:text-muted"
        />

        {isLoading && (
          <div className="pointer-events-none absolute right-3 flex items-center text-xs text-accent">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
              {t.searching}
            </span>
          </div>
        )}
      </div>

      {query.trim().length > 0 && query.trim().length < minQueryLength && (
        <p className="mt-1.5 text-xs text-muted">
          {t.minCharsHint(minQueryLength)}
        </p>
      )}

      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute z-20 mt-1.5 w-full overflow-hidden rounded-md border border-border-strong bg-surface shadow-[0_8px_24px_rgba(20,34,32,0.08)]"
        >
          {errorMessage ? (
            <div className="px-4 py-3 text-sm text-crimson">{errorMessage}</div>
          ) : suggestions.length === 0 && !isLoading ? (
            <div className="px-4 py-3 text-sm text-muted">
              {t.emptyPrefix}{" "}
              <span className="font-medium text-ink">
                &ldquo;{query}&rdquo;
              </span>
              . {t.emptySuffix}{" "}
              <span className="text-ink">{t.emptyExamples[0]}</span>,{" "}
              <span className="text-ink">{t.emptyExamples[1]}</span>).
            </div>
          ) : (
            <ul className="max-h-72 divide-y divide-border/60 overflow-y-auto">
              {suggestions.map((item, idx) => {
                const alreadyAdded = isAlreadySelected(item);
                const isActive = idx === activeIndex;

                return (
                  <li
                    key={`${item.rxcui || item.slug || idx}-${item.normalizedName}`}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={isActive}
                    aria-disabled={alreadyAdded}
                  >
                    <button
                      type="button"
                      disabled={alreadyAdded}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleChoose(item)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                        alreadyAdded
                          ? "cursor-not-allowed bg-paper/70 text-muted"
                          : isActive
                            ? "bg-accent-soft text-ink"
                            : "bg-surface text-ink hover:bg-paper"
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
                    </button>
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
