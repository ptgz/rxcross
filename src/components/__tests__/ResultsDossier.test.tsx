// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckInteractionsResponse } from "@/lib/types";
import { ResultsDossier } from "../ResultsDossier";

function makeTierFilterFixture(): CheckInteractionsResponse {
  return {
    region: "us",
    checkedAt: "2026-12-18T10:00:00.000Z",
    drugs: [
      {
        rxcui: "11289",
        name: "Warfarin",
        normalizedName: "warfarin",
        foundInOpenFda: true,
        genericNames: ["WARFARIN SODIUM"],
        brandNames: ["COUMADIN"],
        pharmClasses: ["Vitamin K Antagonist [EPC]"],
        setId: "set-warfarin",
        dailyMedUrl:
          "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-warfarin",
        hasBoxedWarning: false,
        boxedWarningExcerpt: null,
      },
      {
        rxcui: "5640",
        name: "Ibuprofen",
        normalizedName: "ibuprofen",
        foundInOpenFda: true,
        genericNames: ["IBUPROFEN"],
        brandNames: ["ADVIL"],
        pharmClasses: ["Nonsteroidal Anti-inflammatory Drug [EPC]"],
        setId: "set-ibuprofen",
        dailyMedUrl:
          "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-ibuprofen",
        hasBoxedWarning: false,
        boxedWarningExcerpt: null,
      },
      {
        rxcui: "321988",
        name: "Escitalopram",
        normalizedName: "escitalopram",
        foundInOpenFda: true,
        genericNames: ["ESCITALOPRAM OXALATE"],
        brandNames: ["LEXAPRO"],
        pharmClasses: ["Serotonin Reuptake Inhibitor [EPC]"],
        setId: "set-escitalopram",
        dailyMedUrl:
          "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-escitalopram",
        hasBoxedWarning: false,
        boxedWarningExcerpt: null,
      },
      {
        rxcui: "18631",
        name: "Azithromycin",
        normalizedName: "azithromycin",
        foundInOpenFda: true,
        genericNames: ["AZITHROMYCIN"],
        brandNames: ["ZITHROMAX"],
        pharmClasses: ["Macrolide Antimicrobial [EPC]"],
        setId: "set-azithromycin",
        dailyMedUrl:
          "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-azithromycin",
        hasBoxedWarning: false,
        boxedWarningExcerpt: null,
      },
    ],
    pairs: [
      {
        pairId: "warfarin__ibuprofen",
        drugA: {
          rxcui: "11289",
          name: "Warfarin",
          normalizedName: "warfarin",
        },
        drugB: {
          rxcui: "5640",
          name: "Ibuprofen",
          normalizedName: "ibuprofen",
        },
        status: "mention_found",
        matchType: "direct",
        missingLabels: [],
        matches: [
          {
            sourceDrugName: "Warfarin",
            targetDrugName: "Ibuprofen",
            matchType: "direct",
            primaryMatchedTerm: "ibuprofen",
            section: "drug_interactions",
            sectionCategory: "interaction",
            sectionLabel: "Drug Interactions",
            excerpt: "Concomitant use of ibuprofen increases bleeding risk.",
            fullSectionText:
              "Concomitant use of ibuprofen increases bleeding risk.",
            matchedTerms: ["ibuprofen"],
            sourceDailyMedUrl:
              "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-warfarin",
          },
        ],
      },
      {
        pairId: "escitalopram__azithromycin",
        drugA: {
          rxcui: "321988",
          name: "Escitalopram",
          normalizedName: "escitalopram",
        },
        drugB: {
          rxcui: "18631",
          name: "Azithromycin",
          normalizedName: "azithromycin",
        },
        status: "mention_found",
        matchType: "shared_risk",
        missingLabels: [],
        matches: [
          {
            sourceDrugName: "Escitalopram",
            targetDrugName: "Azithromycin",
            matchType: "shared_risk",
            riskId: "qt_prolongation",
            riskLabel: "QT interval prolongation",
            riskCategory: "pharmacodynamic",
            primaryMatchedTerm: "QT prolongation",
            section: "warnings",
            sectionCategory: "warning",
            sectionLabel: "Warnings & Precautions",
            excerpt: "Both labels warn about QT prolongation.",
            fullSectionText: "Both labels warn about QT prolongation.",
            matchedTerms: ["QT prolongation"],
            sourceDailyMedUrl:
              "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-escitalopram",
          },
        ],
      },
    ],
    summary: {
      totalDrugs: 4,
      totalPairs: 2,
      pairsWithMentions: 2,
      directMentionPairs: 1,
      classMentionPairs: 0,
      sharedRiskPairs: 1,
      crossSensitivityPairs: 0,
      drugsWithBoxedWarning: 0,
      drugsNotFound: 0,
      rateLimited: false,
    },
  };
}

describe("ResultsDossier", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("filters visible pair cards by tier filter pills and resets cleanly when returning to All", () => {
    render(<ResultsDossier report={makeTierFilterFixture()} />);

    const directPill = screen.getByRole("button", { name: /^Direct \(1\)/i });
    const sharedRiskPill = screen.getByRole("button", {
      name: /^Shared risk \(1\)/i,
    });
    const allPill = screen.getByRole("button", { name: /^All \(2\)/i });

    expect(allPill.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(
      screen.getByText(/Concomitant use of/i)
    ).toBeTruthy();
    expect(
      screen.getByText(/Both labels warn about/i)
    ).toBeTruthy();

    // Filter to Direct mentions
    fireEvent.click(directPill);
    expect(directPill.getAttribute("aria-pressed")).toBe("true");
    expect(allPill.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByText(/Concomitant use of/i)).toBeTruthy();
    expect(screen.queryByText(/Both labels warn about/i)).toBeNull();

    // Filter to Shared risks
    fireEvent.click(sharedRiskPill);
    expect(sharedRiskPill.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.queryByText(/Concomitant use of/i)).toBeNull();
    expect(screen.getByText(/Both labels warn about/i)).toBeTruthy();

    // Reset to All
    fireEvent.click(allPill);
    expect(allPill.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText(/Concomitant use of/i)).toBeTruthy();
    expect(screen.getByText(/Both labels warn about/i)).toBeTruthy();
  });

  it("renders all pairs and matches during PDF export even when a tier filter is active, then restores the filter on afterprint", () => {
    const originalPrint = window.print;
    const printSpy = vi.fn(() => {
      // During window.print(), all 2 articles must be rendered regardless of activeFilter
      expect(screen.getAllByRole("article")).toHaveLength(2);
      expect(screen.getByText(/Both labels warn about/i)).toBeTruthy();
    });
    Object.defineProperty(window, "print", {
      value: printSpy,
      configurable: true,
      writable: true,
    });

    try {
      render(<ResultsDossier report={makeTierFilterFixture()} />);

      fireEvent.click(screen.getByRole("button", { name: /^Direct \(1\)/i }));
      expect(screen.getAllByRole("article")).toHaveLength(1);
      expect(screen.queryByText(/Both labels warn about/i)).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /Export PDF/i }));
      expect(printSpy).toHaveBeenCalledTimes(1);

      fireEvent(window, new Event("afterprint"));
      expect(screen.getAllByRole("article")).toHaveLength(1);
      expect(screen.queryByText(/Both labels warn about/i)).toBeNull();
    } finally {
      Object.defineProperty(window, "print", {
        value: originalPrint,
        configurable: true,
        writable: true,
      });
    }
  });
});
