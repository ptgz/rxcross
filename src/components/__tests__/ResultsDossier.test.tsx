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
            sharedRiskEvidence: {
              drugA: {
                drugName: "Escitalopram",
                section: "warnings",
                sectionCategory: "warning",
                sectionLabel: "Warnings & Precautions",
                excerpt: "Escitalopram may cause dose-dependent QT prolongation.",
                sectionTextKey: "321988::warnings",
                matchedTerms: ["QT prolongation"],
                primaryMatchedTerm: "QT prolongation",
                dailyMedUrl:
                  "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-escitalopram",
              },
              drugB: {
                drugName: "Azithromycin",
                section: "warnings",
                sectionCategory: "warning",
                sectionLabel: "Warnings & Precautions",
                excerpt: "Azithromycin has been associated with QT prolongation.",
                sectionTextKey: "18631::warnings",
                matchedTerms: ["QT prolongation"],
                primaryMatchedTerm: "QT prolongation",
                dailyMedUrl:
                  "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-azithromycin",
              },
            },
            primaryMatchedTerm: "QT prolongation",
            section: "warnings",
            sectionCategory: "warning",
            sectionLabel: "Warnings & Precautions",
            excerpt: "Escitalopram may cause dose-dependent QT prolongation.",
            matchedTerms: ["QT prolongation"],
            sourceDailyMedUrl:
              "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=set-escitalopram",
          },
        ],
      },
    ],
    sectionTexts: {
      "321988::warnings":
        "Expanded escitalopram warning covering QT prolongation.",
      "18631::warnings":
        "Expanded azithromycin warning covering QT prolongation.",
    },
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
      screen.getByText(/Escitalopram may cause dose-dependent/i)
    ).toBeTruthy();
    expect(
      screen.getByText(/Azithromycin has been associated with/i)
    ).toBeTruthy();

    // Filter to Direct mentions
    fireEvent.click(directPill);
    expect(directPill.getAttribute("aria-pressed")).toBe("true");
    expect(allPill.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByText(/Concomitant use of/i)).toBeTruthy();
    expect(
      screen.queryByText(/Escitalopram may cause dose-dependent/i)
    ).toBeNull();

    // Filter to Shared risks
    fireEvent.click(sharedRiskPill);
    expect(sharedRiskPill.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.queryByText(/Concomitant use of/i)).toBeNull();
    expect(
      screen.getByText(/Escitalopram may cause dose-dependent/i)
    ).toBeTruthy();
    expect(
      screen.getByText(/Azithromycin has been associated with/i)
    ).toBeTruthy();

    // Reset to All
    fireEvent.click(allPill);
    expect(allPill.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText(/Concomitant use of/i)).toBeTruthy();
    expect(
      screen.getByText(/Escitalopram may cause dose-dependent/i)
    ).toBeTruthy();
  });

  it("renders all pairs and matches during PDF export even when a tier filter is active, then restores the filter on afterprint", () => {
    const originalPrint = window.print;
    const printSpy = vi.fn(() => {
      // During window.print(), all 2 articles must be rendered regardless of activeFilter
      expect(screen.getAllByRole("article")).toHaveLength(2);
      expect(
        screen.getByText(/Escitalopram may cause dose-dependent/i)
      ).toBeTruthy();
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
      expect(
        screen.queryByText(/Escitalopram may cause dose-dependent/i)
      ).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /Export PDF/i }));
      expect(printSpy).toHaveBeenCalledTimes(1);

      fireEvent(window, new Event("afterprint"));
      expect(screen.getAllByRole("article")).toHaveLength(1);
      expect(
        screen.queryByText(/Escitalopram may cause dose-dependent/i)
      ).toBeNull();
    } finally {
      Object.defineProperty(window, "print", {
        value: originalPrint,
        configurable: true,
        writable: true,
      });
    }
  });

  it("resolves deduplicated full section text from report.sectionTexts via sectionTextKey", () => {
    const fixture = makeTierFilterFixture();
    fixture.sectionTexts = {
      "11289::drug_interactions":
        "Expanded deduplicated section text referencing ibuprofen bleeding.",
    };
    fixture.pairs[0].matches[0] = {
      ...fixture.pairs[0].matches[0],
      fullSectionText: undefined,
      sectionTextKey: "11289::drug_interactions",
    };

    render(<ResultsDossier report={fixture} />);

    const showButtons = screen.getAllByRole("button", {
      name: /Show full section/i,
    });
    const matchContainer = showButtons[0].closest(".print-card");
    expect(matchContainer).toBeTruthy();
    fireEvent.click(showButtons[0]);

    expect(
      screen.getByText(/Expanded deduplicated section text referencing/i)
    ).toBeTruthy();
    expect(matchContainer?.className).not.toContain("print-card");
    expect(matchContainer?.className).toContain("print-allow-break");
  });

  it("renders side-by-side shared_risk evidence and never falls through to cross_sensitivity when evidence is missing", () => {
    const fixture = makeTierFilterFixture();
    const { rerender } = render(<ResultsDossier report={fixture} />);

    // Both sides render side-by-side and expand from report.sectionTexts
    expect(
      screen.getByText(/Escitalopram may cause dose-dependent/i)
    ).toBeTruthy();
    expect(
      screen.getByText(/Azithromycin has been associated with/i)
    ).toBeTruthy();

    const showButtons = screen.getAllByRole("button", {
      name: /Show full section/i,
    });
    // Button 0 is Warfarin direct match; buttons 1 and 2 are the shared_risk sides
    fireEvent.click(showButtons[1]);
    expect(
      screen.getByText(/Expanded escitalopram warning covering/i)
    ).toBeTruthy();

    // Remove sharedRiskEvidence and ensure it still renders Shared additive risk, NOT Cross-sensitivity
    const withoutEvidence = makeTierFilterFixture();
    withoutEvidence.pairs[1].matches[0] = {
      ...withoutEvidence.pairs[1].matches[0],
      sharedRiskEvidence: undefined,
    };
    rerender(<ResultsDossier report={withoutEvidence} />);

    expect(screen.getAllByText("Shared additive risk")).toHaveLength(2);
    expect(screen.queryByText("Cross-sensitivity / history")).toBeNull();
  });

  it("does NOT render the '0 mentions found' banner when all pairs are incomplete_data, but renders it when a pair completes with no_mention_found", () => {
    const incompleteOnly: CheckInteractionsResponse = {
      region: "us",
      checkedAt: "2026-12-18T10:00:00.000Z",
      drugs: [
        {
          rxcui: "",
          name: "Dipyrone",
          normalizedName: "dipyrone",
          foundInOpenFda: false,
          genericNames: [],
          brandNames: [],
          pharmClasses: [],
          setId: null,
          dailyMedUrl: null,
          hasBoxedWarning: false,
          boxedWarningExcerpt: null,
          errorCode: "NOT_FOUND",
          errorMessage: 'No structured FDA drug label found in openFDA for "Dipyrone".',
        },
        {
          rxcui: "5640",
          name: "Ibuprofen",
          normalizedName: "ibuprofen",
          foundInOpenFda: true,
          genericNames: ["IBUPROFEN"],
          brandNames: ["ADVIL"],
          pharmClasses: ["Nonsteroidal Anti-inflammatory Drug"],
          setId: "set-ibuprofen",
          dailyMedUrl: null,
          hasBoxedWarning: false,
          boxedWarningExcerpt: null,
        },
      ],
      pairs: [
        {
          pairId: "dipyrone__5640",
          drugA: { rxcui: "", name: "Dipyrone", normalizedName: "dipyrone" },
          drugB: { rxcui: "5640", name: "Ibuprofen", normalizedName: "ibuprofen" },
          status: "incomplete_data",
          matchType: "none",
          matches: [],
          missingLabels: ["Dipyrone"],
        },
      ],
      summary: {
        totalDrugs: 2,
        totalPairs: 1,
        pairsWithMentions: 0,
        directMentionPairs: 0,
        classMentionPairs: 0,
        sharedRiskPairs: 0,
        crossSensitivityPairs: 0,
        drugsWithBoxedWarning: 0,
        drugsNotFound: 1,
        rateLimited: false,
      },
    };

    const { rerender } = render(<ResultsDossier report={incompleteOnly} />);
    expect(
      screen.queryByText(/0 mentions found in the queried label sections/i)
    ).toBeNull();

    const completedNoMention: CheckInteractionsResponse = {
      ...incompleteOnly,
      drugs: [
        {
          ...incompleteOnly.drugs[0],
          foundInOpenFda: true,
          errorCode: undefined,
          errorMessage: undefined,
        },
        incompleteOnly.drugs[1],
      ],
      pairs: [
        {
          ...incompleteOnly.pairs[0],
          status: "no_mention_found",
          missingLabels: [],
        },
      ],
      summary: {
        ...incompleteOnly.summary,
        drugsNotFound: 0,
      },
    };

    rerender(<ResultsDossier report={completedNoMention} />);
    expect(
      screen.getByText(/0 mentions found in the queried label sections/i)
    ).toBeTruthy();
  });

  it("renders localized Portuguese missing-label reasons in BR mode and never leaks raw English backend error strings", () => {
    const brMissingReport: CheckInteractionsResponse = {
      region: "br",
      checkedAt: "2026-12-18T10:00:00.000Z",
      drugs: [
        {
          rxcui: "",
          slug: "clopidogrel-hidrogenossulfato",
          name: "Clopidogrel Hidrogenossulfato",
          normalizedName: "clopidogrel hidrogenossulfato",
          foundInOpenFda: false,
          genericNames: [],
          brandNames: [],
          pharmClasses: [],
          setId: null,
          dailyMedUrl: null,
          hasBoxedWarning: false,
          boxedWarningExcerpt: null,
          errorCode: "NOT_FOUND",
          errorMessage:
            'No structured clinical sections found in ANVISA bula for "Clopidogrel Hidrogenossulfato".',
        },
        {
          rxcui: "",
          slug: "omeprazol",
          name: "Omeprazol",
          normalizedName: "omeprazol",
          foundInOpenFda: true,
          genericNames: ["Omeprazol"],
          brandNames: [],
          pharmClasses: ["Inibidor da bomba de prótons (IBP)"],
          setId: "omeprazol",
          dailyMedUrl: "https://remedios.prescri.com.br/bula/omeprazol",
          hasBoxedWarning: false,
          boxedWarningExcerpt: null,
        },
      ],
      pairs: [
        {
          pairId: "clopidogrel-hidrogenossulfato__omeprazol",
          drugA: {
            rxcui: "",
            slug: "clopidogrel-hidrogenossulfato",
            name: "Clopidogrel Hidrogenossulfato",
            normalizedName: "clopidogrel hidrogenossulfato",
          },
          drugB: {
            rxcui: "",
            slug: "omeprazol",
            name: "Omeprazol",
            normalizedName: "omeprazol",
          },
          status: "incomplete_data",
          matchType: "none",
          matches: [],
          missingLabels: ["Clopidogrel Hidrogenossulfato"],
        },
      ],
      summary: {
        totalDrugs: 2,
        totalPairs: 1,
        pairsWithMentions: 0,
        directMentionPairs: 0,
        classMentionPairs: 0,
        sharedRiskPairs: 0,
        crossSensitivityPairs: 0,
        drugsWithBoxedWarning: 0,
        drugsNotFound: 1,
        rateLimited: false,
      },
    };

    render(<ResultsDossier report={brMissingReport} />);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "Algumas bulas da ANVISA não puderam ser obtidas"
    );
    expect(alert.textContent).toContain(
      "Bula oficial não encontrada ou sem seções clínicas estruturadas na ANVISA (Prescri API)."
    );
    expect(alert.textContent).not.toContain(
      "No structured clinical sections found"
    );
  });

  it("expands filtered pairs on native beforeprint (Ctrl/Cmd+P) and restores the active filter on afterprint", () => {
    render(<ResultsDossier report={makeTierFilterFixture()} />);

    fireEvent.click(screen.getByRole("button", { name: /^Direct \(1\)/i }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(
      screen.queryByText(/Escitalopram may cause dose-dependent/i)
    ).toBeNull();

    // Native Ctrl/Cmd+P fires beforeprint without clicking Export PDF
    fireEvent(window, new Event("beforeprint"));
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(
      screen.getByText(/Escitalopram may cause dose-dependent/i)
    ).toBeTruthy();

    fireEvent(window, new Event("afterprint"));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(
      screen.queryByText(/Escitalopram may cause dose-dependent/i)
    ).toBeNull();
  });

  it("copies the canonical share URL and shows Link copied feedback", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<ResultsDossier report={makeTierFilterFixture()} />);

    const copyButton = screen.getByRole("button", { name: /Copy link/i });
    fireEvent.click(copyButton);

    expect(
      await screen.findByRole("button", { name: /Link copied/i })
    ).toBeTruthy();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]?.[0]).toContain(
      "?region=us&drugs=warfarin,ibuprofen,escitalopram,azithromycin"
    );
  });

  it("collapses secondary shared risks under an Additional shared risks toggle when primary direct/class matches exist", () => {
    const fixture = makeTierFilterFixture();
    // Add a secondary shared_risk match onto the direct-mention pair
    fixture.pairs[0].matches.push({
      sourceDrugName: "Warfarin",
      targetDrugName: "Ibuprofen",
      matchType: "shared_risk",
      riskId: "hepatotoxicity",
      riskLabel: "Hepatotoxicity / liver injury",
      riskCategory: "organ_toxicity",
      sharedRiskEvidence: {
        drugA: {
          drugName: "Warfarin",
          section: "warnings",
          sectionCategory: "warning",
          sectionLabel: "Warnings & Precautions",
          excerpt: "Rare hepatotoxicity has been reported with warfarin.",
          matchedTerms: ["hepatotoxicity"],
          primaryMatchedTerm: "hepatotoxicity",
          dailyMedUrl: null,
        },
        drugB: {
          drugName: "Ibuprofen",
          section: "warnings",
          sectionCategory: "warning",
          sectionLabel: "Warnings & Precautions",
          excerpt: "Severe liver injury can occur with NSAIDs.",
          matchedTerms: ["liver injury"],
          primaryMatchedTerm: "liver injury",
          dailyMedUrl: null,
        },
      },
      primaryMatchedTerm: "hepatotoxicity",
      section: "warnings",
      sectionCategory: "warning",
      sectionLabel: "Warnings & Precautions",
      excerpt: "Rare hepatotoxicity has been reported with warfarin.",
      matchedTerms: ["hepatotoxicity", "liver injury"],
      sourceDailyMedUrl: null,
    });

    render(<ResultsDossier report={fixture} />);

    const toggleButton = screen.getByRole("button", {
      name: /Additional shared risk \(1\)/i,
    });
    expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
    const collapsiblePanel = toggleButton.parentElement?.querySelector(".divide-y");
    expect(collapsiblePanel?.className).toContain("hidden");

    fireEvent.click(toggleButton);
    expect(toggleButton.getAttribute("aria-expanded")).toBe("true");
    expect(collapsiblePanel?.className).toContain("block");
    expect(collapsiblePanel?.className).not.toContain("hidden");

    fireEvent.click(toggleButton);
    expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
    expect(collapsiblePanel?.className).toContain("hidden");
  });
});
