import { describe, expect, it } from "vitest";
import {
  buildInteractionReport,
  deduplicateDirectMatches,
  extractCrossSensitivityContext,
  findDirectionalMatches,
  findSharedRiskMatches,
  hasCrossSensitivityCue,
  isLocallyNegated,
  scoreDirectMatchExcerpt,
} from "@/lib/interactions";
import type {
  DrugLabelRecord,
  LabelExcerptMatch,
  SelectedDrug,
} from "@/lib/types";

function makeDrug(
  name: string,
  overrides: Partial<SelectedDrug> = {}
): SelectedDrug {
  const normalized = name.toLowerCase();
  return Object.freeze({
    rxcui: overrides.rxcui ?? `rxcui-${normalized}`,
    name,
    normalizedName: overrides.normalizedName ?? normalized,
    ...overrides,
  });
}

function makeLabel(
  drug: SelectedDrug,
  sections: Partial<DrugLabelRecord["sections"]> = {},
  overrides: Partial<DrugLabelRecord> = {}
): DrugLabelRecord {
  const mergedSections = overrides.sections ?? sections;
  const frozenSections = Object.freeze({
    drug_interactions: Object.freeze([...(mergedSections.drug_interactions ?? [])]) as string[],
    warnings: Object.freeze([...(mergedSections.warnings ?? [])]) as string[],
    contraindications: Object.freeze([...(mergedSections.contraindications ?? [])]) as string[],
    boxed_warning: Object.freeze([...(mergedSections.boxed_warning ?? [])]) as string[],
    adverse_reactions: Object.freeze([...(mergedSections.adverse_reactions ?? [])]) as string[],
  });

  return Object.freeze({
    queryName: drug.name,
    rxcui: drug.rxcui,
    found: true,
    setId: `set-${drug.normalizedName}`,
    dailyMedUrl: `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${drug.normalizedName}`,
    hasBoxedWarning: false,
    boxedWarningText: null,
    ...overrides,
    genericNames: Object.freeze([...(overrides.genericNames ?? [drug.normalizedName])]) as string[],
    brandNames: Object.freeze([...(overrides.brandNames ?? [])]) as string[],
    pharmClasses: Object.freeze([...(overrides.pharmClasses ?? [])]) as string[],
    sections: frozenSections,
  });
}

