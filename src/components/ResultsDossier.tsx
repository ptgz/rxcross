"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { translations, type TranslationDictionary } from "@/lib/i18n";
import { buildShareUrl } from "@/lib/share-url";
import { sanitizeExternalUrl } from "@/lib/url";
import type {
  CheckInteractionsResponse,
  ExcerptMatchType,
  LabelExcerptMatch,
  PairInteractionResult,
  Region,
} from "@/lib/types";
import { HighlightedExcerpt } from "./HighlightedExcerpt";

type TierFilter = "all" | ExcerptMatchType;

interface ResultsDossierProps {
  report: CheckInteractionsResponse;
  onRegionFallback?: (targetRegion: Region) => void;
  isSwitchingRegion?: boolean;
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

function sanitizeFilenamePart(value: string): string {
  return value
    .replace(/[/\\?%*:|"<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveFullSectionText(
  sectionTexts: Record<string, string> | undefined,
  sectionTextKey: string | undefined,
  fullSectionText: string | undefined,
  fallbackExcerpt: string
): string {
  if (sectionTextKey && sectionTexts?.[sectionTextKey]) {
    return sectionTexts[sectionTextKey];
  }
  return fullSectionText || fallbackExcerpt;
}

function buildPdfExportTitle(
  drugs: CheckInteractionsResponse["drugs"]
): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const dateStr = `${yyyy}-${mm}-${dd}`;

  const cleanNames = drugs
    .map((drug) => sanitizeFilenamePart(drug.name))
    .filter(Boolean);

  if (cleanNames.length === 0) {
    return `RxCross — ${dateStr}`;
  }

  const maxDrugsLength = 80;
  let drugsLabel = cleanNames.join(" + ");
  if (drugsLabel.length > maxDrugsLength) {
    drugsLabel = drugsLabel
      .slice(0, maxDrugsLength)
      .replace(/[\s+]+$/, "")
      .trim();
    if (!drugsLabel) {
      drugsLabel = cleanNames[0].slice(0, maxDrugsLength).trim();
    }
    drugsLabel = `${drugsLabel}…`;
  }

  return sanitizeFilenamePart(`RxCross — ${drugsLabel} — ${dateStr}`);
}

function PairStatusBadge({
  pair,
  t,
}: {
  pair: PairInteractionResult;
  t: TranslationDictionary["results"];
}) {
  if (pair.status === "mention_found") {
    const hasDirect = pair.matches.some((m) => m.matchType === "direct");
    const hasTherapeuticDuplication = pair.matches.some(
      (m) => m.isTherapeuticDuplication
    );
    const hasClass = pair.matches.some(
      (m) => m.matchType === "class" && !m.isTherapeuticDuplication
    );
    const hasSharedRisk = pair.matches.some(
      (m) => m.matchType === "shared_risk"
    );
    const hasCrossSensitivity = pair.matches.some(
      (m) => m.matchType === "cross_sensitivity"
    );

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {hasDirect && (
          <span className="print-color-exact inline-flex items-center gap-1.5 rounded-sm border border-crimson-border bg-crimson-soft px-2.5 py-0.5 text-xs font-medium text-crimson">
            <span className="h-1.5 w-1.5 rounded-full bg-crimson" />
            {t.badges.directMention}
          </span>
        )}
        {hasTherapeuticDuplication && (
          <span className="print-color-exact inline-flex items-center gap-1.5 rounded-sm border border-amber-border bg-amber-highlight/80 px-2.5 py-0.5 text-xs font-medium text-amber-ink">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-ink" />
            {t.badges.therapeuticDuplication}
          </span>
        )}
        {hasClass && (
          <span className="print-color-exact inline-flex items-center gap-1.5 rounded-sm border border-amber-border bg-amber-highlight/70 px-2.5 py-0.5 text-xs font-medium text-amber-ink">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-ink" />
            {t.badges.classMention}
          </span>
        )}
        {hasSharedRisk && (
          <span className="print-color-exact inline-flex items-center gap-1.5 rounded-sm border border-orange-300/90 bg-orange-50 px-2.5 py-0.5 text-xs font-medium text-orange-900">
            <span className="h-1.5 w-1.5 rounded-full bg-orange-600" />
            {t.badges.sharedRisk}
          </span>
        )}
        {hasCrossSensitivity && (
          <span className="print-color-exact inline-flex items-center gap-1.5 rounded-sm border border-slate-300/90 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
            <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
            {t.badges.crossSensitivity}
          </span>
        )}
      </div>
    );
  }

  if (pair.status === "incomplete_data") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-amber-border bg-amber-highlight/45 px-2.5 py-0.5 text-xs font-medium text-amber-ink">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-ink" />
        {t.badges.incompleteData}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-paper px-2.5 py-0.5 text-xs font-medium text-muted">
      <span className="h-1.5 w-1.5 rounded-full bg-muted/60" />
      {t.badges.noMention}
    </span>
  );
}

