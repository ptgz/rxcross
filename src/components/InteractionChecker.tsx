"use client";

import { useCallback, useEffect, useState } from "react";
import { getDrugSearchCandidates } from "@/lib/drug-aliases";
import { translations } from "@/lib/i18n";
import {
  MAX_SHARE_DRUGS,
  parseShareDrugsParam,
  pickBestDrugSuggestion,
  replaceShareUrl,
} from "@/lib/share-url";
import type {
  CheckInteractionsResponse,
  DrugSuggestion,
  Region,
  SelectedDrug,
} from "@/lib/types";
import { DrugSearchInput } from "./DrugSearchInput";
import { ResultsDossier } from "./ResultsDossier";

const MAX_DRUGS = MAX_SHARE_DRUGS;

interface ClinicalExample {
  id: string;
  label: string;
  note: string;
  drugs: SelectedDrug[];
}

const US_EXAMPLES: ClinicalExample[] = [
  {
    id: "warfarin-ibuprofen",
    label: "Warfarin + Ibuprofen",
    note: "Anticoagulant + NSAID (direct)",
    drugs: [
      { rxcui: "11289", name: "Warfarin", normalizedName: "warfarin" },
      { rxcui: "5640", name: "Ibuprofen", normalizedName: "ibuprofen" },
    ],
  },
  {
    id: "simvastatin-clarithromycin",
    label: "Simvastatin + Clarithromycin",
    note: "Statin + Macrolide",
    drugs: [
      { rxcui: "36567", name: "Simvastatin", normalizedName: "simvastatin" },
      {
        rxcui: "21212",
        name: "Clarithromycin",
        normalizedName: "clarithromycin",
      },
    ],
  },
  {
    id: "escitalopram-ibuprofen",
    label: "Escitalopram + Ibuprofen",
    note: "SSRI + NSAID (class-level)",
    drugs: [
      { rxcui: "321988", name: "Escitalopram", normalizedName: "escitalopram" },
      { rxcui: "5640", name: "Ibuprofen", normalizedName: "ibuprofen" },
    ],
  },
];

const BR_EXAMPLES: ClinicalExample[] = [
  {
    id: "dipirona-ibuprofeno",
    label: "Dipirona + Ibuprofeno",
    note: "Analgésico + AINE",
    drugs: [
      {
        rxcui: "",
        slug: "dipirona",
        name: "Dipirona",
        normalizedName: "dipirona",
      },
      {
        rxcui: "",
        slug: "ibuprofeno",
        name: "Ibuprofeno",
        normalizedName: "ibuprofeno",
      },
    ],
  },
  {
    id: "escitalopram-ibuprofeno",
    label: "Escitalopram + Ibuprofeno",
    note: "ISRS + AINE (por classe)",
    drugs: [
      {
        rxcui: "",
        slug: "escitalopram",
        name: "Escitalopram",
        normalizedName: "escitalopram",
      },
      {
        rxcui: "",
        slug: "ibuprofeno",
        name: "Ibuprofeno",
        normalizedName: "ibuprofeno",
      },
    ],
  },
];

export interface RegionFallbackHandoff {
  targetRegion: Region;
  drugs: SelectedDrug[];
  unmatchedTerms: string[];
}

interface InteractionCheckerProps {
  region: Region;
  initialHandoff?: RegionFallbackHandoff | null;
  onRegionFallback?: (handoff: RegionFallbackHandoff) => void;
}