describe("matching engine", () => {
  describe("direct deduplication (Simvastatin + Clarithromycin)", () => {
    const highlightsExcerpt =
      "HIGHLIGHTS OF PRESCRIBING INFORMATION • Concomitant use with strong CYP3A4 inhibitors such as clarithromycin ( 4.5 ) • Myopathy and rhabdomyolysis ( 5.1 ) • Hepatic dysfunction ( 5.4 )";
    const detailedClinicalExcerpt =
      "Concomitant administration of simvastatin with clarithromycin is contraindicated because strong CYP3A4 inhibition markedly increases simvastatin concentrations and the risk of myopathy and rhabdomyolysis.";
    const briefTableExcerpt =
      "Table 1: Clarithromycin — avoid concomitant use ( 4.5 ) ( 5.4 ) ( 7.1 ).";

    it("scores detailed clinical sentences higher than highlights/TOC lines", () => {
      expect(scoreDirectMatchExcerpt(detailedClinicalExcerpt)).toBeGreaterThan(
        scoreDirectMatchExcerpt(highlightsExcerpt)
      );
      expect(scoreDirectMatchExcerpt(detailedClinicalExcerpt)).toBeGreaterThan(
        scoreDirectMatchExcerpt(briefTableExcerpt)
      );
    });

    it("keeps only 1 direct match per (sourceDrug, targetDrug, section), prefers clinical detail, and counts dropped excerpts", () => {
      const baseMatch: Omit<LabelExcerptMatch, "excerpt" | "matchedTerms"> = {
        sourceDrugName: "Simvastatin",
        targetDrugName: "Clarithromycin",
        matchType: "direct",
        primaryMatchedTerm: "clarithromycin",
        section: "drug_interactions",
        sectionCategory: "interaction",
        sectionLabel: "Drug Interactions",
        fullSectionText: `${highlightsExcerpt} ${detailedClinicalExcerpt} ${briefTableExcerpt}`,
        sourceDailyMedUrl: "https://dailymed.nlm.nih.gov/example",
      };

      const deduped = deduplicateDirectMatches([
        {
          ...baseMatch,
          excerpt: highlightsExcerpt,
          matchedTerms: ["clarithromycin"],
        },
        {
          ...baseMatch,
          excerpt: detailedClinicalExcerpt,
          matchedTerms: ["clarithromycin"],
        },
        {
          ...baseMatch,
          excerpt: briefTableExcerpt,
          matchedTerms: ["clarithromycin"],
        },
      ]);

      expect(deduped).toHaveLength(1);
      expect(deduped[0].excerpt).toBe(detailedClinicalExcerpt);
      expect(deduped[0].additionalMentions).toBe(2);
    });

    it("deduplicates end-to-end inside buildInteractionReport when a label mentions the drug multiple times in the same section", () => {
      const simvastatin = makeDrug("Simvastatin");
      const clarithromycin = makeDrug("Clarithromycin");

      // Separate occurrences far enough apart that extractExcerptsFromText emits 2 separate excerpts
      const padding = " ".repeat(1) + "Standard monitoring guidance applies to patients receiving lipid-lowering therapy. ".repeat(8);
      const simvastatinLabel = makeLabel(simvastatin, {
        drug_interactions: [
          `${highlightsExcerpt}.${padding}${detailedClinicalExcerpt}`,
        ],
      });
      const clarithromycinLabel = makeLabel(clarithromycin);

      const report = buildInteractionReport(
        [simvastatin, clarithromycin],
        [simvastatinLabel, clarithromycinLabel],
        "us"
      );

      const pair = report.pairs[0];
      expect(pair.matchType).toBe("direct");
      const directMatches = pair.matches.filter(
        (m) =>
          m.matchType === "direct" &&
          m.sourceDrugName === "Simvastatin" &&
          m.section === "drug_interactions"
      );
      expect(directMatches).toHaveLength(1);
      expect(directMatches[0].excerpt).toContain("contraindicated");
      expect(directMatches[0].excerpt).toContain("rhabdomyolysis");
      expect(directMatches[0].additionalMentions).toBe(1);
    });
  });

  describe("Tier 3 shared risk (Escitalopram + Azitromicina — BR)", () => {
    const escitalopram = makeDrug("Escitalopram");
    const azitromicina = makeDrug("Azitromicina");

    it("emits a qt_prolongation shared_risk match with evidence from both drugs when both labels mention QT risk", () => {
      const escLabel = makeLabel(escitalopram, {
        warnings: [
          "Escitalopram pode causar prolongamento do intervalo QT dose-dependente. Casos de torsades de pointes foram relatados no período pós-comercialização.",
        ],
      });
      const aziLabel = makeLabel(azitromicina, {
        warnings: [
          "Repolarização cardíaca prolongada e prolongamento do intervalo QT, conferindo risco de arritmia cardíaca e torsades de pointes, foram observados com macrolídeos.",
        ],
      });

      const report = buildInteractionReport(
        [escitalopram, azitromicina],
        [escLabel, aziLabel],
        "br"
      );

      expect(report.pairs).toHaveLength(1);
      const pair = report.pairs[0];
      expect(pair.status).toBe("mention_found");
      expect(pair.matchType).toBe("shared_risk");

      const qtMatch = pair.matches.find(
        (m) => m.matchType === "shared_risk" && m.riskId === "qt_prolongation"
      );
      expect(qtMatch).toBeDefined();
      expect(qtMatch?.sharedRiskEvidence?.drugA.drugName).toBe("Escitalopram");
      expect(qtMatch?.sharedRiskEvidence?.drugA.excerpt).toContain("prolongamento do intervalo QT");
      expect(qtMatch?.sharedRiskEvidence?.drugB.drugName).toBe("Azitromicina");
      expect(qtMatch?.sharedRiskEvidence?.drugB.excerpt).toContain("prolongamento do intervalo QT");
    });

    it("does NOT emit a shared_risk match when only one label mentions QT prolongation", () => {
      const escLabel = makeLabel(escitalopram, {
        warnings: [
          "Escitalopram pode causar prolongamento do intervalo QT e torsades de pointes.",
        ],
      });
      const aziLabel = makeLabel(azitromicina, {
        warnings: [
          "Reações gastrintestinais leves como náusea e diarreia podem ocorrer durante o tratamento.",
        ],
      });

      const report = buildInteractionReport(
        [escitalopram, azitromicina],
        [escLabel, aziLabel],
        "br"
      );

      const pair = report.pairs[0];
      expect(pair.status).toBe("no_mention_found");
      expect(pair.matchType).toBe("none");
      expect(pair.matches.filter((m) => m.matchType === "shared_risk")).toHaveLength(0);
    });
  });

  describe("CYP450 and organ toxicity shared risks (EN & PT)", () => {
    it("fires cyp3a4_overlap in EN only when both drugs mention CYP3A4 independently", () => {
      const drugA = makeDrug("Midazolam");
      const drugB = makeDrug("Ketoconazole");

      const labelA = makeLabel(drugA, {
        drug_interactions: [
          "Midazolam is extensively metabolized by cytochrome P450 3A4 (CYP3A4).",
        ],
      });
      const labelB = makeLabel(drugB, {
        drug_interactions: [
          "Ketoconazole is a potent CYP3A4 inhibitor that can increase plasma levels of coadministered substrates.",
        ],
      });
      const labelNoCyp = makeLabel(drugB, {
        drug_interactions: ["No clinically relevant hepatic enzyme effects reported."],
      });

      const bothMatch = findSharedRiskMatches(drugA, labelA, drugB, labelB, [], "us");
      expect(bothMatch.some((m) => m.riskId === "cyp3a4_overlap")).toBe(true);

      const singleMatch = findSharedRiskMatches(drugA, labelA, drugB, labelNoCyp, [], "us");
      expect(singleMatch.some((m) => m.riskId === "cyp3a4_overlap")).toBe(false);
    });

    it("fires cyp3a4_overlap in PT only when both drugs mention CYP3A4 independently", () => {
      const drugA = makeDrug("Midazolam");
      const drugB = makeDrug("Cetoconazol");

      const labelA = makeLabel(drugA, {
        drug_interactions: [
          "Midazolam é metabolizado predominantemente pela via do citocromo P450 3A4.",
        ],
      });
      const labelB = makeLabel(drugB, {
        drug_interactions: [
          "Cetoconazol é um potente inibidor da CYP3A4 e pode elevar concentrações plasmáticas.",
        ],
      });
      const labelNoCyp = makeLabel(drugB, {
        drug_interactions: ["Sem alterações relevantes na metabolização hepática."],
      });

      const bothMatch = findSharedRiskMatches(drugA, labelA, drugB, labelB, [], "br");
      expect(bothMatch.some((m) => m.riskId === "cyp3a4_overlap")).toBe(true);

      const singleMatch = findSharedRiskMatches(drugA, labelA, drugB, labelNoCyp, [], "br");
      expect(singleMatch.some((m) => m.riskId === "cyp3a4_overlap")).toBe(false);
    });

    it("fires hepatotoxicity in both EN and PT only when both labels mention liver injury", () => {
      const drugA = makeDrug("Isoniazid");
      const drugB = makeDrug("Rifampin");

      const labelAEn = makeLabel(drugA, {
        warnings: ["Severe and sometimes fatal hepatotoxicity has been associated with therapy."],
      });
      const labelBEn = makeLabel(drugB, {
        warnings: ["Monitor transaminases closely due to the risk of drug-induced liver injury."],
      });
      const labelSafeEn = makeLabel(drugB, {
        warnings: ["Mild headache may occur during initiation."],
      });

      expect(
        findSharedRiskMatches(drugA, labelAEn, drugB, labelBEn, [], "us").some(
          (m) => m.riskId === "hepatotoxicity"
        )
      ).toBe(true);
      expect(
        findSharedRiskMatches(drugA, labelAEn, drugB, labelSafeEn, [], "us").some(
          (m) => m.riskId === "hepatotoxicity"
        )
      ).toBe(false);

      const labelAPt = makeLabel(drugA, {
        warnings: ["Casos graves de hepatotoxicidade foram relatados durante o tratamento."],
      });
      const labelBPt = makeLabel(drugB, {
        warnings: ["Avaliar função hepática pelo risco de lesão hepática grave."],
      });
      const labelSafePt = makeLabel(drugB, {
        warnings: ["Cefaleia leve pode ocorrer no início do tratamento."],
      });

      expect(
        findSharedRiskMatches(drugA, labelAPt, drugB, labelBPt, [], "br").some(
          (m) => m.riskId === "hepatotoxicity"
        )
      ).toBe(true);
      expect(
        findSharedRiskMatches(drugA, labelAPt, drugB, labelSafePt, [], "br").some(
          (m) => m.riskId === "hepatotoxicity"
        )
      ).toBe(false);
    });
  });

  describe("cross-sensitivity classification & false-positive guards", () => {
    it("classifies a genuine hypersensitivity/history sentence (Dipirona + Ibuprofeno) as cross_sensitivity", () => {
      const dipirona = makeDrug("Dipirona");
      const ibuprofeno = makeDrug("Ibuprofeno");

      const dipironaLabel = makeLabel(dipirona, {
        contraindications: [
          "Contraindicado em pacientes com histórico de broncospasmo, urticária ou outras reações de hipersensibilidade após o uso de analgésicos como ibuprofeno ou diclofenaco.",
        ],
      });
      const ibuprofenoLabel = makeLabel(ibuprofeno);

      const report = buildInteractionReport(
        [dipirona, ibuprofeno],
        [dipironaLabel, ibuprofenoLabel],
        "br"
      );

      const pair = report.pairs[0];
      expect(pair.status).toBe("mention_found");
      expect(pair.matchType).toBe("cross_sensitivity");
      expect(pair.matches).toHaveLength(1);
      expect(pair.matches[0].matchType).toBe("cross_sensitivity");
    });

    it("does NOT falsely trigger cross_sensitivity on standalone 'e.g.' in a parenthetical example", () => {
      const verapamil = makeDrug("Verapamil");
      const simvastatin = makeDrug("Simvastatin");

      const verapamilLabel = makeLabel(verapamil, {
        warnings: [
          "Concomitant use of simvastatin with calcium channel blockers (e.g., verapamil, diltiazem) increases simvastatin exposure and myopathy risk.",
        ],
      });
      const simvastatinLabel = makeLabel(simvastatin);

      const report = buildInteractionReport(
        [verapamil, simvastatin],
        [verapamilLabel, simvastatinLabel],
        "us"
      );

      const pair = report.pairs[0];
      expect(pair.matchType).toBe("direct");
      expect(pair.matches.every((m) => m.matchType === "direct")).toBe(true);
    });

    it("does NOT falsely trigger cross_sensitivity from a nearby '4.1 Hypersensitivity' heading outside the drug's sentence boundary", () => {
      const text =
        "4.1 Hypersensitivity reactions including anaphylaxis have been reported in patients treated with this agent. 4.2 Concomitant administration with simvastatin is contraindicated due to increased risk of rhabdomyolysis.";
      const idx = text.indexOf("simvastatin");
      const contextWindow = extractCrossSensitivityContext(
        text,
        idx,
        idx + "simvastatin".length
      );

      expect(contextWindow).not.toContain("Hypersensitivity");
      expect(hasCrossSensitivityCue(contextWindow)).toBe(false);

      const clarithromycin = makeDrug("Clarithromycin");
      const simvastatin = makeDrug("Simvastatin");
      const clarLabel = makeLabel(clarithromycin, {
        contraindications: [text],
      });
      const simLabel = makeLabel(simvastatin);

      const report = buildInteractionReport(
        [clarithromycin, simvastatin],
        [clarLabel, simLabel],
        "us"
      );

      const pair = report.pairs[0];
      expect(pair.matchType).toBe("direct");
      expect(pair.matches.some((m) => m.matchType === "cross_sensitivity")).toBe(false);
    });
  });

  describe("MIN multi-ingredient direct matching", () => {
    it("splits MIN drug names and genericNames (/, and, e) so combination drugs match component mentions", () => {
      const amoxClav = makeDrug("Amoxicillin / Clavulanate", {
        rxcui: "197381",
        normalizedName: "amoxicillin / clavulanate",
      });
      const warfarin = makeDrug("Warfarin", { rxcui: "11289" });

      const amoxClavLabel = makeLabel(amoxClav, {}, {
        genericNames: ["AMOXICILLIN AND CLAVULANATE POTASSIUM"],
      });
      const warfarinLabel = makeLabel(warfarin, {
        drug_interactions: [
          "Increased INR has been reported in patients receiving amoxicillin or clavulanate potassium concurrently with warfarin.",
        ],
      });

      const report = buildInteractionReport(
        [amoxClav, warfarin],
        [amoxClavLabel, warfarinLabel],
        "us"
      );

      const pair = report.pairs[0];
      expect(pair.status).toBe("mention_found");
      expect(pair.matchType).toBe("direct");
      expect(pair.matches).toHaveLength(1);
      expect(pair.matches[0].sourceDrugName).toBe("Warfarin");
      expect(pair.matches[0].targetDrugName).toBe("Amoxicillin / Clavulanate");
      expect(pair.matches[0].matchedTerms).toEqual(
        expect.arrayContaining(["amoxicillin", "clavulanate potassium"])
      );

      // Also verifies drug.name / drug.normalizedName '/' splitting when target label is not found
      const unfoundAmoxReport = buildInteractionReport(
        [amoxClav, warfarin],
        [{ ...amoxClavLabel, found: false, genericNames: [] }, warfarinLabel],
        "us"
      );
      expect(unfoundAmoxReport.pairs[0].status).toBe("mention_found");
      expect(unfoundAmoxReport.pairs[0].matches[0].matchedTerms).toEqual(
        expect.arrayContaining(["amoxicillin", "clavulanate"])
      );
    });

    it("splits Portuguese 'e' in genericNames for BR combination drugs", () => {
      const sulfaTrimet = makeDrug("Sulfametoxazol + Trimetoprima", {
        rxcui: "",
        slug: "sulfametoxazol-trimetoprima",
        normalizedName: "sulfametoxazol + trimetoprima",
      });
      const varfarina = makeDrug("Varfarina", { rxcui: "", slug: "varfarina" });

      const sulfaLabel = makeLabel(sulfaTrimet, {}, {
        genericNames: ["Sulfametoxazol e Trimetoprima"],
      });
      const varfarinaLabel = makeLabel(varfarina, {
        drug_interactions: [
          "A associação com sulfametoxazol potencializa o efeito anticoagulante da varfarina.",
        ],
      });

      const report = buildInteractionReport(
        [sulfaTrimet, varfarina],
        [sulfaLabel, varfarinaLabel],
        "br"
      );

      const pair = report.pairs[0];
      expect(pair.status).toBe("mention_found");
      expect(pair.matchType).toBe("direct");
      expect(pair.matches[0].primaryMatchedTerm.toLowerCase()).toBe("sulfametoxazol");
    });
  });

  describe("false-positive regression guards (P0-2) and Tier 2 multi-excerpt matching (P1-1)", () => {
    it("does NOT trigger nephrotoxicity or hepatotoxicity on routine CKD/hepatic impairment dosing phrases", () => {
      const metformin = makeDrug("Metformin");
      const gabapentin = makeDrug("Gabapentin");

      const metforminLabel = makeLabel(metformin, {
        warnings: [
          "Assess renal function before initiation; contraindicated in severe renal impairment (eGFR < 30 mL/min).",
          "Avoid use in patients with hepatic impairment.",
        ],
      });
      const gabapentinLabel = makeLabel(gabapentin, {
        warnings: [
          "Dosage adjustment is required in patients with renal impairment based on creatinine clearance.",
        ],
      });

      const matchesEn = findSharedRiskMatches(
        metformin,
        metforminLabel,
        gabapentin,
        gabapentinLabel,
        [],
        "us"
      );
      expect(matchesEn.some((m) => m.riskId === "nephrotoxicity")).toBe(false);
      expect(matchesEn.some((m) => m.riskId === "hepatotoxicity")).toBe(false);

      const metPt = makeLabel(metformin, {
        warnings: ["Ajuste de dose necessário em pacientes com insuficiência renal ou insuficiência hepática."],
      });
      const gabPt = makeLabel(gabapentin, {
        warnings: ["Reduzir a dose na insuficiência renal moderada e na insuficiência hepática."],
      });
      const matchesPt = findSharedRiskMatches(
        metformin,
        metPt,
        gabapentin,
        gabPt,
        [],
        "br"
      );
      expect(matchesPt.some((m) => m.riskId === "nephrotoxicity")).toBe(false);
      expect(matchesPt.some((m) => m.riskId === "hepatotoxicity")).toBe(false);
    });

    it("does NOT trigger cns_depression on bare 'sedation' in adverse_reactions or warnings", () => {
      const drugA = makeDrug("Cetirizine");
      const drugB = makeDrug("Loratadine");

      const labelA = makeLabel(drugA, {
        adverse_reactions: ["Mild sedation and dry mouth occurred in 2% of patients."],
        warnings: ["Somnolence or sedation may occur in sensitive individuals."],
      });
      const labelB = makeLabel(drugB, {
        adverse_reactions: ["Sedation was reported at rates similar to placebo."],
      });

      const matches = findSharedRiskMatches(drugA, labelA, drugB, labelB, [], "us");
      expect(matches.some((m) => m.riskId === "cns_depression")).toBe(false);
    });

    it("does NOT trigger CYP or QT shared risks on negated label statements", () => {
      const drugA = makeDrug("DrugA");
      const drugB = makeDrug("DrugB");

      const labelAEn = makeLabel(drugA, {
        drug_interactions: ["In vitro studies show DrugA does not inhibit CYP3A4 or CYP2D6."],
        warnings: ["No QT prolongation was observed at therapeutic doses."],
      });
      const labelBEn = makeLabel(drugB, {
        drug_interactions: ["DrugB is a CYP3A4 substrate."],
        warnings: ["QT prolongation has been reported."],
      });

      const matchesEn = findSharedRiskMatches(drugA, labelAEn, drugB, labelBEn, [], "us");
      expect(matchesEn.some((m) => m.riskId === "cyp3a4_overlap")).toBe(false);
      expect(matchesEn.some((m) => m.riskId === "qt_prolongation")).toBe(false);

      const labelAPt = makeLabel(drugA, {
        warnings: ["Não houve prolongamento do intervalo QT nem inibição da CYP3A4 nos estudos clínicos."],
      });
      const labelBPt = makeLabel(drugB, {
        warnings: ["Pode causar prolongamento do intervalo QT. É um inibidor da CYP3A4."],
      });

      const matchesPt = findSharedRiskMatches(drugA, labelAPt, drugB, labelBPt, [], "br");
      expect(matchesPt.some((m) => m.riskId === "qt_prolongation")).toBe(false);
      expect(matchesPt.some((m) => m.riskId === "cyp3a4_overlap")).toBe(false);
    });

    it("ignores generic OTC store brandNames like ALLERGY, SLEEP, HEART, FEVER in direct matching", () => {
      const aspirin = makeDrug("Aspirin");
      const loratadine = makeDrug("Loratadine");

      const aspirinLabel = makeLabel(aspirin, {
        warnings: [
          "Ask a doctor before use if you have heart disease, fever, or trouble with sleep or allergy symptoms.",
        ],
      });
      const loratadineLabel = makeLabel(
        loratadine,
        {},
        { brandNames: ["ALLERGY", "SLEEP", "HEART"] }
      );

      const report = buildInteractionReport(
        [aspirin, loratadine],
        [aspirinLabel, loratadineLabel],
        "us"
      );

      expect(report.pairs[0].status).toBe("no_mention_found");
      expect(report.pairs[0].matches).toHaveLength(0);
    });

    it("preserves Tier 2 concomitant class warnings even when an earlier hypersensitivity subsection mentions the class", () => {
      const escitalopram = makeDrug("Escitalopram");
      const ibuprofen = makeDrug("Ibuprofen");

      const padding = "Routine clinical monitoring is advised for all patients. ".repeat(10);
      const escLabel = makeLabel(
        escitalopram,
        {
          warnings: [
            `5.1 Hypersensitivity: allergic reactions have been reported after taking NSAIDs.${padding}5.4 Bleeding Risk: concomitant use of NSAIDs increases the risk of gastrointestinal bleeding.`,
          ],
        },
        { pharmClasses: ["Selective Serotonin Reuptake Inhibitor"] }
      );
      const ibuLabel = makeLabel(
        ibuprofen,
        {},
        { pharmClasses: ["Nonsteroidal Anti-inflammatory Drug"] }
      );

      const report = buildInteractionReport(
        [escitalopram, ibuprofen],
        [escLabel, ibuLabel],
        "us"
      );

      const pair = report.pairs[0];
      expect(pair.matches.some((m) => m.matchType === "class")).toBe(true);
      expect(
        pair.matches.some(
          (m) => m.matchType === "class" && m.excerpt.includes("gastrointestinal bleeding")
        )
      ).toBe(true);
    });

    it("suppresses redundant shared_risk matches when a direct or class excerpt already covers the same risk", () => {
      const warfarin = makeDrug("Warfarin");
      const ibuprofen = makeDrug("Ibuprofen");

      const warfarinLabel = makeLabel(warfarin, {
        drug_interactions: [
          "Concomitant use of ibuprofen increases the risk of bleeding and gastrointestinal hemorrhage.",
        ],
      });
      const ibuprofenLabel = makeLabel(ibuprofen, {
        warnings: ["NSAIDs may cause serious gastrointestinal bleeding."],
      });

      const report = buildInteractionReport(
        [warfarin, ibuprofen],
        [warfarinLabel, ibuprofenLabel],
        "us"
      );

      expect(report.pairs[0].matches.some((m) => m.matchType === "direct")).toBe(true);
      expect(
        report.pairs[0].matches.some(
          (m) => m.matchType === "shared_risk" && m.riskId === "bleeding_risk"
        )
      ).toBe(false);
    });
  });

  describe("clinical engine regression guards (cross-sensitivity, negation, Tier 2 slicing, deduplication)", () => {
    it("does NOT downgrade ACEi+Sacubitril angioedema or broad narrative phrases to cross_sensitivity", () => {
      const enalapril = makeDrug("Enalapril");
      const sacubitril = makeDrug("Sacubitril");

      const enalaprilLabel = makeLabel(
        enalapril,
        {
          contraindications: [
            "Concomitant use of sacubitril with an ACE inhibitor is contraindicated because of an increased risk of angioedema.",
          ],
        },
        { pharmClasses: ["Angiotensin Converting Enzyme Inhibitor"] }
      );
      const sacLabel = makeLabel(
        sacubitril,
        {
          contraindications: [
            "Coadministration with ACE inhibitors is contraindicated due to angioedema risk.",
          ],
        },
        { pharmClasses: ["Neprilysin Inhibitor"] }
      );

      const report = buildInteractionReport(
        [enalapril, sacubitril],
        [enalaprilLabel, sacLabel],
        "us"
      );

      expect(report.pairs[0].matchType).toBe("both");
      expect(
        report.pairs[0].matches.some((m) => m.matchType === "direct")
      ).toBe(true);
      expect(
        report.pairs[0].matches.some((m) => m.matchType === "class")
      ).toBe(true);
      expect(
        report.pairs[0].matches.every((m) => m.matchType !== "cross_sensitivity")
      ).toBe(true);

      // Broad non-allergy narrative phrases must not trigger cross-sensitivity
      for (const phrase of [
        "Patients with a history of heart failure taking sacubitril require monitoring.",
        "Dizziness occurred after taking sacubitril with diuretics.",
        "Renal changes following use of NSAIDs require caution.",
        "Pacientes com historico de insuficiencia cardiaca usando enalapril.",
        "Hipotensao apos o uso de sildenafil.",
        "Tontura depois do uso de nitrato.",
        "Alteracao apos a administracao de varfarina.",
      ]) {
        expect(hasCrossSensitivityCue(phrase)).toBe(false);
      }

      // PT-BR concomitant guard
      expect(
        hasCrossSensitivityCue(
          "Uso concomitante com sacubitril e contraindicado pelo risco de angioedema."
        )
      ).toBe(false);
    });

    it("does NOT negate prohibition directives while catching explicit pre- and post-match absence phrases", () => {
      const ptProhibition =
        "nao deve ser usado em pacientes com prolongamento do intervalo qt";
      const ptIdx = ptProhibition.indexOf("prolongamento do intervalo qt");
      expect(
        isLocallyNegated(
          ptProhibition,
          ptIdx,
          ptIdx + "prolongamento do intervalo qt".length
        )
      ).toBe(false);

      for (const text of [
        "do not use in patients with qt prolongation",
        "should not be used in patients with qt prolongation",
        "do not administer to patients with qt prolongation",
        "should not be given with qt prolongation",
        "nao administrar em pacientes com prolongamento do intervalo qt",
        "nao utilizar em casos de prolongamento do intervalo qt",
      ]) {
        const term = text.includes("prolongamento")
          ? "prolongamento do intervalo qt"
          : "qt prolongation";
        const idx = text.indexOf(term);
        expect(isLocallyNegated(text, idx, idx + term.length)).toBe(false);
      }

      for (const text of [
        "qt prolongation was not observed in clinical studies",
        "no clinically relevant qt prolongation was reported",
        "drug does not significantly prolong qt prolongation",
        "prolongamento do intervalo qt nao foi observado nos estudos",
        "nao e esperado prolongamento do intervalo qt",
        "sem evidencia de prolongamento do intervalo qt",
      ]) {
        const term = text.includes("prolongamento")
          ? "prolongamento do intervalo qt"
          : "qt prolongation";
        const idx = text.indexOf(term);
        expect(isLocallyNegated(text, idx, idx + term.length)).toBe(true);
      }

      // End-to-end check: prohibition directive fires QT shared risk; post-match negation suppresses it
      const drugA = makeDrug("DrogaA");
      const drugB = makeDrug("DrogaB");
      const labelProhibition = makeLabel(drugA, {
        contraindications: [
          "Não deve ser usado em pacientes com prolongamento do intervalo QT.",
        ],
      });
      const labelRisk = makeLabel(drugB, {
        warnings: ["Pode causar prolongamento do intervalo QT."],
      });
      expect(
        findSharedRiskMatches(
          drugA,
          labelProhibition,
          drugB,
          labelRisk,
          [],
          "br"
        ).some((m) => m.riskId === "qt_prolongation")
      ).toBe(true);

      const labelNegatedPost = makeLabel(drugA, {
        warnings: ["QT prolongation was not observed at therapeutic doses."],
      });
      const labelRiskEn = makeLabel(drugB, {
        warnings: ["May cause QT prolongation."],
      });
      expect(
        findSharedRiskMatches(
          drugA,
          labelNegatedPost,
          drugB,
          labelRiskEn,
          [],
          "us"
        ).some((m) => m.riskId === "qt_prolongation")
      ).toBe(false);
    });

    it("prioritizes class boxed_warning and contraindications ahead of repetitive drug_interactions prose", () => {
      const drugA = makeDrug("DrugA");
      const nsaid = makeDrug("Ibuprofen");
      const padding = "Routine dosing adjustments may apply in general practice. ".repeat(8);

      const labelA = makeLabel(drugA, {
        drug_interactions: [
          `NSAIDs may be discussed in clinical pharmacology.${padding}NSAIDs were studied in healthy volunteers.${padding}NSAIDs are mentioned again in table notes.`,
        ],
        contraindications: [
          "Contraindicated with concomitant NSAIDs due to severe gastrointestinal bleeding risk.",
        ],
        boxed_warning: [
          "BOXED WARNING: Avoid concomitant use with NSAIDs.",
        ],
      });
      const labelNsaid = makeLabel(
        nsaid,
        {},
        { pharmClasses: ["Nonsteroidal Anti-inflammatory Drug"] }
      );

      const matches = findDirectionalMatches(
        drugA,
        labelA,
        nsaid,
        labelNsaid,
        "us"
      );
      const classMatches = matches.filter((m) => m.matchType === "class");

      expect(classMatches.length).toBeLessThanOrEqual(3);
      expect(classMatches[0]?.section).toBe("boxed_warning");
      expect(classMatches[1]?.section).toBe("contraindications");
    });

    it("deduplicates fullSectionText into report.sectionTexts and omits redundant top-level shared_risk fullSectionText", () => {
      const esc = makeDrug("Escitalopram");
      const azi = makeDrug("Azithromycin");
      const longWarning =
        "QT prolongation and torsades de pointes risk. ".repeat(40);

      const report = buildInteractionReport(
        [esc, azi],
        [
          makeLabel(esc, { warnings: [longWarning] }),
          makeLabel(azi, { warnings: [longWarning] }),
        ],
        "us"
      );

      const sharedMatch = report.pairs[0].matches.find(
        (m) => m.matchType === "shared_risk"
      );
      expect(sharedMatch).toBeDefined();
      expect(sharedMatch?.fullSectionText).toBeUndefined();
      expect(sharedMatch?.sharedRiskEvidence?.drugA.fullSectionText).toBeUndefined();
      expect(sharedMatch?.sharedRiskEvidence?.drugB.fullSectionText).toBeUndefined();
      const keyA = sharedMatch?.sharedRiskEvidence?.drugA.sectionTextKey;
      const keyB = sharedMatch?.sharedRiskEvidence?.drugB.sectionTextKey;
      expect(keyA).toBeTruthy();
      expect(keyB).toBeTruthy();
      expect(report.sectionTexts?.[keyA!]).toContain("QT prolongation");
      expect(report.sectionTexts?.[keyB!]).toContain("QT prolongation");
      expect(Object.keys(report.sectionTexts ?? {})).toHaveLength(2);
    });

    it("strips high-frequency BR salt prefixes/suffixes (Bissulfato de Clopidogrel, Carbonato de Lítio, Hemitartarato de Zolpidem, Esomeprazol Magnésico)", () => {
      const clopidogrel = makeDrug("Bissulfato de Clopidogrel", {
        rxcui: "",
        slug: "bissulfato-de-clopidogrel",
        normalizedName: "bissulfato de clopidogrel",
      });
      const omeprazol = makeDrug("Omeprazol", {
        rxcui: "",
        slug: "omeprazol",
        normalizedName: "omeprazol",
      });
      const litio = makeDrug("Carbonato de Lítio", {
        rxcui: "",
        slug: "carbonato-de-litio",
        normalizedName: "carbonato de lítio",
      });
      const ibuprofeno = makeDrug("Ibuprofeno", {
        rxcui: "",
        slug: "ibuprofeno",
        normalizedName: "ibuprofeno",
      });
      const zolpidem = makeDrug("Hemitartarato de Zolpidem", {
        rxcui: "",
        slug: "hemitartarato-de-zolpidem",
        normalizedName: "hemitartarato de zolpidem",
      });
      const esomeprazol = makeDrug("Esomeprazol Magnésico", {
        rxcui: "",
        slug: "esomeprazol-magnesico",
        normalizedName: "esomeprazol magnésico",
      });

      const clopReport = buildInteractionReport(
        [clopidogrel, omeprazol],
        [
          makeLabel(clopidogrel),
          makeLabel(omeprazol, {
            drug_interactions: [
              "Evitar uso concomitante com clopidogrel devido à redução da ativação pela CYP2C19.",
            ],
          }),
        ],
        "br"
      );
      expect(clopReport.pairs[0].matchType).toBe("direct");
      expect(clopReport.pairs[0].matches[0]?.primaryMatchedTerm.toLowerCase()).toBe(
        "clopidogrel"
      );

      const litioReport = buildInteractionReport(
        [litio, ibuprofeno],
        [
          makeLabel(litio),
          makeLabel(ibuprofeno, {
            drug_interactions: [
              "AINEs podem elevar os níveis plasmáticos de lítio e aumentar o risco de toxicidade.",
            ],
          }),
        ],
        "br"
      );
      expect(litioReport.pairs[0].matchType).toBe("direct");

      const zolpidemEsomepReport = buildInteractionReport(
        [zolpidem, esomeprazol],
        [
          makeLabel(zolpidem, {
            drug_interactions: [
              "Monitorar pacientes utilizando esomeprazol concomitantemente.",
            ],
          }),
          makeLabel(esomeprazol, {
            drug_interactions: [
              "Coadministração com zolpidem foi avaliada em estudos clínicos.",
            ],
          }),
        ],
        "br"
      );
      expect(zolpidemEsomepReport.pairs[0].matchType).toBe("direct");
      expect(zolpidemEsomepReport.pairs[0].matches).toHaveLength(2);
    });

    it("keeps allergy-only clause classified as cross_sensitivity even when a separate earlier clause in the excerpt says concomitant", () => {
      const clarithromycin = makeDrug("Clarithromycin");
      const ibuprofen = makeDrug("Ibuprofen");
      const text =
        "4.1 Concomitant use with strong CYP3A4 inhibitors is contraindicated. 4.2 Contraindicated in patients with hypersensitivity to ibuprofen.";

      const report = buildInteractionReport(
        [clarithromycin, ibuprofen],
        [
          makeLabel(clarithromycin, { contraindications: [text] }),
          makeLabel(ibuprofen),
        ],
        "us"
      );

      expect(report.pairs[0].matchType).toBe("cross_sensitivity");
      expect(report.pairs[0].matches[0]?.matchType).toBe("cross_sensitivity");
    });

    it("penalizes explicit non-interaction PK study excerpts below actionable interaction warnings in scoreDirectMatchExcerpt", () => {
      const negativePkExcerpt =
        "Coadministration with clarithromycin showed no clinically significant pharmacokinetic interaction and did not alter the pharmacokinetics of the study drug.";
      const negativePkPtExcerpt =
        "O uso concomitante não apresentou interação clinicamente significativa e não alterou a farmacocinética do fármaco.";
      const actionableExcerpt =
        "Concomitant use with clarithromycin increases drug concentrations and the risk of toxicity.";

      expect(scoreDirectMatchExcerpt(negativePkExcerpt)).toBeLessThan(0);
      expect(scoreDirectMatchExcerpt(negativePkPtExcerpt)).toBeLessThan(0);
      expect(scoreDirectMatchExcerpt(actionableExcerpt)).toBeGreaterThan(
        scoreDirectMatchExcerpt(negativePkExcerpt)
      );

      const deduped = deduplicateDirectMatches([
        {
          sourceDrugName: "DrugA",
          targetDrugName: "Clarithromycin",
          matchType: "direct",
          primaryMatchedTerm: "clarithromycin",
          section: "drug_interactions",
          sectionCategory: "interaction",
          sectionLabel: "Drug Interactions",
          excerpt: negativePkExcerpt,
          fullSectionText: `${negativePkExcerpt} ${actionableExcerpt}`,
          matchedTerms: ["clarithromycin"],
          sourceDailyMedUrl: null,
        },
        {
          sourceDrugName: "DrugA",
          targetDrugName: "Clarithromycin",
          matchType: "direct",
          primaryMatchedTerm: "clarithromycin",
          section: "drug_interactions",
          sectionCategory: "interaction",
          sectionLabel: "Drug Interactions",
          excerpt: actionableExcerpt,
          fullSectionText: `${negativePkExcerpt} ${actionableExcerpt}`,
          matchedTerms: ["clarithromycin"],
          sourceDailyMedUrl: null,
        },
      ]);

      expect(deduped).toHaveLength(1);
      expect(deduped[0].excerpt).toBe(actionableExcerpt);
      expect(deduped[0].additionalMentions).toBe(1);
    });

    it("suppresses passive/copula CYP negations in EN and PT-BR, guards combination-worded angioedema, strips BR prepositional salts, and aligns summary tier counts", () => {
      // 1. Passive/copula CYP negation in EN & PT-BR
      const pravastatin = makeDrug("Pravastatin");
      const clarithromycin = makeDrug("Clarithromycin");
      const rosuvastatin = makeDrug("Rosuvastatin");
      const clarCypLabel = makeLabel(clarithromycin, {
        drug_interactions: ["Clarithromycin is a potent CYP3A4 inhibitor."],
      });

      expect(
        findSharedRiskMatches(
          pravastatin,
          makeLabel(pravastatin, {
            drug_interactions: [
              "Pravastatin is not metabolized by cytochrome P450 3A4.",
            ],
          }),
          clarithromycin,
          clarCypLabel,
          [],
          "us"
        ).some((m) => m.riskId === "cyp3a4_overlap")
      ).toBe(false);

      expect(
        findSharedRiskMatches(
          rosuvastatin,
          makeLabel(rosuvastatin, {
            drug_interactions: [
              "Rosuvastatin is not a substrate for CYP3A4 and is not a CYP3A4 inhibitor.",
            ],
          }),
          clarithromycin,
          clarCypLabel,
          [],
          "us"
        ).some((m) => m.riskId === "cyp3a4_overlap")
      ).toBe(false);

      const clarPtLabel = makeLabel(clarithromycin, {
        drug_interactions: ["Claritromicina é um potente inibidor da CYP3A4."],
      });
      expect(
        findSharedRiskMatches(
          pravastatin,
          makeLabel(pravastatin, {
            drug_interactions: [
              "Pravastatina não é metabolizada pelo citocromo P450 3A4 e não é um inibidor da CYP3A4.",
            ],
          }),
          clarithromycin,
          clarPtLabel,
          [],
          "br"
        ).some((m) => m.riskId === "cyp3a4_overlap")
      ).toBe(false);

      // 2. Expanded concomitant guard keeps combination-worded angioedema as active interaction
      expect(
        hasCrossSensitivityCue(
          "Increased risk of angioedema in patients taking an ACE inhibitor with everolimus."
        )
      ).toBe(false);
      expect(
        hasCrossSensitivityCue(
          "Pacientes em combinação com sacubitril apresentam risco aumentado de angioedema."
        )
      ).toBe(false);

      // 3. BR prepositional salt suffixes ("de Sódio", "de Potássio") strip to root drug
      const valproato = makeDrug("Valproato de Sódio", {
        rxcui: "",
        slug: "valproato-de-sodio",
        normalizedName: "valproato de sódio",
      });
      const lamotrigina = makeDrug("Lamotrigina", {
        rxcui: "",
        slug: "lamotrigina",
        normalizedName: "lamotrigina",
      });
      const valpReport = buildInteractionReport(
        [valproato, lamotrigina],
        [
          makeLabel(valproato),
          makeLabel(lamotrigina, {
            drug_interactions: [
              "O valproato inibe a glicuronidação da lamotrigina e aumenta o risco de reações cutâneas graves.",
            ],
          }),
        ],
        "br"
      );
      expect(valpReport.pairs[0].matchType).toBe("direct");
      expect(valpReport.pairs[0].matches[0]?.primaryMatchedTerm.toLowerCase()).toBe(
        "valproato"
      );

      // 4. summary.sharedRiskPairs counts pairs with shared_risk matches even when direct/class hits also exist
      const simvastatin = makeDrug("Simvastatin");
      const comboReport = buildInteractionReport(
        [simvastatin, clarithromycin],
        [
          makeLabel(simvastatin, {
            drug_interactions: [
              "Concomitant clarithromycin is contraindicated due to myopathy.",
            ],
            warnings: ["Severe hepatotoxicity has been reported."],
          }),
          makeLabel(clarithromycin, {
            warnings: ["Hepatotoxicity and liver injury have been reported."],
          }),
        ],
        "us"
      );
      expect(comboReport.pairs[0].matchType).toBe("direct");
      expect(
        comboReport.pairs[0].matches.some((m) => m.matchType === "shared_risk")
      ).toBe(true);
      expect(comboReport.summary.directMentionPairs).toBe(1);
      expect(comboReport.summary.sharedRiskPairs).toBe(1);
    });

    it("scopes negation to the local clause so contrast clauses do not suppress positive Tier 3 risks", () => {
      const fluoxetine = makeDrug("Fluoxetine");
      const metoprolol = makeDrug("Metoprolol");
      const azithromycin = makeDrug("Azithromycin");
      const escitalopram = makeDrug("Escitalopram");

      // 1. "is not metabolized by CYP3A4, but is a strong CYP2D6 inhibitor" -> CYP3A4 negated, CYP2D6 fires
      const fluLabel = makeLabel(fluoxetine, {
        drug_interactions: [
          "Fluoxetine is not metabolized by CYP3A4, but is a strong CYP2D6 inhibitor.",
        ],
      });
      const metLabel = makeLabel(metoprolol, {
        drug_interactions: [
          "Metoprolol is primarily a CYP2D6 substrate and is metabolized by CYP3A4.",
        ],
      });
      const cypMatches = findSharedRiskMatches(
        fluoxetine,
        fluLabel,
        metoprolol,
        metLabel,
        [],
        "us"
      );
      expect(cypMatches.some((m) => m.riskId === "cyp3a4_overlap")).toBe(false);
      expect(cypMatches.some((m) => m.riskId === "cyp2d6_overlap")).toBe(true);

      // 2. Contrast conjunction "however" preserves QT prolongation risk
      const aziLabel = makeLabel(azithromycin, {
        warnings: [
          "Azithromycin does not inhibit CYP3A4, however QT prolongation has been reported.",
        ],
      });
      const escLabel = makeLabel(escitalopram, {
        warnings: ["May cause dose-dependent QT prolongation."],
      });
      const qtMatches = findSharedRiskMatches(
        azithromycin,
        aziLabel,
        escitalopram,
        escLabel,
        [],
        "us"
      );
      expect(qtMatches.some((m) => m.riskId === "qt_prolongation")).toBe(true);

      // 3. "Neither age nor dose reduction prevents hepatotoxicity" is NOT falsely negated,
      // while "Neither QT prolongation nor torsades de pointes" IS negated
      const hepSentence =
        "neither age nor dose reduction prevents hepatotoxicity";
      const hepIdx = hepSentence.indexOf("hepatotoxicity");
      expect(
        isLocallyNegated(hepSentence, hepIdx, hepIdx + "hepatotoxicity".length)
      ).toBe(false);

      const negQtSentence =
        "neither qt prolongation nor torsades de pointes was observed";
      const negQtIdx = negQtSentence.indexOf("qt prolongation");
      expect(
        isLocallyNegated(
          negQtSentence,
          negQtIdx,
          negQtIdx + "qt prolongation".length
        )
      ).toBe(true);
    });

    it("excludes pure negative PK study mentions while retaining mixed sentences with real warnings", () => {
      const drugA = makeDrug("Omeprazole");
      const drugB = makeDrug("Clarithromycin");

      // Pure negative EN statement -> excluded (no false crimson Direct mention)
      const pureNegEn = buildInteractionReport(
        [drugA, drugB],
        [
          makeLabel(drugA, {
            drug_interactions: [
              "Coadministration with clarithromycin showed no clinically significant pharmacokinetic interaction and did not alter the pharmacokinetics of omeprazole.",
            ],
          }),
          makeLabel(drugB),
        ],
        "us"
      );
      expect(pureNegEn.pairs[0].status).toBe("no_mention_found");
      expect(pureNegEn.pairs[0].matches).toHaveLength(0);

      // Pure negative PT-BR statement -> excluded
      const pureNegPt = buildInteractionReport(
        [drugA, drugB],
        [
          makeLabel(drugA, {
            drug_interactions: [
              "O uso concomitante com clarithromycin não apresentou interação clinicamente significativa e não alterou a farmacocinética.",
            ],
          }),
          makeLabel(drugB),
        ],
        "br"
      );
      expect(pureNegPt.pairs[0].status).toBe("no_mention_found");
      expect(pureNegPt.pairs[0].matches).toHaveLength(0);

      // Mixed sentence with contrast + warning -> retained as direct mention
      const mixedWarning = buildInteractionReport(
        [drugA, drugB],
        [
          makeLabel(drugA, {
            drug_interactions: [
              "Coadministration with clarithromycin showed no clinically significant pharmacokinetic interaction, but monitor patients for increased bleeding risk.",
            ],
          }),
          makeLabel(drugB),
        ],
        "us"
      );
      expect(mixedWarning.pairs[0].status).toBe("mention_found");
      expect(mixedWarning.pairs[0].matchType).toBe("direct");
      expect(mixedWarning.pairs[0].matches).toHaveLength(1);
    });

    it("excludes adverse_reactions from Tier 3 shared risks and matches PT 'sangramento gastrointestinal' in warnings", () => {
      const drugA = makeDrug("DrugA");
      const drugB = makeDrug("DrugB");

      // Postmarketing adverse_reactions-only hemorrhage must NOT trigger bleeding_risk
      const arOnly = findSharedRiskMatches(
        drugA,
        makeLabel(drugA, {
          adverse_reactions: ["Rare postmarketing conjunctival hemorrhage."],
        }),
        drugB,
        makeLabel(drugB, {
          adverse_reactions: ["Postmarketing vaginal hemorrhage reported."],
        }),
        [],
        "us"
      );
      expect(arOnly).toHaveLength(0);

      // PT "sangramento gastrointestinal" spelling in warnings triggers bleeding_risk
      const ptBleeding = findSharedRiskMatches(
        drugA,
        makeLabel(drugA, {
          warnings: ["Pode aumentar o risco de sangramento gastrointestinal grave."],
        }),
        drugB,
        makeLabel(drugB, {
          warnings: ["Monitorar sinais de sangramento gastrointestinal durante o uso."],
        }),
        [],
        "br"
      );
      expect(ptBleeding.some((m) => m.riskId === "bleeding_risk")).toBe(true);
    });

    it("guards inorganic mineral salts from bare counterion direct matches while preserving Lithium Carbonate and Warfarin Sodium stripping", () => {
      // 1. Atorvastatin + Calcium Carbonate must NOT match "atorvastatin calcium" or "calcium channel blockers"
      const atorvastatin = makeDrug("Atorvastatin");
      const calciumCarbonate = makeDrug("Calcium Carbonate", {
        normalizedName: "calcium carbonate",
      });
      const atorvCalcReport = buildInteractionReport(
        [atorvastatin, calciumCarbonate],
        [
          makeLabel(atorvastatin, {
            drug_interactions: [
              "Atorvastatin calcium exposure may increase when coadministered with calcium channel blockers.",
            ],
          }),
          makeLabel(calciumCarbonate),
        ],
        "us"
      );
      expect(atorvCalcReport.pairs[0].status).toBe("no_mention_found");
      expect(atorvCalcReport.pairs[0].matches).toHaveLength(0);

      // 2. Warfarin + Sodium Bicarbonate must NOT match "warfarin sodium"
      const warfarin = makeDrug("Warfarin");
      const sodiumBicarb = makeDrug("Sodium Bicarbonate", {
        normalizedName: "sodium bicarbonate",
      });
      const warfBicarbReport = buildInteractionReport(
        [warfarin, sodiumBicarb],
        [
          makeLabel(warfarin, {
            drug_interactions: [
              "Warfarin sodium dosage should be individualized based on INR monitoring.",
            ],
          }),
          makeLabel(sodiumBicarb),
        ],
        "us"
      );
      expect(warfBicarbReport.pairs[0].status).toBe("no_mention_found");
      expect(warfBicarbReport.pairs[0].matches).toHaveLength(0);

      // 3. BR: Carbonato de Cálcio must NOT match "bloqueadores dos canais de cálcio"
      const carbonatoCalcio = makeDrug("Carbonato de Cálcio", {
        rxcui: "",
        slug: "carbonato-de-calcio",
        normalizedName: "carbonato de cálcio",
      });
      const sinvastatina = makeDrug("Sinvastatina", {
        rxcui: "",
        slug: "sinvastatina",
        normalizedName: "sinvastatina",
      });
      const brCalcReport = buildInteractionReport(
        [carbonatoCalcio, sinvastatina],
        [
          makeLabel(carbonatoCalcio),
          makeLabel(sinvastatina, {
            drug_interactions: [
              "O uso concomitante com bloqueadores dos canais de cálcio pode aumentar o risco de miopatia.",
            ],
          }),
        ],
        "br"
      );
      expect(brCalcReport.pairs[0].status).toBe("no_mention_found");
      expect(brCalcReport.pairs[0].matches).toHaveLength(0);

      // 4. Lithium Carbonate (US) and Carbonato de Lítio (BR) MUST still strip to lithium/litio
      const lithiumCarbonate = makeDrug("Lithium Carbonate", {
        normalizedName: "lithium carbonate",
      });
      const ibuprofen = makeDrug("Ibuprofen");
      const usLithiumReport = buildInteractionReport(
        [lithiumCarbonate, ibuprofen],
        [
          makeLabel(lithiumCarbonate),
          makeLabel(ibuprofen, {
            drug_interactions: [
              "NSAIDs can increase plasma lithium levels and reduce renal lithium clearance.",
            ],
          }),
        ],
        "us"
      );
      expect(usLithiumReport.pairs[0].matchType).toBe("direct");
      expect(
        usLithiumReport.pairs[0].matches[0]?.primaryMatchedTerm.toLowerCase()
      ).toBe("lithium");

      // 5. Warfarin Sodium still strips to warfarin
      const warfarinSodium = makeDrug("Warfarin Sodium", {
        normalizedName: "warfarin sodium",
      });
      const warfSodReport = buildInteractionReport(
        [warfarinSodium, ibuprofen],
        [
          makeLabel(warfarinSodium),
          makeLabel(ibuprofen, {
            drug_interactions: [
              "Concomitant ibuprofen with warfarin increases gastrointestinal bleeding risk.",
            ],
          }),
        ],
        "us"
      );
      expect(warfSodReport.pairs[0].matchType).toBe("direct");
    });

    it("retains semicolon-joined PK-negative / PD-positive warnings and rescues late warnings past early negative PK mentions", () => {
      const escitalopram = makeDrug("Escitalopram");
      const warfarin = makeDrug("Warfarin");

      // 1. Semicolon-joined contrast clause must NOT be truncated before "; however, ... bleeding ... monitor"
      const semicolonReport = buildInteractionReport(
        [escitalopram, warfarin],
        [
          makeLabel(escitalopram, {
            drug_interactions: [
              "Escitalopram did not alter the pharmacokinetics of warfarin; however, because both drugs increase bleeding risk, monitor INR closely.",
            ],
          }),
          makeLabel(warfarin),
        ],
        "us"
      );
      expect(semicolonReport.pairs[0].status).toBe("mention_found");
      expect(semicolonReport.pairs[0].matchType).toBe("direct");
      expect(semicolonReport.pairs[0].matches[0]?.excerpt).toContain(
        "bleeding risk"
      );

      // 2. Late Tier 1 direct warning survives 7 early pure-negative PK mentions (past maxExcerpts=6)
      const padding =
        "Routine clinical pharmacology notes are provided for reference across healthy volunteer studies. ".repeat(
          6
        );
      const earlyNegativeDirect = Array.from(
        { length: 7 },
        (_, i) =>
          `Study ${i + 1}: Coadministration with warfarin showed no clinically significant pharmacokinetic interaction.${padding}`
      ).join(" ");
      const lateDirectWarning =
        "Clinical Warning: Concomitant use with warfarin is contraindicated without close INR monitoring due to bleeding risk.";

      const lateDirectReport = buildInteractionReport(
        [escitalopram, warfarin],
        [
          makeLabel(escitalopram, {
            drug_interactions: [`${earlyNegativeDirect} ${lateDirectWarning}`],
          }),
          makeLabel(warfarin),
        ],
        "us"
      );
      expect(lateDirectReport.pairs[0].status).toBe("mention_found");
      expect(lateDirectReport.pairs[0].matchType).toBe("direct");
      expect(lateDirectReport.pairs[0].matches[0]?.excerpt).toContain(
        "bleeding risk"
      );

      // 3. Late Tier 2 class warning survives 5 early pure-negative PK mentions (past old maxExcerpts=4)
      const ibuprofen = makeDrug("Ibuprofen");
      const earlyNegativeClass = Array.from(
        { length: 5 },
        (_, i) =>
          `Study ${i + 1}: Coadministration with NSAIDs showed no significant pharmacokinetic interaction.${padding}`
      ).join(" ");
      const lateClassWarning =
        "Concomitant use of NSAIDs increases the risk of severe gastrointestinal bleeding and requires monitoring.";

      const lateClassReport = buildInteractionReport(
        [escitalopram, ibuprofen],
        [
          makeLabel(
            escitalopram,
            {
              drug_interactions: [`${earlyNegativeClass} ${lateClassWarning}`],
            },
            { pharmClasses: ["Selective Serotonin Reuptake Inhibitor"] }
          ),
          makeLabel(
            ibuprofen,
            {},
            { pharmClasses: ["Nonsteroidal Anti-inflammatory Drug"] }
          ),
        ],
        "us"
      );
      expect(lateClassReport.pairs[0].status).toBe("mention_found");
      expect(lateClassReport.pairs[0].matchType).toBe("class");
      expect(lateClassReport.pairs[0].matches[0]?.excerpt).toContain(
        "gastrointestinal bleeding"
      );
    });

    it("does not cross-reference two entries resolving to the same canonical slug/label", () => {
      const sertralina = makeDrug("Sertralina", {
        rxcui: "",
        slug: "sertralina",
        normalizedName: "sertralina",
      });
      const sertralinaHcl = makeDrug("Cloridrato De Sertralina", {
        rxcui: "",
        slug: "cloridrato-de-sertralina",
        normalizedName: "cloridrato de sertralina",
      });

      const sharedSections = {
        drug_interactions: [
          "A coadministração de sertralina com outros agentes serotoninérgicos aumenta o risco de síndrome serotoninérgica.",
        ],
      };

      const report = buildInteractionReport(
        [sertralina, sertralinaHcl],
        [
          makeLabel(sertralina, sharedSections, {
            slug: "cloridrato-de-sertralina",
            setId: "cloridrato-de-sertralina",
            genericNames: ["Cloridrato de Sertralina"],
          }),
          makeLabel(sertralinaHcl, sharedSections, {
            slug: "cloridrato-de-sertralina",
            setId: "cloridrato-de-sertralina",
            genericNames: ["Cloridrato de Sertralina"],
          }),
        ],
        "br"
      );

      expect(report.pairs).toHaveLength(0);
      expect(report.summary.totalPairs).toBe(0);
      expect(report.summary.pairsWithMentions).toBe(0);
      expect(report.summary.directMentionPairs).toBe(0);
    });
  });
});