export function ResultsDossier({
  report,
  onRegionFallback,
  isSwitchingRegion = false,
}: ResultsDossierProps) {
  const [expandedSections, setExpandedSections] = useState<
    Record<string, boolean>
  >({});
  const [expandedSharedRisks, setExpandedSharedRisks] = useState<
    Record<string, boolean>
  >({});
  const [activeFilter, setActiveFilter] = useState<TierFilter>("all");
  const [isPrinting, setIsPrinting] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const printRestoreCleanupRef = useRef<(() => void) | null>(null);

  const region: Region = report.region === "br" ? "br" : "us";
  const isBr = region === "br";
  const oppositeRegion: Region = isBr ? "us" : "br";
  const t = translations[region].results;
  const locale = translations[region].lang;

  const generatedAtLabel = (() => {
    const parsed = report.checkedAt ? new Date(report.checkedAt) : new Date();
    const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  })();

  const shareUrl =
    typeof window !== "undefined"
      ? buildShareUrl(region, report.drugs, window.location.href)
      : "";

  const drugsWithBoxed = report.drugs.filter((d) => d.hasBoxedWarning);
  const missingDrugs = report.drugs.filter((d) => !d.foundInOpenFda);

  const filterOptions: Array<{
    id: TierFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: t.filters.all, count: report.pairs.length },
    {
      id: "direct",
      label: t.filters.direct,
      count: report.pairs.filter((p) =>
        p.matches.some((m) => m.matchType === "direct")
      ).length,
    },
    {
      id: "class",
      label: t.filters.class,
      count: report.pairs.filter((p) =>
        p.matches.some((m) => m.matchType === "class")
      ).length,
    },
    {
      id: "shared_risk",
      label: t.filters.shared_risk,
      count: report.pairs.filter((p) =>
        p.matches.some((m) => m.matchType === "shared_risk")
      ).length,
    },
    {
      id: "cross_sensitivity",
      label: t.filters.cross_sensitivity,
      count: report.pairs.filter((p) =>
        p.matches.some((m) => m.matchType === "cross_sensitivity")
      ).length,
    },
  ];
  const effectiveFilter: TierFilter = isPrinting ? "all" : activeFilter;
  const visibleFilterOptions = filterOptions.filter(
    (opt) => opt.id === "all" || opt.count > 0
  );
  const filteredPairs =
    effectiveFilter === "all"
      ? report.pairs
      : report.pairs.filter((pair) =>
          pair.matches.some((m) => m.matchType === effectiveFilter)
        );

  useEffect(() => {
    const handleBeforePrint = () => {
      flushSync(() => {
        setIsPrinting(true);
      });
    };
    const handleAfterPrint = () => {
      setIsPrinting(false);
    };
    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      if (printRestoreCleanupRef.current) {
        printRestoreCleanupRef.current();
      }
    };
  }, []);

  function handleExportPdf() {
    if (printRestoreCleanupRef.current) {
      printRestoreCleanupRef.current();
    }

    const previousTitle = document.title;
    const exportTitle = buildPdfExportTitle(report.drugs);
    document.title = exportTitle;

    let restored = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const restoreTitle = () => {
      if (restored) return;
      restored = true;
      window.removeEventListener("afterprint", restoreTitle);
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      document.title = previousTitle;
      setIsPrinting(false);
      if (printRestoreCleanupRef.current === restoreTitle) {
        printRestoreCleanupRef.current = null;
      }
    };

    window.addEventListener("afterprint", restoreTitle, { once: true });
    fallbackTimer = setTimeout(restoreTitle, 60_000);
    printRestoreCleanupRef.current = restoreTitle;

    flushSync(() => {
      setIsPrinting(true);
    });

    try {
      window.print();
    } catch {
      restoreTitle();
    }
  }

  async function handleCopyLink() {
    const shareUrl = buildShareUrl(region, report.drugs, window.location.href);
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = shareUrl;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }

    setCopiedLink(true);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedLink(false);
    }, 2000);
  }

  function toggleSection(matchKey: string) {
    setExpandedSections((prev) => ({
      ...prev,
      [matchKey]: !prev[matchKey],
    }));
  }

  function toggleSharedRisks(pairKey: string) {
    setExpandedSharedRisks((prev) => ({
      ...prev,
      [pairKey]: !prev[pairKey],
    }));
  }

  function renderMatchItem(
    pairId: string,
    match: LabelExcerptMatch,
    idx: number
  ) {
    const matchKey = `${report.checkedAt}-${pairId}-${match.matchType}-${idx}`;
    const isExpanded = Boolean(expandedSections[matchKey]);

    if (match.isTherapeuticDuplication) {
      return (
        <div
          key={matchKey}
          className={`print-card ${idx === 0 ? "pb-4 last:pb-0" : "py-4 last:pb-0"}`}
        >
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="print-color-exact rounded-xs border border-amber-border bg-amber-highlight/80 px-1.5 py-0.5 text-[11px] font-medium text-amber-ink">
              {t.badges.therapeuticDuplicationTag}
            </span>
            {match.matchedClass && (
              <span className="rounded-xs border border-border bg-paper px-1.5 py-0.5 text-[11px] font-medium text-muted">
                {match.matchedClass}
              </span>
            )}
            <span className="font-semibold text-ink">
              <span className="text-accent">{match.sourceDrugName}</span>{" "}
              <span className="font-normal text-muted">+</span>{" "}
              <span className="text-accent">{match.targetDrugName}</span>
            </span>
          </div>

          <p className="max-w-[68ch] border-l-2 border-amber-border pl-4 text-sm leading-relaxed text-ink/90">
            {match.excerpt}
          </p>
        </div>
      );
    }

    if (match.matchType === "shared_risk" && match.sharedRiskEvidence) {
      const evidenceList = [
        {
          side: "A",
          item: match.sharedRiskEvidence.drugA,
        },
        {
          side: "B",
          item: match.sharedRiskEvidence.drugB,
        },
      ];
      const anySideExpanded = evidenceList.some(({ side }) =>
        Boolean(expandedSections[`${matchKey}-${side}`])
      );

      return (
        <div
          key={matchKey}
          className={`${anySideExpanded ? "print-allow-break" : "print-card"} ${idx === 0 ? "pb-4 last:pb-0" : "py-4 last:pb-0"}`}
        >
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="print-color-exact rounded-xs border border-orange-300/90 bg-orange-50 px-1.5 py-0.5 text-[11px] font-medium text-orange-900">
              {t.badges.sharedRiskTag}
            </span>
            {match.riskCategory && (
              <span className="rounded-xs border border-border bg-paper px-1.5 py-0.5 text-[11px] font-medium text-muted">
                {t.sharedRiskCategories[match.riskCategory]}
              </span>
            )}
            <span className="font-semibold text-ink">{match.riskLabel}</span>
          </div>

          <p className="mb-3 max-w-[68ch] text-xs leading-relaxed text-orange-950/80">
            {t.sharedRiskNote}
          </p>

          <div className="grid gap-3 md:grid-cols-2 print:grid-cols-2">
            {evidenceList.map(({ side, item }) => {
              const sideKey = `${matchKey}-${side}`;
              const sideExpanded = Boolean(expandedSections[sideKey]);

              return (
                <div
                  key={sideKey}
                  className={`${sideExpanded ? "print-allow-break" : "print-card"} rounded-sm border border-orange-200/90 bg-paper/50 p-3.5 print:bg-white`}
                >
                  <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-semibold text-accent">
                      {item.drugName}
                    </span>
                    <span className="rounded-xs border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted">
                      {t.sections[item.section] ?? item.sectionLabel}
                    </span>
                  </div>

                  {sideExpanded ? (
                    <div className="max-h-64 overflow-y-auto rounded-sm border border-border bg-surface px-3 py-2.5 print:max-h-none print:overflow-visible">
                      <p className="font-serif text-[14.5px] leading-[1.65] text-ink/90">
                        <HighlightedExcerpt
                          text={resolveFullSectionText(
                            report.sectionTexts,
                            item.sectionTextKey,
                            item.fullSectionText,
                            item.excerpt
                          )}
                          terms={item.matchedTerms}
                        />
                      </p>
                    </div>
                  ) : (
                    <blockquote className="border-l-2 border-orange-300 pl-3 font-serif text-[14.5px] leading-[1.65] text-ink/90">
                      <HighlightedExcerpt
                        text={item.excerpt}
                        terms={item.matchedTerms}
                      />
                    </blockquote>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs print:hidden">
                    <button
                      type="button"
                      aria-expanded={sideExpanded}
                      onClick={() => toggleSection(sideKey)}
                      className="font-medium text-accent underline decoration-accent/35 underline-offset-2 transition-colors hover:decoration-accent"
                    >
                      {sideExpanded ? t.collapseSection : t.showFullSection}
                    </button>

                    {sideExpanded && sanitizeExternalUrl(item.dailyMedUrl) && (
                      <a
                        href={sanitizeExternalUrl(item.dailyMedUrl)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-muted underline decoration-border-strong underline-offset-2 transition-colors hover:text-ink"
                      >
                        {t.viewOfficialLabel}
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    if (match.matchType === "shared_risk") {
      return (
        <div
          key={matchKey}
          className={`print-card ${idx === 0 ? "pb-4 last:pb-0" : "py-4 last:pb-0"}`}
        >
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="print-color-exact rounded-xs border border-orange-300/90 bg-orange-50 px-1.5 py-0.5 text-[11px] font-medium text-orange-900">
              {t.badges.sharedRiskTag}
            </span>
            {match.riskCategory && (
              <span className="rounded-xs border border-border bg-paper px-1.5 py-0.5 text-[11px] font-medium text-muted">
                {t.sharedRiskCategories[match.riskCategory]}
              </span>
            )}
            <span className="font-semibold text-ink">
              {match.riskLabel ?? match.primaryMatchedTerm}
            </span>
            <span className="rounded-xs border border-border bg-paper px-1.5 py-0.5 text-[11px] font-medium text-muted">
              {t.sections[match.section] ?? match.sectionLabel}
            </span>
          </div>

          <p className="mb-2.5 max-w-[68ch] text-xs leading-relaxed text-orange-950/80">
            {t.sharedRiskNote}
          </p>

          <blockquote className="max-w-[68ch] border-l-2 border-orange-300 pl-4 font-serif text-[15px] leading-[1.68] text-ink/90">
            <HighlightedExcerpt
              text={match.excerpt}
              terms={match.matchedTerms}
            />
          </blockquote>
        </div>
      );
    }

    return (
      <div
        key={matchKey}
        className={`${isExpanded ? "print-allow-break" : "print-card"} ${idx === 0 ? "pb-4 last:pb-0" : "py-4 last:pb-0"}`}
      >
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`print-color-exact rounded-xs px-1.5 py-0.5 text-[11px] font-medium ${
                match.matchType === "direct"
                  ? "bg-crimson-soft text-crimson"
                  : match.matchType === "class"
                    ? "bg-amber-highlight/80 text-amber-ink"
                    : "border border-slate-300/80 bg-slate-100 text-slate-700"
              }`}
            >
              {match.matchType === "direct"
                ? t.badges.directTag
                : match.matchType === "class"
                  ? t.badges.classTag
                  : t.badges.crossSensitivityTag}
            </span>

            <span className="rounded-xs border border-border bg-paper px-1.5 py-0.5 text-[11px] font-medium text-muted">
              {t.sections[match.section] ?? match.sectionLabel}
            </span>
          </div>

          {!match.matchedClass ? (
            <span className="font-medium text-ink">
              {t.directMatchIn}{" "}
              <span className="text-accent">{match.sourceDrugName}</span>{" "}
              {t.directMatchLabelMentioning}{" "}
              <span
                className={
                  match.matchType === "cross_sensitivity"
                    ? "text-slate-700"
                    : "text-amber-ink"
                }
              >
                {match.targetDrugName}
              </span>
            </span>
          ) : (
            <span className="font-medium text-ink">
              <span className="text-accent">{match.sourceDrugName}</span>{" "}
              {t.classMatchLabelMentions}{" "}
              <span
                className={
                  match.matchType === "cross_sensitivity"
                    ? "text-slate-700"
                    : "text-amber-ink"
                }
              >
                {match.primaryMatchedTerm}
              </span>{" "}
              <span className="font-normal text-muted">
                {t.classMatchClassOf(
                  match.targetDrugName,
                  match.matchedClass &&
                    match.matchedClass.toLowerCase() !==
                      match.primaryMatchedTerm.toLowerCase()
                    ? match.matchedClass
                    : undefined
                )}
              </span>
            </span>
          )}
        </div>

        {match.matchType === "cross_sensitivity" && (
          <p className="mb-2.5 max-w-[68ch] text-xs leading-relaxed text-slate-600">
            {t.crossSensitivityNote}
          </p>
        )}

        {isExpanded ? (
          <div className="max-h-72 overflow-y-auto rounded-sm border border-border bg-paper/60 px-4 py-3 print:max-h-none print:overflow-visible print:bg-white">
            <p className="max-w-[68ch] font-serif text-[15px] leading-[1.68] text-ink/90">
              <HighlightedExcerpt
                text={resolveFullSectionText(
                  report.sectionTexts,
                  match.sectionTextKey,
                  match.fullSectionText,
                  match.excerpt
                )}
                terms={match.matchedTerms}
              />
            </p>
          </div>
        ) : (
          <blockquote
            className={`max-w-[68ch] border-l-2 pl-4 font-serif text-[15.5px] leading-[1.68] text-ink/90 ${
              match.matchType === "cross_sensitivity"
                ? "border-slate-300"
                : "border-amber-border"
            }`}
          >
            <HighlightedExcerpt
              text={match.excerpt}
              terms={match.matchedTerms}
            />
          </blockquote>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => toggleSection(matchKey)}
            className="font-medium text-accent underline decoration-accent/35 underline-offset-2 transition-colors hover:decoration-accent print:hidden"
          >
            {isExpanded ? t.collapseSection : t.showFullSection}
          </button>

          {match.additionalMentions && match.additionalMentions > 0 ? (
            <span className="rounded-xs border border-border bg-paper px-1.5 py-0.5 text-[11px] text-muted">
              {t.additionalMentionsInSection(match.additionalMentions)}
            </span>
          ) : null}

          {isExpanded && sanitizeExternalUrl(match.sourceDailyMedUrl) && (
            <a
              href={sanitizeExternalUrl(match.sourceDailyMedUrl)!}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted underline decoration-border-strong underline-offset-2 transition-colors hover:text-ink print:hidden"
            >
              {t.viewOfficialLabel}
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <section
      aria-label={t.ariaLabel}
      className="mt-10 space-y-8 border-t border-border pt-8 print:mt-3 print:space-y-4 print:border-t-0 print:pt-0"
    >
      {/* Print-only clinical handout metadata header */}
      <div className="hidden border-b border-border pb-2.5 print:block">
        <div className="flex items-baseline justify-between gap-4">
          <div className="flex items-baseline gap-2">
            <span className="font-serif text-lg font-semibold tracking-tight text-ink">
              RxCross
            </span>
            <span className="print-color-exact rounded-xs border border-border-strong bg-paper px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink">
              {isBr ? "BR (ANVISA)" : "US (FDA)"}
            </span>
          </div>
          <p className="text-[11px] text-muted">
            {t.printSubtitle} {generatedAtLabel}
          </p>
        </div>
        {shareUrl && (
          <p className="mt-1 break-all text-[10px] text-muted">{shareUrl}</p>
        )}
      </div>

      {/* 1. Clinical Summary Ledger & Tier Filter Bar */}
      <div>
        <div className="flex flex-col gap-6 border-b border-border pb-6 lg:flex-row lg:items-end lg:justify-between print:flex-row print:items-end print:justify-between print:pb-3">
        <div className="min-w-0 max-w-xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif text-2xl font-medium tracking-tight text-ink">
              {t.dossierTitle}
            </h2>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors print:hidden ${
                  copiedLink
                    ? "border-accent/40 bg-accent-soft text-accent"
                    : "border-border bg-paper text-muted hover:border-border-strong hover:text-ink"
                }`}
              >
                {copiedLink ? (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    fill="none"
                    className="h-3.5 w-3.5"
                  >
                    <path
                      d="M3.5 8.5 6.5 11.5 12.5 4.5"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    fill="none"
                    className="h-3.5 w-3.5"
                  >
                    <path
                      d="M6.75 9.25 9.25 6.75M5.5 10.5l-1.25 1.25a2.121 2.121 0 1 1-3-3L2.5 7.5m8-2 1.25-1.25a2.121 2.121 0 1 1 3 3L13.5 8.5"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
                <span>{copiedLink ? t.linkCopied : t.copyLink}</span>
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-paper px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:border-border-strong hover:text-ink print:hidden"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  fill="none"
                  className="h-3.5 w-3.5"
                >
                  <path
                    d="M4.5 5.5V2.75h7V5.5M4.5 11.5H3a1.25 1.25 0 0 1-1.25-1.25v-3.5A1.25 1.25 0 0 1 3 5.5h10a1.25 1.25 0 0 1 1.25 1.25v3.5A1.25 1.25 0 0 1 13 11.5h-1.5M4.5 9.25h7v4h-7v-4Z"
                    stroke="currentColor"
                    strokeWidth="1.35"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>{t.exportPdf}</span>
              </button>
            </div>
          </div>
          <p className="mt-1 text-sm text-muted">
            {t.dossierDescriptionBefore}{" "}
            <span className="text-ink">{t.sections.drug_interactions}</span>,{" "}
            <span className="text-ink">{t.sections.contraindications}</span>,{" "}
            <span className="text-ink">{t.sections.warnings}</span>,{" "}
            {isBr ? "e" : "and"}{" "}
            <span className="text-ink">{t.sections.boxed_warning}</span>
            {isBr ? "." : ` ${t.dossierDescriptionAfter}`}
          </p>
        </div>

        <dl className="flex shrink-0 flex-wrap items-start gap-x-6 gap-y-3 tabular-nums sm:flex-nowrap">
          <div>
            <dt className="whitespace-nowrap text-xs text-muted">
              {t.pairsAnalyzed}
            </dt>
            <dd className="text-lg font-semibold text-ink">
              {report.summary.totalPairs}
            </dd>
          </div>
          <div>
            <dt className="whitespace-nowrap text-xs text-muted">
              {t.mentionsFound}
            </dt>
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
            <dt className="whitespace-nowrap text-xs text-muted">
              {t.boxedWarnings}
            </dt>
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

        {/* Compact Tier Filter Pill Bar */}
        {report.pairs.length > 0 && (
          <div
            role="group"
            aria-label={t.filters.ariaLabel}
            className="mt-4 flex flex-wrap items-center gap-2 print:hidden"
          >
            {visibleFilterOptions.map((option) => {
              const isActive = activeFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setActiveFilter(option.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    isActive
                      ? "border-ink bg-ink text-surface"
                      : "border-border bg-surface text-muted hover:border-border-strong hover:bg-paper hover:text-ink"
                  }`}
                >
                  <span>{option.label}</span>
                  <span
                    className={`tabular-nums ${
                      isActive ? "text-surface/80" : "text-muted/80"
                    }`}
                  >
                    ({option.count})
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Missing / Rate-limit notices */}
      {missingDrugs.length > 0 && (
        <div
          role="alert"
          className="rounded-md border border-amber-border bg-amber-highlight/45 px-4 py-3.5 text-sm text-amber-ink"
        >
          <p className="font-medium">
            {report.summary.rateLimited
              ? t.rateLimitTitle
              : t.missingLabelsTitle}
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] text-ink/85">
            {missingDrugs.map((drug) => {
              const reason = drug.errorCode
                ? t.missingLabelReasons[drug.errorCode] ?? t.missingLabelFallback
                : isBr
                  ? t.missingLabelFallback
                  : drug.errorMessage ?? t.missingLabelFallback;
              return (
                <li key={drug.normalizedName}>
                  <span className="font-medium">{drug.name}:</span> {reason}
                </li>
              );
            })}
          </ul>
          {onRegionFallback && (
            <div className="mt-3 print:hidden">
              <button
                type="button"
                disabled={isSwitchingRegion}
                onClick={() => onRegionFallback(oppositeRegion)}
                className="inline-flex items-center gap-1.5 rounded-sm border border-amber-border bg-surface px-3 py-1.5 text-xs font-medium text-amber-ink transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSwitchingRegion ? (
                  <>
                    <span className="h-3 w-3 animate-spin rounded-full border-2 border-amber-ink/30 border-t-amber-ink" />
                    <span>{t.regionFallbackLoading}</span>
                  </>
                ) : (
                  <span>{t.regionFallbackButton}</span>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3. Authentic FDA-inspired Boxed Warning Callouts */}
      {drugsWithBoxed.length > 0 && (
        <div className="space-y-4">
          <div className="print-keep-with-next flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-crimson">
              {t.boxedWarningsHeading}
            </h3>
            <span className="text-xs text-muted">
              {t.boxedWarningsSubtitle}
            </span>
          </div>

          <div className="space-y-4">
            {drugsWithBoxed.map((drug) => (
              <div
                key={`boxed-${drug.normalizedName}`}
                className="print-card print-color-exact border-2 border-ink bg-crimson-soft p-1"
              >
                <div className="border border-crimson/40 bg-surface px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-crimson-border pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="print-color-exact inline-block h-2.5 w-2.5 bg-crimson" />
                      <span className="font-serif text-lg font-semibold text-ink">
                        {drug.name}
                      </span>
                    </div>
                    <span className="print-color-exact text-xs font-medium text-crimson">
                      {t.boxedWarningCardBadge}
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
        <h3 className="print-keep-with-next text-sm font-semibold text-ink">
          {t.pairwiseHeading}
        </h3>

        {report.summary.totalPairs > 0 &&
          report.summary.pairsWithMentions === 0 &&
          report.pairs.some((pair) => pair.status === "no_mention_found") && (
          <div
            role="status"
            className="print-card rounded-md border border-border bg-paper/70 px-4 py-3 text-sm text-ink print:bg-white"
          >
            <p className="font-medium">{t.zeroMentionsSummaryTitle}</p>
            <p className="mt-1 max-w-[68ch] text-[13px] leading-relaxed text-muted print:text-ink">
              {t.zeroMentionsSummaryBody}
            </p>
          </div>
        )}

        <div className="space-y-5">
          {filteredPairs.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-paper/60 px-5 py-4 text-sm text-muted print:hidden">
              <p>{t.filters.emptyMessage}</p>
              <button
                type="button"
                onClick={() => setActiveFilter("all")}
                className="rounded-sm border border-border bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-border-strong hover:bg-paper"
              >
                {t.filters.showAll}
              </button>
            </div>
          ) : (
            filteredPairs.map((pair) => {
              const visibleMatches =
                effectiveFilter === "all"
                  ? pair.matches
                  : pair.matches.filter((m) => m.matchType === effectiveFilter);

              return (
                <article
                  key={pair.pairId}
                  className={`rounded-md border bg-surface ${
                    visibleMatches.length === 0 ? "print-card" : ""
                  } ${
                    pair.matchType === "direct" || pair.matchType === "both"
                      ? "border-crimson-border"
                      : pair.matchType === "class"
                        ? "border-amber-border"
                        : pair.matchType === "shared_risk"
                          ? "border-orange-300/80"
                          : pair.matchType === "cross_sensitivity"
                            ? "border-slate-300/80"
                            : "border-border"
                  }`}
                >
                  <header className="print-keep-with-next flex flex-col gap-2 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between print:flex-row print:items-center print:justify-between">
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
                          ? t.pairSubtitleBr
                          : t.pairSubtitleUs(
                              pair.drugA.rxcui || "—",
                              pair.drugB.rxcui || "—"
                            )}
                      </p>
                    </div>

                    <PairStatusBadge pair={pair} t={t} />
                  </header>

                  <div className="px-5 py-4">
                    {visibleMatches.length > 0 ? (
                      (() => {
                        const hasPrimaryDirectOrClass = visibleMatches.some(
                          (m) =>
                            m.matchType === "direct" || m.matchType === "class"
                        );
                        const primaryMatches = hasPrimaryDirectOrClass
                          ? visibleMatches.filter(
                              (m) => m.matchType !== "shared_risk"
                            )
                          : visibleMatches;
                        const collapsedSharedRisks = hasPrimaryDirectOrClass
                          ? visibleMatches.filter(
                              (m) => m.matchType === "shared_risk"
                            )
                          : [];
                        const sharedRiskToggleKey = `${report.checkedAt}-${pair.pairId}-shared-risks`;
                        const areSharedRisksOpen = Boolean(
                          expandedSharedRisks[sharedRiskToggleKey]
                        );

                        return (
                          <div>
                            <div className="divide-y divide-border/80">
                              {primaryMatches.map((match, idx) =>
                                renderMatchItem(pair.pairId, match, idx)
                              )}
                            </div>

                            {collapsedSharedRisks.length > 0 && (
                              <div className="mt-4 border-t border-border/80 pt-3">
                                <button
                                  type="button"
                                  aria-expanded={areSharedRisksOpen}
                                  onClick={() =>
                                    toggleSharedRisks(sharedRiskToggleKey)
                                  }
                                  className="inline-flex items-center gap-2 rounded-sm border border-orange-200/90 bg-orange-50/60 px-2.5 py-1 text-xs font-medium text-orange-900 transition-colors hover:border-orange-300 hover:bg-orange-50 print:hidden"
                                >
                                  <svg
                                    aria-hidden="true"
                                    viewBox="0 0 16 16"
                                    fill="none"
                                    className={`h-3.5 w-3.5 transition-transform ${
                                      areSharedRisksOpen ? "rotate-90" : ""
                                    }`}
                                  >
                                    <path
                                      d="M6 4l4 4-4 4"
                                      stroke="currentColor"
                                      strokeWidth="1.5"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                  </svg>
                                  <span>
                                    {t.additionalSharedRisks(
                                      collapsedSharedRisks.length
                                    )}
                                  </span>
                                </button>

                                <p className="print-keep-with-next hidden text-xs font-semibold text-orange-900 print:block">
                                  {t.additionalSharedRisks(
                                    collapsedSharedRisks.length
                                  )}
                                </p>

                                <div
                                  className={`mt-4 divide-y divide-border/80 print:mt-3 ${
                                    areSharedRisksOpen
                                      ? "block"
                                      : "hidden print:block"
                                  }`}
                                >
                                  {collapsedSharedRisks.map((match, idx) =>
                                    renderMatchItem(
                                      `${pair.pairId}-shared`,
                                      match,
                                      idx
                                    )
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()
                    ) : pair.status === "incomplete_data" ? (
                      <p className="max-w-[68ch] text-sm leading-relaxed text-muted">
                        {t.incompletePairBefore}{" "}
                        <span className="font-medium text-ink">
                          {pair.missingLabels.join(t.joinAnd)}
                        </span>{" "}
                        {t.incompletePairAfter}
                      </p>
                    ) : (
                      <p className="max-w-[68ch] text-sm leading-relaxed text-muted">
                        {t.noMentionBefore}{" "}
                        <span className="font-medium text-ink">
                          {pair.drugA.name}
                        </span>{" "}
                        {t.noMentionBetween}{" "}
                        <span className="font-medium text-ink">
                          {pair.drugB.name}
                        </span>{" "}
                        {t.noMentionAfter}
                      </p>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* 5. Official Source Attribution Table */}
      <footer className="border-t border-border pt-6 print:pt-3">
        <h3 className="print-keep-with-next text-xs font-semibold text-muted">
          {t.sourcesHeading}
        </h3>
        <div className="mt-3 overflow-x-auto print:overflow-visible">
          <table className="print-sources-table w-full border-collapse text-left text-xs print:text-[10px]">
            <thead>
              <tr className="border-b border-border text-muted">
                <th className="py-2 pr-4 font-medium print:py-1.5 print:pr-2">
                  {t.tableHeaders.medication}
                </th>
                <th className="py-2 pr-4 font-medium print:py-1.5 print:pr-2">
                  {t.tableHeaders.identifier}
                </th>
                <th className="py-2 pr-4 font-medium print:py-1.5 print:pr-2">
                  {t.tableHeaders.genericName}
                </th>
                <th className="py-2 pr-4 font-medium print:py-1.5 print:pr-2">
                  {t.tableHeaders.pharmClass}
                </th>
                <th className="py-2 pr-4 font-medium print:py-1.5 print:pr-2">
                  {t.tableHeaders.effectiveDate}
                </th>
                <th className="py-2 font-medium print:py-1.5">
                  {t.tableHeaders.officialLabel}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 text-ink/90">
              {report.drugs.map((drug) => (
                <tr key={`meta-${drug.normalizedName}`} className="print-row">
                  <td className="py-2 pr-4 font-medium print:py-1.5 print:pr-2">
                    {drug.name}
                  </td>
                  <td className="py-2 pr-4 tabular-nums text-muted print:py-1.5 print:pr-2">
                    {isBr ? drug.slug || "—" : drug.rxcui || "—"}
                  </td>
                  <td className="py-2 pr-4 print:py-1.5 print:pr-2">
                    {drug.foundInOpenFda
                      ? drug.genericNames.slice(0, 2).join(", ") || t.available
                      : t.notFound}
                  </td>
                  <td className="py-2 pr-4 text-muted print:py-1.5 print:pr-2">
                    {drug.pharmClasses.length > 0
                      ? drug.pharmClasses.join(", ")
                      : "—"}
                  </td>
                  <td className="py-2 pr-4 tabular-nums text-muted print:py-1.5 print:pr-2">
                    {formatEffectiveDate(drug.effectiveTime) ?? "—"}
                  </td>
                  <td className="py-2 whitespace-nowrap print:py-1.5 print:whitespace-normal">
                    {sanitizeExternalUrl(drug.dailyMedUrl) ? (
                      <a
                        href={sanitizeExternalUrl(drug.dailyMedUrl)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
                      >
                        {t.externalSourceLink}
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
