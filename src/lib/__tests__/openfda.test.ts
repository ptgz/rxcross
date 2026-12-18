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
    expect(record.sections.adverse_reactions).toEqual(["Hemorrhage"]);
  });

  it("falls back to salt-stripped generic name when exact salt query returns 404", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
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
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOpenFdaLabel(warfarinSodiumDrug);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const firstSearch = new URL(String(fetchMock.mock.calls[0]?.[0])).searchParams.get("search");
    const secondSearch = new URL(String(fetchMock.mock.calls[1]?.[0])).searchParams.get("search");
    const thirdSearch = new URL(String(fetchMock.mock.calls[2]?.[0])).searchParams.get("search");
    const fourthSearch = new URL(String(fetchMock.mock.calls[3]?.[0])).searchParams.get("search");
    expect(firstSearch).toBe('openfda.generic_name.exact:"WARFARIN SODIUM"');
    expect(secondSearch).toBe('openfda.rxcui:"855288"');
    expect(thirdSearch).toBe('openfda.generic_name:"warfarin sodium"');
    expect(fourthSearch).toBe('openfda.generic_name:"warfarin"');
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
    expect(fetchMock).toHaveBeenCalledTimes(5);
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

    expect(fetchMock).toHaveBeenCalledTimes(5);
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
    const calledUrl = String(fetchMock.mock.calls[2]?.[0]);
    expect(calledUrl).toContain(
      `search=${encodeURIComponent('openfda.generic_name:"vitamin b12 & folate + zinc"')}`
    );
    const parsed = new URL(calledUrl);
    expect(parsed.searchParams.get("limit")).toBe("5");
    expect(parsed.searchParams.get("search")).toBe(
      'openfda.generic_name:"vitamin b12 & folate + zinc"'
    );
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
    expect(firstSearch).toBe('openfda.generic_name.exact:"ACETAMINOPHEN"');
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
});
