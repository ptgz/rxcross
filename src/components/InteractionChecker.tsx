"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { translations } from "@/lib/i18n";
import { stripPortugueseSalt, stripSaltSuffix } from "@/lib/salt-stripping";
import {
  isSameSelectedDrug,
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

function normalizeActiveForDedupe(
  drug: Pick<SelectedDrug, "normalizedName" | "name">,
  region: Region
): string {
  const raw = (drug.normalizedName || drug.name).trim();
  const stripped =
    region === "br" ? stripPortugueseSalt(raw) : stripSaltSuffix(raw);
  return stripped.replace(/\s+/g, " ").trim().toLowerCase();
}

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
  onHandoffConsumed?: () => void;
  onRequestRegionSwitch?: (
    targetRegion: Region,
    sourceDrugs: SelectedDrug[]
  ) => void;
  onCancelRegionSwitch?: () => void;
  onSelectedDrugsChange?: (drugs: SelectedDrug[]) => void;
  isExternalSwitchingRegion?: boolean;
  externalError?: string | null;
  onClearExternalError?: () => void;
}

export function InteractionChecker({
  region,
  initialHandoff,
  onHandoffConsumed,
  onRequestRegionSwitch,
  onCancelRegionSwitch,
  onSelectedDrugsChange,
  isExternalSwitchingRegion = false,
  externalError = null,
  onClearExternalError,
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [urlWarning, setUrlWarning] = useState<string | null>(() =>
    handoff && handoff.unmatchedTerms.length > 0
      ? translations[region].checker.regionFallbackUnmatched(
          handoff.unmatchedTerms
        )
      : null
  );

  const checkAbortRef = useRef<AbortController | null>(null);
  const hydrationAbortRef = useRef<AbortController | null>(null);
  const isBr = region === "br";
  const t = translations[region].checker;
  const examples = isBr ? BR_EXAMPLES : US_EXAMPLES;

  const cancelHydration = useCallback(() => {
    hydrationAbortRef.current?.abort();
    hydrationAbortRef.current = null;
    setIsHydratingFromUrl(false);
  }, []);

  useEffect(() => {
    return () => {
      checkAbortRef.current?.abort();
      hydrationAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (handoff) {
      onHandoffConsumed?.();
    }
  }, [handoff, onHandoffConsumed]);

  useEffect(() => {
    onSelectedDrugsChange?.(selectedDrugs);
  }, [selectedDrugs, onSelectedDrugsChange]);

  function handleAddDrugs(drugsToAdd: SelectedDrug[]) {
    if (drugsToAdd.length === 0) return;

    cancelHydration();
    checkAbortRef.current?.abort();
    checkAbortRef.current = null;
    setIsChecking(false);
    onCancelRegionSwitch?.();
    if (selectedDrugs.length < MAX_DRUGS) {
      const nextDrugs = [...selectedDrugs];
      for (const drug of drugsToAdd) {
        if (nextDrugs.length >= MAX_DRUGS) break;
        const candidateActive = normalizeActiveForDedupe(drug, region);
        if (
          nextDrugs.some(
            (d) =>
              isSameSelectedDrug(d, drug) ||
              (candidateActive.length > 0 &&
                normalizeActiveForDedupe(d, region) === candidateActive)
          )
        ) {
          continue;
        }
        nextDrugs.push(drug);
      }
      if (nextDrugs.length !== selectedDrugs.length) {
        setSelectedDrugs(nextDrugs);
        replaceShareUrl(region, nextDrugs);
      }
    }
    setReport(null);
    setErrorMessage(null);
    onClearExternalError?.();
    setUrlWarning(null);
  }

  function handleAddDrug(drug: SelectedDrug) {
    handleAddDrugs([drug]);
  }

  function handleRemoveDrug(normalizedName: string) {
    cancelHydration();
    checkAbortRef.current?.abort();
    checkAbortRef.current = null;
    setIsChecking(false);
    onCancelRegionSwitch?.();
    const nextDrugs = selectedDrugs.filter(
      (d) => d.normalizedName !== normalizedName
    );
    setSelectedDrugs(nextDrugs);
    replaceShareUrl(region, nextDrugs);
    setReport(null);
    setErrorMessage(null);
    onClearExternalError?.();
    setUrlWarning(null);
  }

  function handleClear() {
    cancelHydration();
    checkAbortRef.current?.abort();
    checkAbortRef.current = null;
    setIsChecking(false);
    onCancelRegionSwitch?.();
    setSelectedDrugs([]);
    setReport(null);
    setErrorMessage(null);
    onClearExternalError?.();
    setUrlWarning(null);
    replaceShareUrl(region, []);
  }

  const runCheck = useCallback(
    async (
      drugsToCheck: SelectedDrug[],
      externalSignal?: AbortSignal,
      options?: { preserveExternalError?: boolean }
    ) => {
      if (drugsToCheck.length < 2) {
        setErrorMessage(t.minDrugsError);
        return;
      }

      if (externalSignal !== hydrationAbortRef.current?.signal) {
        cancelHydration();
      }
      checkAbortRef.current?.abort();
      const controller = new AbortController();
      checkAbortRef.current = controller;

      if (externalSignal?.aborted) {
        controller.abort();
        return;
      }

      const handleExternalAbort = () => {
        controller.abort();
      };
      externalSignal?.addEventListener("abort", handleExternalAbort, {
        once: true,
      });

      replaceShareUrl(region, drugsToCheck);
      setIsChecking(true);
      setErrorMessage(null);
      if (!options?.preserveExternalError) {
        onClearExternalError?.();
      }

      try {
        const response = await fetch("/api/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ region, drugs: drugsToCheck }),
          signal: controller.signal,
        });

        const data = (await response.json().catch(() => null)) as
          | (CheckInteractionsResponse & {
              error?: string;
              code?: string;
            })
          | null;

        if (controller.signal.aborted) return;

        if (!response.ok || !data) {
          setReport(null);
          setErrorMessage(data?.error ?? t.apiErrorFallback);
          return;
        }

        setReport(data);
      } catch (err) {
        if ((err as Error).name === "AbortError" || controller.signal.aborted) {
          return;
        }
        setReport(null);
        setErrorMessage(t.networkError);
      } finally {
        externalSignal?.removeEventListener("abort", handleExternalAbort);
        if (checkAbortRef.current === controller) {
          checkAbortRef.current = null;
        }
        if (!controller.signal.aborted) {
          setIsChecking(false);
        }
      }
    },
    [cancelHydration, onClearExternalError, region, t.apiErrorFallback, t.minDrugsError, t.networkError]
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
        await runCheck(handoffDrugs, controller.signal, {
          preserveExternalError: true,
        });
      }

      void runHandoff();

      return () => {
        controller.abort();
      };
    }

    const terms = parseShareDrugsParam(window.location.search);
    if (terms.length === 0) return;

    const controller = new AbortController();
    hydrationAbortRef.current = controller;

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
              const data = (await res.json().catch(() => null)) as {
                suggestions?: DrugSuggestion[];
                error?: string;
              } | null;
              if (!res.ok) {
                return {
                  term,
                  drug: null as SelectedDrug | null,
                  apiError:
                    data?.error ?? translations[region].search.apiErrorFallback,
                };
              }
              const best = pickBestDrugSuggestion(term, data?.suggestions ?? []);
              if (!best) {
                return {
                  term,
                  drug: null as SelectedDrug | null,
                  apiError: null as string | null,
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
          const isDuplicate = resolved.some((existing) =>
            isSameSelectedDrug(existing, item.drug!)
          );
          if (!isDuplicate && resolved.length < MAX_DRUGS) {
            resolved.push(item.drug);
          }
        }

        setSelectedDrugs(resolved);
        if (unmatched.length > 0) {
          setUrlWarning(t.unmatchedUrlDrugsWarning(unmatched));
        }
        if (firstApiError) {
          setErrorMessage(firstApiError);
        }
        setIsHydratingFromUrl(false);

        if (resolved.length >= 2 && !firstApiError) {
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
      if (hydrationAbortRef.current === controller) {
        hydrationAbortRef.current = null;
      }
    };
  }, [handoff, region, runCheck, t]);

  function handleRegionFallback(targetRegion: Region) {
    if (!onRequestRegionSwitch || isExternalSwitchingRegion) return;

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

    setErrorMessage(null);
    onClearExternalError?.();
    onRequestRegionSwitch(targetRegion, sourceDrugs);
  }

  function handleRunExample(exampleDrugs: SelectedDrug[]) {
    setSelectedDrugs(exampleDrugs);
    setUrlWarning(null);
    void runCheck(exampleDrugs);
  }

  const switchingRegion = isExternalSwitchingRegion;
  const isBusy = isChecking || isHydratingFromUrl || switchingRegion;
  const canCheck = selectedDrugs.length >= 2 && !isBusy;
  const displayedError = errorMessage ?? externalError;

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
            onSelectMany={handleAddDrugs}
          />
        </div>

        {/* Selected Drugs Strip */}
        <div className="mt-5 print:hidden">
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
                    className="ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded-xs text-muted transition-colors hover:bg-border/60 hover:text-ink print:hidden"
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
                className="group inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-sm border border-border-strong bg-surface px-2.5 py-1 text-left text-xs font-medium text-ink shadow-xs transition-all hover:-translate-y-0.5 hover:border-accent hover:bg-accent-soft hover:text-accent hover:shadow-sm active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50"
                title={example.note}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 12 12"
                  fill="currentColor"
                  className="h-2.5 w-2.5 shrink-0 text-accent transition-transform group-hover:translate-x-0.5"
                >
                  <path d="M3 2.25a.5.5 0 0 1 .76-.43l6 3.75a.5.5 0 0 1 0 .86l-6 3.75A.5.5 0 0 1 3 9.75v-7.5Z" />
                </svg>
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

        {displayedError && (
          <p
            role="alert"
            className="mt-4 rounded-sm border border-crimson-border bg-crimson-soft px-3.5 py-2.5 text-sm text-crimson"
          >
            {displayedError}
          </p>
        )}
      </div>

      {/* Results Dossier */}
      {report && (
        <ResultsDossier
          key={`${region}-${report.checkedAt}`}
          report={report}
          onRegionFallback={
            onRequestRegionSwitch ? handleRegionFallback : undefined
          }
          isSwitchingRegion={switchingRegion}
        />
      )}
    </div>
  );
}
