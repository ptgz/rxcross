import { describe, expect, it } from "vitest";
import { translations } from "@/lib/i18n";
import { buildInteractionReport } from "@/lib/interactions";
import {
  getClassSearchTermGroups,
  identifyCuratedPharmClasses,
  inferPortuguesePharmClasses,
} from "@/lib/pharm-classes";
import type { DrugLabelRecord, SelectedDrug } from "@/lib/types";

function makeDrug(
  name: string,
  overrides: Partial<SelectedDrug> = {}
): SelectedDrug {
  const normalized = name.toLowerCase();
  return {
    rxcui: overrides.rxcui ?? `rxcui-${normalized}`,
    name,
    normalizedName: overrides.normalizedName ?? normalized,
    ...overrides,
  };
}

function makeLabel(
  drug: SelectedDrug,
  overrides: Partial<DrugLabelRecord> = {}
): DrugLabelRecord {
  return {
    queryName: drug.name,
    rxcui: drug.rxcui,
    found: true,
    genericNames: [drug.normalizedName],
    brandNames: [],
    pharmClasses: [],
    setId: `set-${drug.normalizedName}`,
    dailyMedUrl: `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${drug.normalizedName}`,
    hasBoxedWarning: false,
    boxedWarningText: null,
    sections: {
      drug_interactions: [],
      warnings: [],
      contraindications: [],
      boxed_warning: [],
      adverse_reactions: [],
    },
    ...overrides,
  };
}

