"use client";

import { useState } from "react";
import type { CheckInteractionsResponse, Region, SelectedDrug } from "@/lib/types";
import { DrugSearchInput } from "./DrugSearchInput";
import { ResultsDossier } from "./ResultsDossier";

const MAX_DRUGS = 8;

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
    note: "ISRS + AINE (class-level)",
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

interface InteractionCheckerProps {
  region: Region;
}

export function InteractionChecker({ region }: InteractionCheckerProps) {
  const [selectedDrugs, setSelectedDrugs] = useState<SelectedDrug[]>([]);
  const [report, setReport] = useState<CheckInteractionsResponse | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isBr = region === "br";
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
  }

  function handleRemoveDrug(normalizedName: string) {
    setSelectedDrugs((prev) =>
      prev.filter((d) => d.normalizedName !== normalizedName)
    );
    setReport(null);
    setErrorMessage(null);
  }

  function handleClear() {
    setSelectedDrugs([]);
    setReport(null);
    setErrorMessage(null);
  }

  async function runCheck(drugsToCheck: SelectedDrug[]) {
    if (drugsToCheck.length < 2) {
      setErrorMessage(
        "Add at least 2 medications to check for interactions."
      );
      return;
    }

    setIsChecking(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ region, drugs: drugsToCheck }),
      });

      const data = (await response.json()) as CheckInteractionsResponse & {
        error?: string;
      };

      if (!response.ok) {
        setReport(null);
        setErrorMessage(
          data.error ??
            (isBr
              ? "Unable to complete the check against ANVISA bulas."
              : "Unable to complete the check against openFDA labels.")
        );
        return;
      }

      setReport(data);
    } catch {
      setReport(null);
      setErrorMessage(
        "Network error while reaching the interaction check service. Please try again."
      );
    } finally {
      setIsChecking(false);
    }
  }

  function handleRunExample(exampleDrugs: SelectedDrug[]) {
    setSelectedDrugs(exampleDrugs);
    void runCheck(exampleDrugs);
  }

  const canCheck = selectedDrugs.length >= 2 && !isChecking;

  return (
    <div>
      {/* Primary Query Panel */}
      <div className="rounded-md border border-border bg-surface p-5 sm:p-6">
        <DrugSearchInput
          region={region}
          selectedDrugs={selectedDrugs}
          maxDrugs={MAX_DRUGS}
          onSelect={handleAddDrug}
        />

        {/* Selected Drugs Strip */}
        <div className="mt-5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>
              Selected medications{" "}
              <span className="tabular-nums text-ink">
                ({selectedDrugs.length}/{MAX_DRUGS})
              </span>
            </span>
            {selectedDrugs.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                className="text-muted underline decoration-border-strong underline-offset-2 transition-colors hover:text-ink"
              >
                Clear list
              </button>
            )}
          </div>

          {selectedDrugs.length === 0 ? (
            <p className="mt-2.5 text-sm text-muted">
              No medications added yet. Search above or try a one-click clinical
              example below.
            </p>
          ) : (
            <ul className="mt-2.5 flex flex-wrap gap-2">
              {selectedDrugs.map((drug) => (
                <li
                  key={drug.normalizedName}
                  className="inline-flex items-center gap-2 rounded-sm border border-border-strong bg-paper px-3 py-1.5 text-sm text-ink"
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
                    aria-label={`Remove ${drug.name}`}
                    className="ml-0.5 rounded-xs p-0.5 text-muted transition-colors hover:bg-border/60 hover:text-ink"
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
        <div className="mt-6 flex flex-col gap-4 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">Try example:</span>
            {examples.map((example) => (
              <button
                key={example.id}
                type="button"
                disabled={isChecking}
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
            {isChecking ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                {isBr ? "Checking bulas..." : "Checking labels..."}
              </>
            ) : (
              "Check interactions"
            )}
          </button>
        </div>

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
      {report && <ResultsDossier report={report} />}
    </div>
  );
}
