import { afterEach, describe, expect, it, vi } from "vitest";
import { buildInteractionReport } from "@/lib/interactions";
import { fetchOpenFdaLabel } from "@/lib/openfda";
import type { SelectedDrug } from "@/lib/types";

const warfarinDrug: SelectedDrug = {
  rxcui: "11289",
  name: "Warfarin",
  normalizedName: "warfarin",
};

const warfarinSodiumDrug: SelectedDrug = {
  rxcui: "855288",
  name: "Warfarin Sodium",
  normalizedName: "warfarin sodium",
};

describe("openFDA client (fetchOpenFdaLabel)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("extracts sections, EPC classes, and DailyMed URL on normal label lookup", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              set_id: "abc-123-setid",
              effective_time: "20250201",
              openfda: {
                generic_name: ["WARFARIN SODIUM"],
                brand_name: ["COUMADIN"],
                pharm_class_epc: ["Vitamin K Antagonist [EPC]"],
                manufacturer_name: ["Bristol-Myers Squibb"],
              },
              drug_interactions: ["  Avoid   concomitant NSAIDs. "],
              warnings: ["Bleeding risk."],
              warnings_and_cautions: ["Monitor INR closely."],
              contraindications: ["Active bleeding."],
              boxed_warning: ["WARNING: BLEEDING RISK"],
              adverse_reactions: ["Hemorrhage"],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(record.found).toBe(true);
    expect(record.setId).toBe("abc-123-setid");
    expect(record.dailyMedUrl).toBe(
      "https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=abc-123-setid"
    );
    expect(record.genericNames).toEqual(["WARFARIN SODIUM"]);
    expect(record.brandNames).toEqual(["COUMADIN"]);
    expect(record.pharmClasses).toEqual(["Vitamin K Antagonist"]);
    expect(record.manufacturer).toBe("Bristol-Myers Squibb");
    expect(record.hasBoxedWarning).toBe(true);
    expect(record.boxedWarningText).toBe("WARNING: BLEEDING RISK");
    expect(record.sections.drug_interactions).toEqual(["Avoid concomitant NSAIDs."]);
    expect(record.sections.warnings).toEqual(["Bleeding risk.", "Monitor INR closely."]);
    expect(record.sections.contraindications).toEqual(["Active bleeding."]);
    expect(record.sections.adverse_reactions).toBeUndefined();
  });

  it("falls back to salt-stripped generic name when exact salt queries return 404", async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const search = new URL(String(input)).searchParams.get("search") ?? "";
      if (
        search === 'openfda.generic_name:"warfarin" AND _exists_:drug_interactions'
      ) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "salt-fallback-id",
                  openfda: {
                    generic_name: ["WARFARIN"],
                  },
                  drug_interactions: ["Concomitant aspirin increases bleeding risk."],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinSodiumDrug);

    const searches = fetchMock.mock.calls.map(([u]) =>
      new URL(String(u)).searchParams.get("search")
    );
    expect(searches).toEqual([
      'openfda.generic_name.exact:"WARFARIN SODIUM" AND _exists_:drug_interactions',
      'openfda.generic_name:"warfarin sodium" AND _exists_:drug_interactions',
      'openfda.generic_name:"warfarin" AND _exists_:drug_interactions',
    ]);
    expect(record.found).toBe(true);
    expect(record.setId).toBe("salt-fallback-id");
  });

  it("returns NOT_FOUND when all fallback attempts return 404", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(new Response(null, { status: 404 })));
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("NOT_FOUND");
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it("returns RATE_LIMITED immediately on HTTP 429", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("RATE_LIMITED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns UPSTREAM_ERROR on 5xx responses", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(new Response(null, { status: 503 })));
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("UPSTREAM_ERROR");
  });

  it("short-circuits immediately on HTTP 403 and returns UPSTREAM_ERROR", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("UPSTREAM_ERROR");
  });

  it("short-circuits immediately on HTTP 401 and returns UPSTREAM_ERROR", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("UPSTREAM_ERROR");
  });

  it("preserves UPSTREAM_ERROR when an earlier 503 is followed by 404 fallbacks", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementation(() => Promise.resolve(new Response(null, { status: 404 })));
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("UPSTREAM_ERROR");
  });

  it("returns UPSTREAM_ERROR on fetch timeout or abort", async () => {
    const timeoutErr = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    const fetchMock = vi.fn().mockRejectedValue(timeoutErr);
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("UPSTREAM_ERROR");
  });

  it("stops sequential fallbacks once the shared 10s timeout budget is exceeded", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");

    const fetchMock = vi.fn().mockImplementation(async () => {
      // First attempt takes 6s (leaving 4s), second attempt takes 5s (exhausting the 10s budget)
      now += fetchMock.mock.calls.length === 1 ? 6_000 : 5_000;
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(timeoutSpy).toHaveBeenNthCalledWith(1, 8_000);
    expect(timeoutSpy).toHaveBeenNthCalledWith(2, 4_000);
    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("UPSTREAM_ERROR");
  });

  it("rejects empty, over-length, or control-character drug terms without calling fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const invalidInputs: SelectedDrug[] = [
      { rxcui: "1", name: "   ", normalizedName: "   " },
      { rxcui: "2", name: "a".repeat(101), normalizedName: "a".repeat(101) },
      { rxcui: "3", name: "warfarin\n&limit=100", normalizedName: "warfarin\n&limit=100" },
      { rxcui: "4", name: "warfarin\0", normalizedName: "warfarin\0" },
      { rxcui: "5", name: '"""', normalizedName: '"""' },
    ];

    for (const drug of invalidInputs) {
      const record = await fetchOpenFdaLabel(drug);
      expect(record.found).toBe(false);
      expect(record.errorCode).toBe("NOT_FOUND");
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("encodes reserved URL characters in drug terms with encodeURIComponent", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchOpenFdaLabel({
      rxcui: "999",
      name: "Vitamin B12 & Folate + Zinc",
      normalizedName: "vitamin b12 & folate + zinc",
    });

    expect(fetchMock).toHaveBeenCalled();
    const calledUrls = fetchMock.mock.calls.map(([u]) => String(u));
    const expectedExpr = 'openfda.generic_name:"vitamin b12 & folate + zinc"';
    const matchingUrl = calledUrls.find((u) =>
      u.includes(`search=${encodeURIComponent(expectedExpr)}&`)
    );
    expect(matchingUrl).toBeDefined();
    const parsed = new URL(matchingUrl!);
    expect(parsed.searchParams.get("limit")).toBe("5");
    expect(parsed.searchParams.get("search")).toBe(expectedExpr);
  });

  it("selects the richest candidate out of limit=5 results instead of an empty first label", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              set_id: "empty-repackager",
              openfda: { generic_name: ["WARFARIN"] },
            },
            {
              set_id: "partial-otc",
              openfda: { generic_name: ["WARFARIN"] },
              warnings: ["Bleeding risk."],
            },
            {
              set_id: "full-rx-label",
              openfda: {
                generic_name: ["WARFARIN SODIUM"],
                pharm_class_epc: ["Vitamin K Antagonist [EPC]"],
              },
              drug_interactions: ["Avoid concomitant NSAIDs."],
              warnings: ["Monitor INR."],
              contraindications: ["Active bleeding."],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(record.found).toBe(true);
    expect(record.setId).toBe("full-rx-label");
    expect(record.sections.drug_interactions).toEqual(["Avoid concomitant NSAIDs."]);
  });

  it("returns found: false (NOT_FOUND) when all 5 clinical sections are empty so pairs become incomplete_data", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "empty-sections-only",
                openfda: { generic_name: ["WARFARIN"] },
                drug_interactions: ["   "],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const warfarinRecord = await fetchOpenFdaLabel(warfarinDrug);
    expect(warfarinRecord.found).toBe(false);
    expect(warfarinRecord.errorCode).toBe("NOT_FOUND");

    const ibuprofenDrug: SelectedDrug = {
      rxcui: "5640",
      name: "Ibuprofen",
      normalizedName: "ibuprofen",
    };
    const ibuprofenRecord = {
      ...warfarinRecord,
      queryName: "Ibuprofen",
      rxcui: "5640",
      found: true,
      errorCode: undefined,
      sections: {
        drug_interactions: ["Monitor renal function."],
        warnings: [],
        contraindications: [],
        boxed_warning: [],
        adverse_reactions: [],
      },
    };

    const report = buildInteractionReport(
      [warfarinDrug, ibuprofenDrug],
      [warfarinRecord, ibuprofenRecord],
      "us"
    );
    expect(report.pairs[0].status).toBe("incomplete_data");
    expect(report.pairs[0].missingLabels).toEqual(["Warfarin"]);
  });

  it("prefers a plain single-ingredient label over a longer combination label with a boxed_warning", async () => {
    const acetaminophenDrug: SelectedDrug = {
      rxcui: "161",
      name: "Acetaminophen",
      normalizedName: "acetaminophen",
    };

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              set_id: "opioid-combo-setid",
              openfda: {
                generic_name: ["HYDROCODONE BITARTRATE AND ACETAMINOPHEN"],
                rxcui: ["857005"],
              },
              boxed_warning: [
                "WARNING: ADDICTION, ABUSE, AND MISUSE; LIFE-THREATENING RESPIRATORY DEPRESSION; ACCIDENTAL INGESTION.",
              ],
              drug_interactions: [
                "Concomitant use with benzodiazepines or other CNS depressants may result in profound sedation, respiratory depression, coma, and death.",
              ],
              warnings: ["Opioid risks and hepatotoxicity warnings."],
              contraindications: ["Significant respiratory depression."],
            },
            {
              set_id: "plain-acetaminophen-setid",
              openfda: {
                generic_name: ["ACETAMINOPHEN"],
                rxcui: ["161"],
              },
              warnings: ["Liver warning: severe liver damage may occur if you take more than 4,000 mg in 24 hours."],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(acetaminophenDrug);

    expect(record.found).toBe(true);
    expect(record.setId).toBe("plain-acetaminophen-setid");
    expect(record.hasBoxedWarning).toBe(false);
    expect(record.genericNames).toEqual(["ACETAMINOPHEN"]);
  });

  it("returns found: false (NOT_FOUND) when only adverse_reactions is populated", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "adverse-only-setid",
                openfda: { generic_name: ["WARFARIN"] },
                adverse_reactions: ["Nausea, headache, and mild bruising."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinDrug);

    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("NOT_FOUND");
  });

  it("ranks plain single-ingredient Acetaminophen ahead of an opioid combo even when the combo carries the RxCUI", async () => {
    const acetaminophenDrug: SelectedDrug = {
      rxcui: "161",
      name: "Acetaminophen",
      normalizedName: "acetaminophen",
    };

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              set_id: "combo-with-rxcui",
              openfda: {
                generic_name: ["HYDROCODONE BITARTRATE AND ACETAMINOPHEN"],
                rxcui: ["161"],
              },
              boxed_warning: ["WARNING: OPIOID ADDICTION."],
              drug_interactions: ["CNS depressants interaction."],
            },
            {
              set_id: "plain-no-rxcui",
              openfda: {
                generic_name: ["ACETAMINOPHEN"],
              },
              warnings: ["Severe liver damage warning."],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(acetaminophenDrug);

    expect(record.found).toBe(true);
    expect(record.setId).toBe("plain-no-rxcui");
    expect(record.hasBoxedWarning).toBe(false);
    const firstSearch = new URL(String(fetchMock.mock.calls[0]?.[0])).searchParams.get("search");
    expect(firstSearch).toBe(
      'openfda.generic_name.exact:"ACETAMINOPHEN" AND _exists_:drug_interactions'
    );
  });

  it("keeps trying remaining attempts if an earlier attempt only returns multi-ingredient combos for a single-ingredient target", async () => {
    const acetaminophenDrug: SelectedDrug = {
      rxcui: "161",
      name: "Acetaminophen",
      normalizedName: "acetaminophen",
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "combo-only-setid",
                openfda: {
                  generic_name: ["HYDROCODONE BITARTRATE AND ACETAMINOPHEN"],
                  rxcui: ["161"],
                },
                boxed_warning: ["WARNING: OPIOID."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "plain-fallback-setid",
                openfda: {
                  generic_name: ["ACETAMINOPHEN"],
                },
                warnings: ["Liver warning."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(acetaminophenDrug);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(record.found).toBe(true);
    expect(record.setId).toBe("plain-fallback-setid");
    expect(record.hasBoxedWarning).toBe(false);
  });

  it("resolves reversed-order and salted US MIN combos via order-independent Lucene AND fallback", async () => {
    const minDrug: SelectedDrug = {
      rxcui: "999999",
      name: "Hydrochlorothiazide / Losartan",
      normalizedName: "hydrochlorothiazide / losartan",
    };

    const fetchMock = vi.fn().mockImplementation((input: string | URL) => {
      const search = new URL(String(input)).searchParams.get("search") ?? "";
      if (
        search ===
        'openfda.generic_name:"hydrochlorothiazide" AND openfda.generic_name:"losartan"'
      ) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "losartan-hctz-setid",
                  openfda: {
                    generic_name: ["LOSARTAN POTASSIUM AND HYDROCHLOROTHIAZIDE"],
                  },
                  warnings: ["Fetal toxicity."],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(minDrug);

    expect(record.found).toBe(true);
    expect(record.setId).toBe("losartan-hctz-setid");
    expect(record.genericNames).toEqual([
      "LOSARTAN POTASSIUM AND HYDROCHLOROTHIAZIDE",
    ]);
  });

  it("infers English pharmClasses when openfda.pharm_class_epc is absent or incomplete (real openFDA payloads)", async () => {
    const escitalopramDrug: SelectedDrug = {
      rxcui: "321988",
      name: "Escitalopram",
      normalizedName: "escitalopram",
    };

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              set_id: "esc-no-epc",
              openfda: {
                generic_name: ["ESCITALOPRAM"],
              },
              drug_interactions: ["Monitor bleeding risk with NSAIDs."],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const escRecord = await fetchOpenFdaLabel(escitalopramDrug);
    expect(escRecord.found).toBe(true);
    expect(escRecord.pharmClasses).toEqual(["SSRI"]);

    // Incomplete EPC (e.g. combo/repackaged label carrying only Thiazide Diuretic) still infers ACE Inhibitor
    const lisinoprilDrug: SelectedDrug = {
      rxcui: "29046",
      name: "Lisinopril",
      normalizedName: "lisinopril",
    };
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              set_id: "lisinopril-incomplete-epc",
              openfda: {
                generic_name: ["LISINOPRIL"],
                pharm_class_epc: ["Thiazide Diuretic [EPC]"],
              },
              drug_interactions: ["Avoid concomitant NSAIDs."],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const lisinoprilRecord = await fetchOpenFdaLabel(lisinoprilDrug);
    expect(lisinoprilRecord.pharmClasses).toEqual([
      "Thiazide Diuretic",
      "ACE Inhibitor",
    ]);
  });

  it("extracts OTC ask_doctor_or_pharmacist and do_not_use fields and prefers interaction-rich labels over warnings-only", async () => {
    const acetaminophenDrug: SelectedDrug = {
      rxcui: "161",
      name: "Acetaminophen",
      normalizedName: "acetaminophen",
    };

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              set_id: "warnings-only-otc",
              openfda: { generic_name: ["ACETAMINOPHEN"] },
              warnings: [
                "Warnings Liver warning: severe liver damage may occur if you take more than 4,000 mg in 24 hours. ".repeat(
                  4
                ),
              ],
            },
            {
              set_id: "drug-facts-otc",
              openfda: { generic_name: ["ACETAMINOPHEN"] },
              warnings: ["Liver warning: severe liver damage may occur."],
              ask_doctor_or_pharmacist: [
                "Ask a doctor or pharmacist before use if you are taking the blood thinning drug warfarin.",
              ],
              do_not_use: [
                "Do not use if you are allergic to acetaminophen.",
              ],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const acetaRecord = await fetchOpenFdaLabel(acetaminophenDrug);
    expect(acetaRecord.found).toBe(true);
    expect(acetaRecord.setId).toBe("drug-facts-otc");
    expect(acetaRecord.sections.drug_interactions).toEqual([
      "Ask a doctor or pharmacist before use if you are taking the blood thinning drug warfarin.",
    ]);
    expect(acetaRecord.sections.contraindications).toEqual([
      "Do not use if you are allergic to acetaminophen.",
    ]);

    // End-to-end: Acetaminophen OTC + Warfarin detects direct mention in ask_doctor_or_pharmacist
    const report = buildInteractionReport(
      [acetaminophenDrug, warfarinDrug],
      [
        acetaRecord,
        {
          queryName: "Warfarin",
          rxcui: "11289",
          found: true,
          genericNames: ["WARFARIN"],
          brandNames: [],
          pharmClasses: ["Anticoagulant"],
          setId: "warfarin-set",
          dailyMedUrl: null,
          hasBoxedWarning: true,
          boxedWarningText: "Bleeding risk.",
          sections: {
            drug_interactions: [],
            warnings: [],
            contraindications: [],
            boxed_warning: ["Bleeding risk."],
          },
        },
      ],
      "us"
    );
    expect(report.pairs[0].status).toBe("mention_found");
    expect(report.pairs[0].matchType).toBe("direct");
    expect(report.pairs[0].matches[0]?.sourceDrugName).toBe("Acetaminophen");
    expect(report.pairs[0].matches[0]?.excerpt).toContain("warfarin");

    // Prefers Rx drug_interactions over OTC ask_doctor_or_pharmacist when both exist
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              set_id: "otc-only",
              openfda: { generic_name: ["IBUPROFEN"] },
              ask_doctor_or_pharmacist: ["Ask a doctor if taking warfarin."],
              warnings: ["Stomach bleeding warning."],
            },
            {
              set_id: "rx-full",
              openfda: { generic_name: ["IBUPROFEN"] },
              drug_interactions: ["Concomitant warfarin increases GI bleeding."],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const ibuRecord = await fetchOpenFdaLabel({
      rxcui: "5640",
      name: "Ibuprofen",
      normalizedName: "ibuprofen",
    });
    expect(ibuRecord.setId).toBe("rx-full");
  });

  it("expands real openFDA EPC strings Serotonin Reuptake Inhibitor and Factor Xa Inhibitor", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "fluoxetine-real-epc",
                openfda: {
                  generic_name: ["FLUOXETINE"],
                  pharm_class_epc: ["Serotonin Reuptake Inhibitor [EPC]"],
                },
                drug_interactions: ["Avoid MAOIs."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "rivaroxaban-real-epc",
                openfda: {
                  generic_name: ["RIVAROXABAN"],
                  pharm_class_epc: ["Factor Xa Inhibitor [EPC]"],
                },
                drug_interactions: ["Bleeding risk with NSAIDs."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const fluoxetineRecord = await fetchOpenFdaLabel({
      rxcui: "4493",
      name: "Fluoxetine",
      normalizedName: "fluoxetine",
    });
    const rivaroxabanRecord = await fetchOpenFdaLabel({
      rxcui: "1114195",
      name: "Rivaroxaban",
      normalizedName: "rivaroxaban",
    });

    // No redundant duplicate "SSRI" or "Anticoagulant" appended when EPC already maps to the rule
    expect(fluoxetineRecord.pharmClasses).toEqual([
      "Serotonin Reuptake Inhibitor",
    ]);
    expect(rivaroxabanRecord.pharmClasses).toEqual(["Factor Xa Inhibitor"]);

    const ibuprofenLabel = {
      queryName: "Ibuprofen",
      rxcui: "5640",
      found: true,
      genericNames: ["IBUPROFEN"],
      brandNames: [],
      pharmClasses: ["Nonsteroidal Anti-inflammatory Drug"],
      setId: "ibu-set",
      dailyMedUrl: null,
      hasBoxedWarning: false,
      boxedWarningText: null,
      sections: {
        drug_interactions: [
          "Concomitant use of SSRIs or anticoagulants increases bleeding risk.",
        ],
        warnings: [],
        contraindications: [],
        boxed_warning: [],
      },
    };
    const ibuDrug: SelectedDrug = {
      rxcui: "5640",
      name: "Ibuprofen",
      normalizedName: "ibuprofen",
    };

    const ssriReport = buildInteractionReport(
      [
        { rxcui: "4493", name: "Fluoxetine", normalizedName: "fluoxetine" },
        ibuDrug,
      ],
      [fluoxetineRecord, ibuprofenLabel],
      "us"
    );
    expect(
      ssriReport.pairs[0].matches.some(
        (m) => m.matchType === "class" && m.primaryMatchedTerm === "SSRIs"
      )
    ).toBe(true);

    const xaReport = buildInteractionReport(
      [
        { rxcui: "1114195", name: "Rivaroxaban", normalizedName: "rivaroxaban" },
        ibuDrug,
      ],
      [rivaroxabanRecord, ibuprofenLabel],
      "us"
    );
    expect(
      xaReport.pairs[0].matches.some(
        (m) =>
          m.matchType === "class" && m.primaryMatchedTerm === "anticoagulants"
      )
    ).toBe(true);
  });

  it("prioritizes _exists_:drug_interactions Rx labels, prefers rich drug_interactions over tiny stubs, and does not stop early on interactionless MIN labels", async () => {
    // 1. Prefer 3,700-char Rx drug_interactions over a 494-char malformed stub even when the stub has longer warnings
    const stubText = "Preexisting asthma bronchospasm stub.".padEnd(494, " ");
    const richRxText =
      "7 DRUG INTERACTIONS Concomitant warfarin, SSRIs, lithium, methotrexate, and ACE inhibitors require monitoring. ".repeat(
        20
      );

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "ibuprofen-malformed-stub",
                openfda: { generic_name: ["IBUPROFEN"] },
                drug_interactions: [stubText],
                warnings: ["Long warnings text ".repeat(500)],
                contraindications: ["Asthma."],
                boxed_warning: ["GI bleeding."],
              },
              {
                set_id: "ibuprofen-rich-rx",
                openfda: { generic_name: ["IBUPROFEN"] },
                drug_interactions: [richRxText],
                warnings: ["Standard warnings."],
                contraindications: ["Active bleeding."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );

    const ibuRecord = await fetchOpenFdaLabel({
      rxcui: "5640",
      name: "Ibuprofen",
      normalizedName: "ibuprofen",
    });
    expect(ibuRecord.setId).toBe("ibuprofen-rich-rx");

    // 2. MIN combo does not stop early on an interaction-less label when a subsequent attempt has drug_interactions
    const tmpSmxMock = vi.fn().mockImplementation((input: string | URL) => {
      const search = new URL(String(input)).searchParams.get("search") ?? "";
      if (
        search ===
        'openfda.generic_name:"sulfamethoxazole and trimethoprim" AND _exists_:drug_interactions'
      ) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "tmpsmx-full-rx",
                  openfda: {
                    generic_name: ["SULFAMETHOXAZOLE AND TRIMETHOPRIM"],
                  },
                  drug_interactions: [
                    "Sulfamethoxazole inhibits CYP2C9 and potentiates warfarin anticoagulation.",
                  ],
                  warnings: ["Embryofetal toxicity."],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
      if (search === 'openfda.rxcui:"19831" AND _exists_:drug_interactions') {
        return Promise.resolve(new Response(null, { status: 404 }));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "tmpsmx-no-di",
                openfda: { generic_name: ["SULFAMETHOXAZOLE, TRIMETHOPRIM"] },
                warnings: ["Warnings only without interactions."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );
    });
    vi.stubGlobal("fetch", tmpSmxMock);

    const tmpSmxRecord = await fetchOpenFdaLabel({
      rxcui: "19831",
      name: "Sulfamethoxazole / Trimethoprim",
      normalizedName: "sulfamethoxazole / trimethoprim",
    });
    expect(tmpSmxRecord.found).toBe(true);
    expect(tmpSmxRecord.setId).toBe("tmpsmx-full-rx");
  });

  it("returns NOT_FOUND instead of falling back to a combination label for single-ingredient targets", async () => {
    const hydrocodoneDrug: SelectedDrug = {
      rxcui: "5489",
      name: "Hydrocodone",
      normalizedName: "hydrocodone",
    };

    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "hydrocodone-apap-combo",
                openfda: {
                  generic_name: ["HYDROCODONE BITARTRATE AND ACETAMINOPHEN"],
                },
                drug_interactions: ["CNS depressants interaction."],
                warnings: ["Acetaminophen hepatotoxicity warning."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(hydrocodoneDrug);
    expect(record.found).toBe(false);
    expect(record.errorCode).toBe("NOT_FOUND");
    expect(record.genericNames).toEqual([]);
  });

  it("rejects salt-suffix wrong-drug substitutions (Potassium/Calcium/Magnesium/Sodium) and multi-element or WITH combos", async () => {
    const potassiumDrug: SelectedDrug = {
      rxcui: "8588",
      name: "Potassium",
      normalizedName: "potassium",
    };
    const calciumDrug: SelectedDrug = {
      rxcui: "1895",
      name: "Calcium",
      normalizedName: "calcium",
    };

    // 1. Potassium must NEVER accept LOSARTAN POTASSIUM (even with matching RxCUI or rich interactions)
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "losartan-potassium-wrong",
                  openfda: {
                    generic_name: ["LOSARTAN POTASSIUM"],
                    rxcui: ["8588"],
                    pharm_class_epc: ["Angiotensin 2 Receptor Blocker [EPC]"],
                  },
                  boxed_warning: ["WARNING: FETAL TOXICITY"],
                  drug_interactions: ["NSAIDs may reduce antihypertensive effect."],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )
      )
    );
    const potassiumWrong = await fetchOpenFdaLabel(potassiumDrug);
    expect(potassiumWrong.found).toBe(false);
    expect(potassiumWrong.errorCode).toBe("NOT_FOUND");

    // 2. Calcium must NEVER accept ATORVASTATIN CALCIUM
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "atorvastatin-calcium-wrong",
                  openfda: {
                    generic_name: ["ATORVASTATIN CALCIUM"],
                    pharm_class_epc: ["HMG-CoA Reductase Inhibitor [EPC]"],
                  },
                  drug_interactions: ["Strong CYP3A4 inhibitors increase myopathy risk."],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )
      )
    );
    const calciumWrong = await fetchOpenFdaLabel(calciumDrug);
    expect(calciumWrong.found).toBe(false);
    expect(calciumWrong.errorCode).toBe("NOT_FOUND");

    // 3. Potassium DOES accept POTASSIUM CHLORIDE (stripped base === "potassium") while ignoring LOSARTAN POTASSIUM
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "losartan-potassium-wrong",
                openfda: { generic_name: ["LOSARTAN POTASSIUM"] },
                drug_interactions: ["Long unrelated text ".repeat(50)],
              },
              {
                set_id: "potassium-chloride-valid",
                openfda: { generic_name: ["POTASSIUM CHLORIDE"] },
                drug_interactions: ["ACE inhibitors increase risk of hyperkalemia."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    const potassiumValid = await fetchOpenFdaLabel(potassiumDrug);
    expect(potassiumValid.found).toBe(true);
    expect(potassiumValid.setId).toBe("potassium-chloride-valid");

    // 4. Multi-element distinct-ingredient arrays and WITH phrasing are rejected as combos for single-ingredient targets
    const acetaminophenDrug: SelectedDrug = {
      rxcui: "161",
      name: "Acetaminophen",
      normalizedName: "acetaminophen",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "array-split-combo",
                  openfda: {
                    generic_name: ["ACETAMINOPHEN", "HYDROCODONE BITARTRATE"],
                  },
                  boxed_warning: ["WARNING: OPIOID ADDICTION."],
                  drug_interactions: ["CNS depressants interaction."],
                },
                {
                  set_id: "with-phrase-combo",
                  openfda: {
                    generic_name: ["HYDROCODONE BITARTRATE WITH ACETAMINOPHEN"],
                  },
                  boxed_warning: ["WARNING: OPIOID ADDICTION."],
                  drug_interactions: ["CNS depressants interaction."],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )
      )
    );
    const comboRejected = await fetchOpenFdaLabel(acetaminophenDrug);
    expect(comboRejected.found).toBe(false);
    expect(comboRejected.errorCode).toBe("NOT_FOUND");
  });

  it("defers interaction-less exact single-ingredient labels in favor of Rx drug_interactions or OTC ask_doctor_or_pharmacist labels", async () => {
    // 1. Diclofenac tries generic_name:"diclofenac" AND _exists_:drug_interactions BEFORE unconstrained exact:"DICLOFENAC"
    const diclofenacDrug: SelectedDrug = {
      rxcui: "3355",
      name: "Diclofenac",
      normalizedName: "diclofenac",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string | URL) => {
        const search = new URL(String(input)).searchParams.get("search") ?? "";
        if (search === 'openfda.generic_name.exact:"DICLOFENAC"') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                results: [
                  {
                    set_id: "diclofenac-otc-warnings-only",
                    openfda: { generic_name: ["DICLOFENAC"] },
                    warnings: ["Topical warnings only."],
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        if (
          search ===
          'openfda.generic_name:"diclofenac" AND _exists_:drug_interactions'
        ) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                results: [
                  {
                    set_id: "diclofenac-rx-full",
                    openfda: { generic_name: ["DICLOFENAC SODIUM"] },
                    drug_interactions: ["Concomitant warfarin increases GI bleeding."],
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      })
    );

    const dicloRecord = await fetchOpenFdaLabel(diclofenacDrug);
    expect(dicloRecord.found).toBe(true);
    expect(dicloRecord.setId).toBe("diclofenac-rx-full");

    // 2. When no _exists_:drug_interactions label exists, defers warnings-only exact label to pick OTC ask_doctor_or_pharmacist
    const acetaDrug: SelectedDrug = {
      rxcui: "161",
      name: "Acetaminophen",
      normalizedName: "acetaminophen",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string | URL) => {
        const search = new URL(String(input)).searchParams.get("search") ?? "";
        if (search === 'openfda.generic_name.exact:"ACETAMINOPHEN"') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                results: [
                  {
                    set_id: "aceta-warnings-only",
                    openfda: { generic_name: ["ACETAMINOPHEN"] },
                    warnings: ["Liver warning only."],
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        if (search === 'openfda.generic_name:"acetaminophen"') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                results: [
                  {
                    set_id: "aceta-otc-interactions",
                    openfda: { generic_name: ["ACETAMINOPHEN"] },
                    warnings: ["Liver warning."],
                    ask_doctor_or_pharmacist: [
                      "Ask a doctor or pharmacist before use if taking warfarin.",
                    ],
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      })
    );

    const acetaRecord = await fetchOpenFdaLabel(acetaDrug);
    expect(acetaRecord.found).toBe(true);
    expect(acetaRecord.setId).toBe("aceta-otc-interactions");
  });

  it("rejects superset MIN labels (barbiturate/opioid/triple combos) and accepts multi-element generic_name MIN arrays", async () => {
    const acetaCaffeine: SelectedDrug = {
      rxcui: "214182",
      name: "Acetaminophen / Caffeine",
      normalizedName: "acetaminophen / caffeine",
    };

    // 1. Acetaminophen / Caffeine must reject 3-ingredient barbiturate and opioid labels, falling through to exact 2-ingredient OTC
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string | URL) => {
        const search = new URL(String(input)).searchParams.get("search") ?? "";
        if (search.includes("_exists_:drug_interactions")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                results: [
                  {
                    set_id: "butalbital-superset",
                    openfda: {
                      generic_name: ["BUTALBITAL, ACETAMINOPHEN, AND CAFFEINE"],
                    },
                    drug_interactions: ["Barbiturate CNS depression."],
                    warnings: ["Abuse and dependence."],
                  },
                  {
                    set_id: "dihydrocodeine-superset",
                    openfda: {
                      generic_name: [
                        "ACETAMINOPHEN, CAFFEINE, AND DIHYDROCODEINE BITARTRATE",
                      ],
                    },
                    boxed_warning: ["WARNING: OPIOID ADDICTION."],
                    drug_interactions: ["Opioid CNS depressant interaction."],
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        if (search === 'openfda.generic_name:"acetaminophen and caffeine"') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                results: [
                  {
                    set_id: "exact-aceta-caffeine-otc",
                    openfda: {
                      generic_name: ["ACETAMINOPHEN AND CAFFEINE"],
                    },
                    warnings: ["Liver warning."],
                    ask_doctor_or_pharmacist: [
                      "Ask a doctor before use if taking warfarin.",
                    ],
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      })
    );

    const acetaCafRecord = await fetchOpenFdaLabel(acetaCaffeine);
    expect(acetaCafRecord.found).toBe(true);
    expect(acetaCafRecord.setId).toBe("exact-aceta-caffeine-otc");
    expect(acetaCafRecord.hasBoxedWarning).toBe(false);

    // 2. Amlodipine / Valsartan must reject 3-ingredient + HYDROCHLOROTHIAZIDE superset
    const amloVal: SelectedDrug = {
      rxcui: "722131",
      name: "Amlodipine / Valsartan",
      normalizedName: "amlodipine / valsartan",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "exforge-hct-superset",
                  openfda: {
                    generic_name: [
                      "AMLODIPINE, VALSARTAN, AND HYDROCHLOROTHIAZIDE",
                    ],
                  },
                  drug_interactions: ["Lithium toxicity with thiazides."],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )
      )
    );
    const amloValRecord = await fetchOpenFdaLabel(amloVal);
    expect(amloValRecord.found).toBe(false);
    expect(amloValRecord.errorCode).toBe("NOT_FOUND");

    // 3. Multi-element generic_name array matches exact MIN combination
    const amoxClav: SelectedDrug = {
      rxcui: "197381",
      name: "Amoxicillin / Clavulanate",
      normalizedName: "amoxicillin / clavulanate",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "amox-clav-array-setid",
                openfda: {
                  generic_name: ["AMOXICILLIN", "CLAVULANATE POTASSIUM"],
                },
                drug_interactions: ["May increase INR with warfarin."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    const amoxClavRecord = await fetchOpenFdaLabel(amoxClav);
    expect(amoxClavRecord.found).toBe(true);
    expect(amoxClavRecord.setId).toBe("amox-clav-array-setid");
  });

  it("accepts USAN ester/prodrug/salt single-ingredient FDA labels (Dabigatran, Candesartan, Olmesartan, Perindopril, Edoxaban)", async () => {
    const cases: Array<{ drug: SelectedDrug; fdaGeneric: string; setId: string }> = [
      {
        drug: { rxcui: "1037042", name: "Dabigatran", normalizedName: "dabigatran" },
        fdaGeneric: "DABIGATRAN ETEXILATE MESYLATE",
        setId: "dabigatran-set",
      },
      {
        drug: { rxcui: "214354", name: "Candesartan", normalizedName: "candesartan" },
        fdaGeneric: "CANDESARTAN CILEXETIL",
        setId: "candesartan-set",
      },
      {
        drug: { rxcui: "321064", name: "Olmesartan", normalizedName: "olmesartan" },
        fdaGeneric: "OLMESARTAN MEDOXOMIL",
        setId: "olmesartan-set",
      },
      {
        drug: { rxcui: "54552", name: "Perindopril", normalizedName: "perindopril" },
        fdaGeneric: "PERINDOPRIL ERBUMINE",
        setId: "perindopril-set",
      },
      {
        drug: { rxcui: "1599538", name: "Edoxaban", normalizedName: "edoxaban" },
        fdaGeneric: "EDOXABAN TOSYLATE",
        setId: "edoxaban-set",
      },
    ];

    for (const item of cases) {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: item.setId,
                  openfda: { generic_name: [item.fdaGeneric] },
                  drug_interactions: ["Monitor concomitant therapy."],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )
      );

      const record = await fetchOpenFdaLabel(item.drug);
      expect(record.found).toBe(true);
      expect(record.setId).toBe(item.setId);
    }
  });

  it("preserves an already-captured interactionlessFallback label when a later speculative attempt times out or returns 429", async () => {
    const acetaDrug: SelectedDrug = {
      rxcui: "161",
      name: "Acetaminophen",
      normalizedName: "acetaminophen",
    };

    const makeWarningsOnlyResponse = () =>
      new Response(
        JSON.stringify({
          results: [
            {
              set_id: "aceta-fallback-warnings",
              openfda: { generic_name: ["ACETAMINOPHEN"] },
              warnings: ["Liver warning: severe liver damage may occur."],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    // Case 1: Late timeout after capturing interactionlessFallback
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string | URL) => {
        const search = new URL(String(input)).searchParams.get("search") ?? "";
        if (search === 'openfda.generic_name.exact:"ACETAMINOPHEN"') {
          return Promise.resolve(makeWarningsOnlyResponse());
        }
        if (search === 'openfda.rxcui:"161"') {
          return Promise.reject(
            new DOMException("The operation was aborted due to timeout", "TimeoutError")
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      })
    );

    const timeoutRescued = await fetchOpenFdaLabel(acetaDrug);
    expect(timeoutRescued.found).toBe(true);
    expect(timeoutRescued.setId).toBe("aceta-fallback-warnings");

    // Case 2: Late HTTP 429 after capturing interactionlessFallback
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string | URL) => {
        const search = new URL(String(input)).searchParams.get("search") ?? "";
        if (search === 'openfda.generic_name.exact:"ACETAMINOPHEN"') {
          return Promise.resolve(makeWarningsOnlyResponse());
        }
        if (search === 'openfda.rxcui:"161"') {
          return Promise.resolve(new Response(null, { status: 429 }));
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      })
    );

    const rateLimitRescued = await fetchOpenFdaLabel(acetaDrug);
    expect(rateLimitRescued.found).toBe(true);
    expect(rateLimitRescued.setId).toBe("aceta-fallback-warnings");
  });

  it("rejects different inorganic/mineral salts (Sodium Bicarbonate vs Sodium Phosphate/Chloride, Magnesium Hydroxide vs Sulfate, Calcium Carbonate vs Acetate)", async () => {
    // 1. Sodium Bicarbonate must reject SODIUM PHOSPHATE (Boxed Warning!) and SODIUM CHLORIDE, falling through to exact OTC SODIUM BICARBONATE
    const sodiumBicarb: SelectedDrug = {
      rxcui: "36676",
      name: "Sodium Bicarbonate",
      normalizedName: "sodium bicarbonate",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string | URL) => {
        const search = new URL(String(input)).searchParams.get("search") ?? "";
        if (search.includes("_exists_:drug_interactions")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                results: [
                  {
                    set_id: "sodium-phosphate-boxed",
                    openfda: { generic_name: ["SODIUM PHOSPHATE"] },
                    boxed_warning: ["WARNING: ACUTE PHOSPHATE NEPHROPATHY"],
                    drug_interactions: ["Use with caution with ACE inhibitors."],
                  },
                  {
                    set_id: "sodium-chloride-iv",
                    openfda: { generic_name: ["SODIUM CHLORIDE"] },
                    drug_interactions: ["Monitor serum electrolytes."],
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        if (search === 'openfda.generic_name.exact:"SODIUM BICARBONATE"') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                results: [
                  {
                    set_id: "sodium-bicarbonate-otc",
                    openfda: { generic_name: ["SODIUM BICARBONATE"] },
                    warnings: ["Ask a doctor if you have a sodium-restricted diet."],
                    ask_doctor_or_pharmacist: [
                      "Ask a doctor or pharmacist before use if you are taking a prescription drug.",
                    ],
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } }
            )
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      })
    );
    const bicarbRecord = await fetchOpenFdaLabel(sodiumBicarb);
    expect(bicarbRecord.found).toBe(true);
    expect(bicarbRecord.setId).toBe("sodium-bicarbonate-otc");
    expect(bicarbRecord.hasBoxedWarning).toBe(false);

    // 2. Magnesium Hydroxide must never accept MAGNESIUM SULFATE
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "magnesium-sulfate-iv",
                  openfda: { generic_name: ["MAGNESIUM SULFATE"] },
                  drug_interactions: ["Neuromuscular blocking agents."],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )
      )
    );
    const magHydRecord = await fetchOpenFdaLabel({
      rxcui: "6582",
      name: "Magnesium Hydroxide",
      normalizedName: "magnesium hydroxide",
    });
    expect(magHydRecord.found).toBe(false);
    expect(magHydRecord.errorCode).toBe("NOT_FOUND");

    // 3. Calcium Carbonate must never accept CALCIUM ACETATE
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  set_id: "calcium-acetate-rx",
                  openfda: { generic_name: ["CALCIUM ACETATE"] },
                  drug_interactions: ["May decrease bioavailability of tetracyclines."],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )
      )
    );
    const calcCarbRecord = await fetchOpenFdaLabel({
      rxcui: "1897",
      name: "Calcium Carbonate",
      normalizedName: "calcium carbonate",
    });
    expect(calcCarbRecord.found).toBe(false);
    expect(calcCarbRecord.errorCode).toBe("NOT_FOUND");

    // 4. Lithium Carbonate still strips to "lithium" and accepts LITHIUM labels
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                set_id: "lithium-rx",
                openfda: { generic_name: ["LITHIUM"] },
                drug_interactions: ["NSAIDs increase lithium concentrations."],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    const lithiumRecord = await fetchOpenFdaLabel({
      rxcui: "42351",
      name: "Lithium Carbonate",
      normalizedName: "lithium carbonate",
    });
    expect(lithiumRecord.found).toBe(true);
    expect(lithiumRecord.setId).toBe("lithium-rx");
  });
});