export function InteractionChecker({
  region,
  initialHandoff,
  onRegionFallback,
}: InteractionCheckerProps) {
  const [handoff] = useState<RegionFallbackHandoff | null>(() =>
    initialHandoff?.targetRegion === region ? initialHandoff : null
  );
  const [selectedDrugs, setSelectedDrugs] = useState<SelectedDrug[]>(() =>
    handoff ? handoff.drugs : []
  );
  const [report, setReport] = useState<CheckInteractionsResponse | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isHydratingFromUrl, setIsHydratingFromUrl] = useState(false);
  const [isSwitchingRegion, setIsSwitchingRegion] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [urlWarning, setUrlWarning] = useState<string | null>(() =>
    handoff && handoff.unmatchedTerms.length > 0
      ? translations[region].checker.regionFallbackUnmatched(
          handoff.unmatchedTerms
        )
      : null
  );

  const isBr = region === "br";
  const t = translations[region].checker;
  const examples = isBr ? BR_EXAMPLES : US_EXAMPLES;

  function handleAddDrug(drug: SelectedDrug) {
    setSelectedDrugs((prev) => {
      if (prev.length >= MAX_DRUGS) return prev;
      const exists = prev.some(
        (d) =>
          d.normalizedName.toLowerCase() === drug.normalizedName.toLowerCase()
      );
      if (exists) return prev;
      return [...prev, drug];
    });
    setErrorMessage(null);
    setUrlWarning(null);
  }

  function handleRemoveDrug(normalizedName: string) {
    setSelectedDrugs((prev) =>
      prev.filter((d) => d.normalizedName !== normalizedName)
    );
    setReport(null);
    setErrorMessage(null);
    setUrlWarning(null);
  }

  function handleClear() {
    setSelectedDrugs([]);
    setReport(null);
    setErrorMessage(null);
    setUrlWarning(null);
    replaceShareUrl(region, []);
  }

  const runCheck = useCallback(
    async (drugsToCheck: SelectedDrug[], signal?: AbortSignal) => {
      if (drugsToCheck.length < 2) {
        setErrorMessage(t.minDrugsError);
        return;
      }

      replaceShareUrl(region, drugsToCheck);
      setIsChecking(true);
      setErrorMessage(null);

      try {
        const response = await fetch("/api/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ region, drugs: drugsToCheck }),
          signal,
        });

        const data = (await response.json()) as CheckInteractionsResponse & {
          error?: string;
        };

        if (signal?.aborted) return;

        if (!response.ok) {
          setReport(null);
          setErrorMessage(data.error ?? t.apiErrorFallback);
          return;
        }

        setReport(data);
      } catch (err) {
        if ((err as Error).name === "AbortError" || signal?.aborted) {
          return;
        }
        setReport(null);
        setErrorMessage(t.networkError);
      } finally {
        if (!signal?.aborted) {
          setIsChecking(false);
        }
      }
    },
    [region, t.apiErrorFallback, t.minDrugsError, t.networkError]
  );

  // Hydrate drugs from ?drugs=... on initial mount (or run a region-fallback handoff) and auto-run the check
  useEffect(() => {
    if (handoff) {
      if (handoff.drugs.length < 2) return;

      const controller = new AbortController();
      const handoffDrugs = handoff.drugs;

      async function runHandoff() {
        await Promise.resolve();
        if (controller.signal.aborted) return;
        await runCheck(handoffDrugs, controller.signal);
      }

      void runHandoff();

      return () => {
        controller.abort();
      };
    }

    const terms = parseShareDrugsParam(window.location.search);
    if (terms.length < 2) return;

    const controller = new AbortController();

    async function hydrateAndRun() {
      setIsHydratingFromUrl(true);
      setErrorMessage(null);
      setUrlWarning(null);

      try {
        const lookups = await Promise.all(
          terms.map(async (term) => {
            try {
              const res = await fetch(
                `/api/drugs?q=${encodeURIComponent(term)}&region=${region}`,
                { signal: controller.signal }
              );
              if (!res.ok) {
                return { term, drug: null as SelectedDrug | null };
              }
              const data = (await res.json()) as {
                suggestions?: DrugSuggestion[];
              };
              const best = pickBestDrugSuggestion(term, data.suggestions ?? []);
              if (!best) {
                return { term, drug: null as SelectedDrug | null };
              }
              return {
                term,
                drug: {
                  rxcui: best.rxcui,
                  slug: best.slug,
                  name: best.name,
                  normalizedName: best.normalizedName,
                } as SelectedDrug,
              };
            } catch (err) {
              if ((err as Error).name === "AbortError") {
                throw err;
              }
              return { term, drug: null as SelectedDrug | null };
            }
          })
        );

        if (controller.signal.aborted) return;

        const resolved: SelectedDrug[] = [];
        const unmatched: string[] = [];

        for (const item of lookups) {
          if (!item.drug) {
            unmatched.push(item.term);
            continue;
          }
          const isDuplicate = resolved.some(
            (existing) =>
              existing.normalizedName.toLowerCase() ===
                item.drug!.normalizedName.toLowerCase() ||
              (existing.rxcui &&
                item.drug!.rxcui &&
                existing.rxcui === item.drug!.rxcui) ||
              (existing.slug &&
                item.drug!.slug &&
                existing.slug === item.drug!.slug)
          );
          if (!isDuplicate && resolved.length < MAX_DRUGS) {
            resolved.push(item.drug);
          }
        }

        setSelectedDrugs(resolved);
        if (unmatched.length > 0) {
          setUrlWarning(t.unmatchedUrlDrugsWarning(unmatched));
        }
        setIsHydratingFromUrl(false);

        if (resolved.length >= 2) {
          await runCheck(resolved, controller.signal);
        }
      } catch (err) {
        if ((err as Error).name === "AbortError" || controller.signal.aborted) {
          return;
        }
        setIsHydratingFromUrl(false);
        setErrorMessage(t.networkError);
      }
    }

    void hydrateAndRun();

    return () => {
      controller.abort();
    };
  }, [handoff, region, runCheck, t]);

  async function handleRegionFallback(targetRegion: Region) {
    if (!onRegionFallback || isSwitchingRegion) return;

    const sourceDrugs: SelectedDrug[] =
      selectedDrugs.length > 0
        ? selectedDrugs
        : (report?.drugs.map((d) => ({
            rxcui: d.rxcui,
            slug: d.slug,
            name: d.name,
            normalizedName: d.normalizedName,
          })) ?? []);

    if (sourceDrugs.length === 0) return;

    setIsSwitchingRegion(true);
    setErrorMessage(null);

    try {
      const lookups = await Promise.all(
        sourceDrugs.map(async (drug) => {
          const candidates = getDrugSearchCandidates(
            drug.normalizedName || drug.name,
            targetRegion
          );
          let apiError: string | null = null;

          for (const candidate of candidates) {
            try {
              const res = await fetch(
                `/api/drugs?q=${encodeURIComponent(candidate)}&region=${targetRegion}`
              );
              const data = (await res.json()) as {
                suggestions?: DrugSuggestion[];
                error?: string;
              };
              if (!res.ok) {
                if (!apiError && data.error) {
                  apiError = data.error;
                }
                continue;
              }
              const best = pickBestDrugSuggestion(
                candidate,
                data.suggestions ?? []
              );
              if (best) {
                return {
                  term: drug.name,
                  drug: {
                    rxcui: best.rxcui,
                    slug: best.slug,
                    name: best.name,
                    normalizedName: best.normalizedName,
                  } as SelectedDrug,
                  apiError: null,
                };
              }
            } catch {
              // Try next candidate
            }
          }

          return {
            term: drug.name,
            drug: null as SelectedDrug | null,
            apiError,
          };
        })
      );

      const resolved: SelectedDrug[] = [];
      const unmatched: string[] = [];
      let firstApiError: string | null = null;

      for (const item of lookups) {
        if (item.apiError && !firstApiError) {
          firstApiError = item.apiError;
        }
        if (!item.drug) {
          unmatched.push(item.term);
          continue;
        }
        const isDuplicate = resolved.some(
          (existing) =>
            existing.normalizedName.toLowerCase() ===
              item.drug!.normalizedName.toLowerCase() ||
            (existing.rxcui &&
              item.drug!.rxcui &&
              existing.rxcui === item.drug!.rxcui) ||
            (existing.slug &&
              item.drug!.slug &&
              existing.slug === item.drug!.slug)
        );
        if (!isDuplicate && resolved.length < MAX_DRUGS) {
          resolved.push(item.drug);
        }
      }

      if (resolved.length === 0 && firstApiError) {
        setErrorMessage(firstApiError);
        setIsSwitchingRegion(false);
        return;
      }

      onRegionFallback({
        targetRegion,
        drugs: resolved,
        unmatchedTerms: unmatched,
      });
    } catch {
      setErrorMessage(t.networkError);
      setIsSwitchingRegion(false);
    }
  }

  function handleRunExample(exampleDrugs: SelectedDrug[]) {
    setSelectedDrugs(exampleDrugs);
    setUrlWarning(null);
    void runCheck(exampleDrugs);
  }

  const isBusy = isChecking || isHydratingFromUrl || isSwitchingRegion;
  const canCheck = selectedDrugs.length >= 2 && !isBusy;

  return (
    <div>
      {/* Primary Query Panel */}
      <div className="rounded-md border border-border bg-surface p-5 sm:p-6 print:rounded-none print:border-0 print:bg-transparent print:p-0">
        <div className="print:hidden">
          <DrugSearchInput
            region={region}
            selectedDrugs={selectedDrugs}
            maxDrugs={MAX_DRUGS}
            onSelect={handleAddDrug}
          />
        </div>

        {/* Selected Drugs Strip */}
        <div className="mt-5 print:mt-0">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>
              {t.selectedMedications}{" "}
              <span className="tabular-nums text-ink">
                ({selectedDrugs.length}/{MAX_DRUGS})
              </span>
            </span>
            {selectedDrugs.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                className="text-muted underline decoration-border-strong underline-offset-2 transition-colors hover:text-ink print:hidden"
              >
                {t.clearList}
              </button>
            )}
          </div>

          {isHydratingFromUrl && selectedDrugs.length === 0 ? (
            <p className="mt-2.5 inline-flex items-center gap-2 text-sm text-muted">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
              {t.hydratingFromUrl}
            </p>
          ) : selectedDrugs.length === 0 ? (
            <p className="mt-2.5 text-sm text-muted">{t.emptyList}</p>
          ) : (
            <ul className="mt-2.5 flex flex-wrap gap-2 print:mt-1.5 print:gap-1.5">
              {selectedDrugs.map((drug) => (
                <li
                  key={drug.normalizedName}
                  className="inline-flex items-center gap-2 rounded-sm border border-border-strong bg-paper px-3 py-1.5 text-sm text-ink print:px-2 print:py-0.5 print:text-xs"
                >
                  <span className="font-medium">{drug.name}</span>
                  {drug.rxcui ? (
                    <span className="text-xs text-muted tabular-nums">
                      {drug.rxcui}
                    </span>
                  ) : isBr ? (
                    <span className="text-[11px] text-muted">ANVISA</span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => handleRemoveDrug(drug.normalizedName)}
                    aria-label={t.removeDrugAriaLabel(drug.name)}
                    className="ml-0.5 rounded-xs p-0.5 text-muted transition-colors hover:bg-border/60 hover:text-ink print:hidden"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 16 16"
                      fill="none"
                      className="h-3.5 w-3.5"
                    >
                      <path
                        d="M4 4l8 8M12 4l-8 8"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Action Row + Quick Examples */}
        <div className="mt-6 flex flex-col gap-4 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">{t.tryExample}</span>
            {examples.map((example) => (
              <button
                key={example.id}
                type="button"
                disabled={isBusy}
                onClick={() => handleRunExample(example.drugs)}
                className="rounded-sm border border-border bg-paper px-2.5 py-1 text-xs text-ink transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent disabled:opacity-50"
                title={example.note}
              >
                {example.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!canCheck}
            onClick={() => void runCheck(selectedDrugs)}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-accent px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-border-strong disabled:text-surface"
          >
            {isBusy ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                {isHydratingFromUrl ? t.hydratingFromUrl : t.checkingButton}
              </>
            ) : (
              t.checkButton
            )}
          </button>
        </div>

        {urlWarning && (
          <p
            role="status"
            className="mt-4 rounded-sm border border-amber-border bg-amber-highlight/45 px-3.5 py-2.5 text-xs text-amber-ink"
          >
            {urlWarning}
          </p>
        )}

        {errorMessage && (
          <p
            role="alert"
            className="mt-4 rounded-sm border border-crimson-border bg-crimson-soft px-3.5 py-2.5 text-sm text-crimson"
          >
            {errorMessage}
          </p>
        )}
      </div>

      {/* Results Dossier */}
      {report && (
        <ResultsDossier
          key={`${region}-${report.checkedAt}`}
          report={report}
          onRegionFallback={onRegionFallback ? handleRegionFallback : undefined}
          isSwitchingRegion={isSwitchingRegion}
        />
      )}
    </div>
  );
}
