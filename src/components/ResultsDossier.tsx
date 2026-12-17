"use client";

import { useState } from "react";
import type { CheckInteractionsResponse, PairInteractionResult } from "@/lib/types";
import { HighlightedExcerpt } from "./HighlightedExcerpt";

interface ResultsDossierProps {
  report: CheckInteractionsResponse;
}

function formatEffectiveDate(raw?: string): string | null {
  if (!raw) return null;
  if (/^\d{8}$/.test(raw)) {
    return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
  }
  const isoMatch = raw.match(/^\d{4}-\d{2}-\d{2}/);
  if (isoMatch) return isoMatch[0];
  return raw;
}

function PairStatusBadge({
  pair,
  isBr,
}: {
  pair: PairInteractionResult;
  isBr: boolean;
}) {
  if (pair.status === "mention_found") {
    if (pair.matchType === "both") {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-sm border border-crimson-border bg-crimson-soft px-2.5 py-0.5 text-xs font-medium text-crimson">
            <span className="h-1.5 w-1.5 rounded-full bg-crimson" />
            Direct mention
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-sm border border-amber-border bg-amber-highlight/70 px-2.5 py-0.5 text-xs font-medium text-amber-ink">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-ink" />
            Class-level mention
          </span>
        </div>
      );
    }

    if (pair.matchType === "direct") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-sm border border-crimson-border bg-crimson-soft px-2.5 py-0.5 text-xs font-medium text-crimson">
          <span className="h-1.5 w-1.5 rounded-full bg-crimson" />
          Direct mention
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-amber-border bg-amber-highlight/70 px-2.5 py-0.5 text-xs font-medium text-amber-ink">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-ink" />
        Class-level mention
      </span>
    );
  }

  if (pair.status === "incomplete_data") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-amber-border bg-amber-highlight/45 px-2.5 py-0.5 text-xs font-medium text-amber-ink">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-ink" />
        {isBr ? "Incomplete ANVISA data" : "Incomplete openFDA data"}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-paper px-2.5 py-0.5 text-xs font-medium text-muted">
      <span className="h-1.5 w-1.5 rounded-full bg-muted/60" />
      No mention found
    </span>
  );
}