describe("PDE5 class coverage & therapeutic duplication", () => {
  it("expands PDE5 inhibitor class search terms in EN and PT-BR", () => {
    const usGroups = getClassSearchTermGroups(
      ["Phosphodiesterase 5 Inhibitor"],
      "us"
    );
    expect(usGroups).toHaveLength(1);
    expect(usGroups[0].terms).toEqual(
      expect.arrayContaining([
        "PDE5 inhibitor",
        "PDE5 inhibitors",
        "PDE-5 inhibitor",
        "phosphodiesterase type 5",
        "phosphodiesterase-5",
      ])
    );

    const inferredBr = inferPortuguesePharmClasses([
      "Sildenafila",
      "Tadalafila",
      "Vardenafila",
      "Avanafila",
      "Lodenafila",
    ]);
    expect(inferredBr).toEqual(["Inibidor da PDE5"]);

    const brGroups = getClassSearchTermGroups(inferredBr, "br");
    expect(brGroups).toHaveLength(1);
    expect(brGroups[0].terms).toEqual(
      expect.arrayContaining([
        "inibidor da PDE5",
        "inibidores da PDE5",
        "inibidor da PDE-5",
        "inibidores da PDE-5",
        "fosfodiesterase tipo 5",
        "fosfodiesterase-5",
      ])
    );
  });

  it("flags Sildenafil + Tadalafil (US/EN) as therapeutic duplication even when labels do not cite each other", () => {
    const sildenafil = makeDrug("Sildenafil");
    const tadalafil = makeDrug("Tadalafil");

    const sildenafilLabel = makeLabel(sildenafil, {
      pharmClasses: ["Phosphodiesterase 5 Inhibitor"],
      sections: {
        drug_interactions: ["Concomitant nitrates are contraindicated."],
        warnings: ["Evaluate cardiovascular status before prescribing."],
        contraindications: [],
        boxed_warning: [],
      },
    });
    const tadalafilLabel = makeLabel(tadalafil, {
      pharmClasses: ["Phosphodiesterase 5 Inhibitor"],
      sections: {
        drug_interactions: ["Potent CYP3A4 inhibitors increase exposure."],
        warnings: ["Avoid use with guanylate cyclase stimulators."],
        contraindications: [],
        boxed_warning: [],
      },
    });

    const report = buildInteractionReport(
      [sildenafil, tadalafil],
      [sildenafilLabel, tadalafilLabel],
      "us"
    );

    expect(report.pairs).toHaveLength(1);
    const pair = report.pairs[0];
    expect(pair.status).toBe("mention_found");
    expect(pair.matchType).toBe("class");

    const dupMatches = pair.matches.filter((m) => m.isTherapeuticDuplication);
    expect(dupMatches).toHaveLength(1);
    expect(dupMatches[0].matchedClass).toBe("PDE5 Inhibitor");
    expect(dupMatches[0].excerpt).toBe(
      "Therapeutic duplication (same class: PDE5 Inhibitor) — taking two drugs from the same pharmacologic class increases the risk of additive adverse effects without clear clinical benefit. Consult a clinician or pharmacist."
    );
  });

  it("flags Sildenafila + Tadalafila (BR/PT-BR) as therapeutic duplication even when bulas do not cite each other", () => {
    const sildenafila = makeDrug("Sildenafila", { rxcui: "", slug: "sildenafila" });
    const tadalafila = makeDrug("Tadalafila", { rxcui: "", slug: "tadalafila" });

    const sildenafilaLabel = makeLabel(sildenafila, {
      slug: "sildenafila",
      pharmClasses: inferPortuguesePharmClasses(["Citrato de Sildenafila"]),
      sections: {
        drug_interactions: ["Contraindicado com nitratos orgânicos."],
        warnings: [],
        contraindications: [],
        boxed_warning: [],
      },
    });
    const tadalafilaLabel = makeLabel(tadalafila, {
      slug: "tadalafila",
      pharmClasses: inferPortuguesePharmClasses(["Tadalafila"]),
      sections: {
        drug_interactions: ["Inibidores potentes da CYP3A4 podem aumentar a exposição."],
        warnings: [],
        contraindications: [],
        boxed_warning: [],
      },
    });

    const report = buildInteractionReport(
      [sildenafila, tadalafila],
      [sildenafilaLabel, tadalafilaLabel],
      "br"
    );

    expect(report.pairs).toHaveLength(1);
    const pair = report.pairs[0];
    expect(pair.status).toBe("mention_found");
    expect(pair.matchType).toBe("class");

    const dupMatches = pair.matches.filter((m) => m.isTherapeuticDuplication);
    expect(dupMatches).toHaveLength(1);
    expect(dupMatches[0].matchedClass).toBe("Inibidor da PDE5");
    expect(dupMatches[0].excerpt).toBe(
      "Duplicidade terapêutica (mesma classe: Inibidor da PDE5) — combinar dois medicamentos da mesma classe aumenta o risco de efeitos adversos aditivos sem benefício clínico claro. Consulte um médico ou farmacêutico."
    );
  });

  it("flags other same-class pairs like Ibuprofeno + Naproxeno and Fluoxetine + Sertraline once per shared class", () => {
    const ibuprofeno = makeDrug("Ibuprofeno", { rxcui: "", slug: "ibuprofeno" });
    const naproxeno = makeDrug("Naproxeno", { rxcui: "", slug: "naproxeno" });

    const brReport = buildInteractionReport(
      [ibuprofeno, naproxeno],
      [
        makeLabel(ibuprofeno, { pharmClasses: [] }),
        makeLabel(naproxeno, { pharmClasses: [] }),
      ],
      "br"
    );

    expect(brReport.pairs[0].status).toBe("mention_found");
    expect(brReport.pairs[0].matchType).toBe("class");
    const brDup = brReport.pairs[0].matches.filter(
      (m) => m.isTherapeuticDuplication
    );
    expect(brDup).toHaveLength(1);
    expect(brDup[0].matchedClass).toBe(
      "Anti-inflamatório não esteroidal (AINE)"
    );

    const fluoxetine = makeDrug("Fluoxetine");
    const sertraline = makeDrug("Sertraline");

    const usReport = buildInteractionReport(
      [fluoxetine, sertraline],
      [
        makeLabel(fluoxetine, {
          pharmClasses: ["Selective Serotonin Reuptake Inhibitor"],
        }),
        makeLabel(sertraline, {
          pharmClasses: ["Selective Serotonin Reuptake Inhibitor"],
        }),
      ],
      "us"
    );

    expect(usReport.pairs[0].status).toBe("mention_found");
    const usDup = usReport.pairs[0].matches.filter(
      (m) => m.isTherapeuticDuplication
    );
    expect(usDup).toHaveLength(1);
    expect(usDup[0].matchedClass).toBe("SSRI");
  });

  it("does not falsely trigger therapeutic duplication for unrelated drugs", () => {
    const metformin = makeDrug("Metformin");
    const omeprazole = makeDrug("Omeprazole");

    const report = buildInteractionReport(
      [metformin, omeprazole],
      [
        makeLabel(metformin, { pharmClasses: ["Biguanide"] }),
        makeLabel(omeprazole, { pharmClasses: ["Proton Pump Inhibitor"] }),
      ],
      "us"
    );

    expect(report.pairs).toHaveLength(1);
    expect(report.pairs[0].status).toBe("no_mention_found");
    expect(report.pairs[0].matchType).toBe("none");
    expect(report.pairs[0].matches).toHaveLength(0);
  });

  it("uses cautious zero-results copy in EN and PT-BR", () => {
    expect(translations.us.results.noMentionAfter).toContain(
      "does not guarantee the combination is safe"
    );
    expect(translations.br.results.noMentionAfter).toContain(
      "não garante que a combinação seja segura"
    );
  });

  it("enforces word boundaries so substring traps like 'apomorfina' and 'Antimigraine' are not misclassified", () => {
    expect(inferPortuguesePharmClasses(["Apomorfina", "Cloridrato de Apomorfina"])).toEqual([]);
    expect(
      identifyCuratedPharmClasses(["Apomorfina"], [], "br")
    ).toEqual([]);

    expect(
      identifyCuratedPharmClasses(["Sumatriptan"], ["Antimigraine Agent"], "us")
    ).toEqual([]);

    const antimigraineGroups = getClassSearchTermGroups(["Antimigraine Agent"], "us");
    expect(antimigraineGroups).toEqual([
      { className: "Antimigraine Agent", terms: ["Antimigraine Agent"] },
    ]);
  });
});