export function ResultsDossier({ report }: ResultsDossierProps) {
  const [expandedSections, setExpandedSections] = useState<
    Record<string, boolean>
  >({});

  const isBr = report.region === "br";
  const sourceAgency = isBr ? "ANVISA" : "FDA";
  const sourceCatalog = isBr ? "ANVISA (Prescri API)" : "openFDA";
  const labelNoun = isBr ? "bula" : "label";

  const drugsWithBoxed = report.drugs.filter((d) => d.hasBoxedWarning);
  const missingDrugs = report.drugs.filter((d) => !d.foundInOpenFda);

  function toggleSection(matchKey: string) {
    setExpandedSections((prev) => ({
      ...prev,
      [matchKey]: !prev[matchKey],
    }));
  }

  return (
    <section
      aria-label="Drug label cross-reference results"
      className="mt-10 space-y-8 border-t border-border pt-8"
    >
      {/* 1. Clinical Summary Ledger */}
      <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-serif text-2xl font-medium tracking-tight text-ink">
            Cross-reference dossier
          </h2>
          <p className="mt-1 text-sm text-muted">
            Direct and pharmacological class review across{" "}
            <span className="text-ink">Drug Interactions</span>,{" "}
            <span className="text-ink">Contraindications</span>,{" "}
            <span className="text-ink">Warnings</span>, and{" "}
            <span className="text-ink">Boxed Warning</span> sections.
          </p>
        </div>

        <dl className="flex flex-wrap gap-6 tabular-nums">
          <div>
            <dt className="text-xs text-muted">Pairs analyzed</dt>
            <dd className="text-lg font-semibold text-ink">
              {report.summary.totalPairs}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Mentions found</dt>
            <dd
              className={`text-lg font-semibold ${
                report.summary.pairsWithMentions > 0
                  ? "text-crimson"
                  : "text-ink"
              }`}
            >
              {report.summary.pairsWithMentions}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Boxed warnings</dt>
            <dd
              className={`text-lg font-semibold ${
                report.summary.drugsWithBoxedWarning > 0
                  ? "text-crimson"
                  : "text-ink"
              }`}
            >
              {report.summary.drugsWithBoxedWarning}
            </dd>
          </div>
        </dl>
      </div>

      {/* 2. Missing / Rate-limit notices */}
      {missingDrugs.length > 0 && (
        <div
          role="alert"
          className="rounded-md border border-amber-border bg-amber-highlight/45 px-4 py-3.5 text-sm text-amber-ink"
        >
          <p className="font-medium">
            {report.summary.rateLimited
              ? `${sourceCatalog} rate limit reached`
              : `Some ${sourceAgency} drug ${labelNoun}s could not be retrieved`}
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] text-ink/85">
            {missingDrugs.map((drug) => (
              <li key={drug.normalizedName}>
                <span className="font-medium">{drug.name}:</span>{" "}
                {drug.errorMessage ??
                  `Label not found in the public ${sourceCatalog} catalog.`}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 3. Authentic FDA-inspired Boxed Warning Callouts */}
      {drugsWithBoxed.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-crimson">
              {sourceAgency} Boxed Warnings
            </h3>
            <span className="text-xs text-muted">
              Highest-level safety notice on official label
            </span>
          </div>

          <div className="space-y-4">
            {drugsWithBoxed.map((drug) => (
              <div
                key={`boxed-${drug.normalizedName}`}
                className="border-2 border-ink bg-crimson-soft p-1"
              >
                <div className="border border-crimson/40 bg-surface px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-crimson-border pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-block h-2.5 w-2.5 bg-crimson" />
                      <span className="font-serif text-lg font-semibold text-ink">
                        {drug.name}
                      </span>
                    </div>
                    <span className="text-xs font-medium text-crimson">
                      Boxed Warning — {sourceAgency}
                    </span>
                  </div>
                  {drug.boxedWarningExcerpt && (
                    <p className="mt-3 max-w-[68ch] font-serif text-[15px] leading-[1.65] text-ink/90">
                      {drug.boxedWarningExcerpt}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Pairwise Interaction Analysis */}
      <div className="space-y-5">
        <h3 className="text-sm font-semibold text-ink">
          Pairwise label analysis
        </h3>

        <div className="space-y-5">
          {report.pairs.map((pair) => (
            <article
              key={pair.pairId}
              className={`rounded-md border bg-surface ${
                pair.matchType === "direct" || pair.matchType === "both"
                  ? "border-crimson-border"
                  : pair.matchType === "class"
                    ? "border-amber-border"
                    : "border-border"
              }`}
            >
              <header className="flex flex-col gap-2 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h4 className="font-serif text-xl font-medium text-ink">
                    {pair.drugA.name}{" "}
                    <span className="font-sans text-sm font-normal text-muted">
                      +
                    </span>{" "}
                    {pair.drugB.name}
                  </h4>
                  <p className="mt-0.5 text-xs text-muted tabular-nums">
                    {isBr
                      ? "ANVISA official bula cross-reference"
                      : `RxCUI ${pair.drugA.rxcui || "—"} and ${pair.drugB.rxcui || "—"}`}
                  </p>
                </div>

                <PairStatusBadge pair={pair} isBr={isBr} />
              </header>

              <div className="px-5 py-4">
                {pair.matches.length > 0 ? (
                  <div className="divide-y divide-border/80">
                    {pair.matches.map((match, idx) => {
                      const matchKey = `${report.checkedAt}-${pair.pairId}-${match.matchType}-${idx}`;
                      const isExpanded = Boolean(expandedSections[matchKey]);

                      return (
                        <div
                          key={matchKey}
                          className={idx === 0 ? "pb-4" : "py-4 last:pb-0"}
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-xs px-1.5 py-0.5 text-[11px] font-medium ${
                                  match.matchType === "direct"
                                    ? "bg-crimson-soft text-crimson"
                                    : "bg-amber-highlight/80 text-amber-ink"
                                }`}
                              >
                                {match.matchType === "direct" ? "Direct" : "Class"}
                              </span>

                              {match.matchType === "direct" ? (
                                <span className="font-medium text-ink">
                                  In{" "}
                                  <span className="text-accent">
                                    {match.sourceDrugName}
                                  </span>{" "}
                                  label mentioning{" "}
                                  <span className="text-amber-ink">
                                    {match.targetDrugName}
                                  </span>
                                </span>
                              ) : (
                                <span className="font-medium text-ink">
                                  <span className="text-accent">
                                    {match.sourceDrugName}
                                  </span>{" "}
                                  label mentions{" "}
                                  <span className="text-amber-ink">
                                    {match.primaryMatchedTerm}
                                  </span>{" "}
                                  <span className="font-normal text-muted">
                                    (class of {match.targetDrugName}
                                    {match.matchedClass &&
                                    match.matchedClass.toLowerCase() !==
                                      match.primaryMatchedTerm.toLowerCase()
                                      ? `: ${match.matchedClass}`
                                      : ""}
                                    )
                                  </span>
                                </span>
                              )}
                            </div>

                            <span className="rounded-sm bg-paper px-2 py-0.5 text-muted">
                              Section: {match.sectionLabel}
                            </span>
                          </div>

                          {isExpanded ? (
                            <div className="max-h-72 overflow-y-auto rounded-sm border border-border bg-paper/60 px-4 py-3">
                              <p className="max-w-[68ch] font-serif text-[15px] leading-[1.68] text-ink/90">
                                <HighlightedExcerpt
                                  text={match.fullSectionText}
                                  terms={match.matchedTerms}
                                />
                              </p>
                            </div>
                          ) : (
                            <blockquote className="max-w-[68ch] border-l-2 border-amber-border pl-4 font-serif text-[15.5px] leading-[1.68] text-ink/90">
                              <HighlightedExcerpt
                                text={match.excerpt}
                                terms={match.matchedTerms}
                              />
                            </blockquote>
                          )}

                          <div className="mt-2.5 flex flex-wrap items-center gap-4 text-xs">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleSection(matchKey)}
                              className="font-medium text-accent underline decoration-accent/35 underline-offset-2 transition-colors hover:decoration-accent"
                            >
                              {isExpanded
                                ? "Collapse section"
                                : "Show full section"}
                            </button>

                            {isExpanded && match.sourceDailyMedUrl && (
                              <a
                                href={match.sourceDailyMedUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-muted underline decoration-border-strong underline-offset-2 transition-colors hover:text-ink"
                              >
                                {isBr
                                  ? "View full ANVISA bula on Prescri ↗"
                                  : "View full FDA label on DailyMed ↗"}
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : pair.status === "incomplete_data" ? (
                  <p className="max-w-[68ch] text-sm leading-relaxed text-muted">
                    Could not complete cross-checking for this pair because the{" "}
                    {sourceAgency} {labelNoun} for{" "}
                    <span className="font-medium text-ink">
                      {pair.missingLabels.join(" and ")}
                    </span>{" "}
                    is currently unavailable in {sourceCatalog}.
                  </p>
                ) : (
                  <p className="max-w-[68ch] text-sm leading-relaxed text-muted">
                    No direct or pharmacological class-level mention between{" "}
                    <span className="font-medium text-ink">
                      {pair.drugA.name}
                    </span>{" "}
                    and{" "}
                    <span className="font-medium text-ink">
                      {pair.drugB.name}
                    </span>{" "}
                    was found in the reviewed {sourceCatalog} {labelNoun}{" "}
                    sections. Absence of a {labelNoun} mention does not
                    guarantee clinical safety.
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>

      {/* 5. Official Source Attribution Table */}
      <footer className="border-t border-border pt-6">
        <h3 className="text-xs font-semibold text-muted">
          Official sources queried for this check
        </h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted">
                <th className="py-2 pr-4 font-medium">
                  {isBr ? "Medication (ANVISA)" : "Ingredient (RxNorm)"}
                </th>
                <th className="py-2 pr-4 font-medium">
                  {isBr ? "Slug" : "RxCUI"}
                </th>
                <th className="py-2 pr-4 font-medium">
                  {isBr ? "Active ingredient" : "openFDA generic name"}
                </th>
                <th className="py-2 pr-4 font-medium">
                  {isBr ? "Pharmacologic class" : "Pharmacologic class (EPC)"}
                </th>
                <th className="py-2 pr-4 font-medium">
                  {isBr ? "Bula updated" : "Label effective date"}
                </th>
                <th className="py-2 font-medium">
                  {isBr ? "Official Bula" : "Official Label"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 text-ink/90">
              {report.drugs.map((drug) => (
                <tr key={`meta-${drug.normalizedName}`}>
                  <td className="py-2 pr-4 font-medium">{drug.name}</td>
                  <td className="py-2 pr-4 tabular-nums text-muted">
                    {isBr ? drug.slug || "—" : drug.rxcui || "—"}
                  </td>
                  <td className="py-2 pr-4">
                    {drug.foundInOpenFda
                      ? drug.genericNames.slice(0, 2).join(", ") || "Available"
                      : "Not found"}
                  </td>
                  <td className="py-2 pr-4 text-muted">
                    {drug.pharmClasses.length > 0
                      ? drug.pharmClasses.join(", ")
                      : "—"}
                  </td>
                  <td className="py-2 pr-4 tabular-nums text-muted">
                    {formatEffectiveDate(drug.effectiveTime) ?? "—"}
                  </td>
                  <td className="py-2 whitespace-nowrap">
                    {drug.dailyMedUrl ? (
                      <a
                        href={drug.dailyMedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
                      >
                        {isBr ? "Prescri ↗" : "DailyMed ↗"}
                      </a>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </footer>
    </section>
  );
}
