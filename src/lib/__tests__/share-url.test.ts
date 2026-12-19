import { describe, expect, it } from "vitest";
import {
  buildShareUrl,
  isSameSelectedDrug,
  parseMultiDrugQuery,
  parseShareDrugsParam,
  pickBestDrugSuggestion,
} from "@/lib/share-url";

describe("parseMultiDrugQuery", () => {
  it("parses '+' separated drugs", () => {
    expect(parseMultiDrugQuery("Dipirona + Ibuprofeno")).toEqual([
      "Dipirona",
      "Ibuprofeno",
    ]);
  });

  it("parses ',' separated drugs and trims whitespace", () => {
    expect(parseMultiDrugQuery("Warfarin, Aspirin, Ibuprofen")).toEqual([
      "Warfarin",
      "Aspirin",
      "Ibuprofen",
    ]);
    expect(
      parseMultiDrugQuery("  Dipirona  +  Ibuprofeno ,  Paracetamol  ")
    ).toEqual(["Dipirona", "Ibuprofeno", "Paracetamol"]);
  });

  it("returns [] for a single drug or empty input", () => {
    expect(parseMultiDrugQuery("")).toEqual([]);
    expect(parseMultiDrugQuery("   ")).toEqual([]);
    expect(parseMultiDrugQuery("Dipirona")).toEqual([]);
  });

  it("returns [] for trailing separators with only one term", () => {
    expect(parseMultiDrugQuery("Dipirona +")).toEqual([]);
    expect(parseMultiDrugQuery("Warfarin, ")).toEqual([]);
  });

  it("returns [] when any non-empty term has fewer than 2 characters", () => {
    expect(parseMultiDrugQuery("Dipirona + a")).toEqual([]);
    expect(parseMultiDrugQuery("a, b")).toEqual([]);
  });

  it("allows up to 8 terms and returns [] when exceeding 8 terms", () => {
    const eightTerms = "D1, D2, D3, D4, D5, D6, D7, D8";
    expect(parseMultiDrugQuery(eightTerms)).toEqual([
      "D1",
      "D2",
      "D3",
      "D4",
      "D5",
      "D6",
      "D7",
      "D8",
    ]);

    const nineTerms = "D1, D2, D3, D4, D5, D6, D7, D8, D9";
    expect(parseMultiDrugQuery(nineTerms)).toEqual([]);
  });
});

describe("share URL helpers", () => {
  it("parses and deduplicates ?drugs= query parameters up to 8 terms", () => {
    expect(
      parseShareDrugsParam("?region=br&drugs=Dipirona,dipirona,%20Ibuprofeno%20,Paracetamol")
    ).toEqual(["Dipirona", "Ibuprofeno", "Paracetamol"]);

    expect(
      parseShareDrugsParam("?drugs=d1,d2,d3,d4,d5,d6,d7,d8,d9")
    ).toHaveLength(8);
  });

  it("builds canonical shareable URLs using slug in BR mode and normalizedName in US mode", () => {
    const urlUs = buildShareUrl(
      "us",
      [
        { name: "Warfarin", normalizedName: "warfarin" },
        { name: "Ibuprofen", normalizedName: "ibuprofen" },
      ],
      "https://rxcross.ptgz.dev/"
    );
    expect(urlUs).toBe("https://rxcross.ptgz.dev/?region=us&drugs=warfarin,ibuprofen");

    const urlBr = buildShareUrl(
      "br",
      [
        { name: "Dipirona", normalizedName: "dipirona", slug: "dipirona-sodica" },
        { name: "Ibuprofeno", normalizedName: "ibuprofeno", slug: "ibuprofeno" },
      ],
      "https://rxcross.ptgz.dev/"
    );
    expect(urlBr).toBe(
      "https://rxcross.ptgz.dev/?region=br&drugs=dipirona-sodica,ibuprofeno"
    );
  });

  it("picks exact, prefix, or token-overlapping suggestion and rejects unrelated suggestions", () => {
    const suggestions = [
      {
        rxcui: "1",
        name: "Warfarin Sodium",
        normalizedName: "warfarin sodium",
        displayLabel: "Warfarin Sodium",
      },
      {
        rxcui: "11289",
        name: "Warfarin",
        normalizedName: "warfarin",
        displayLabel: "Warfarin",
      },
    ];

    expect(pickBestDrugSuggestion("warfarin", suggestions)?.rxcui).toBe("11289");
    expect(pickBestDrugSuggestion("warfarin sod", suggestions)?.rxcui).toBe("1");
    expect(pickBestDrugSuggestion("unknown", suggestions)).toBeNull();
    expect(
      pickBestDrugSuggestion("paracetamol", [
        {
          rxcui: "2",
          name: "Paramethasone",
          normalizedName: "paramethasone",
          displayLabel: "Paramethasone",
        },
      ])
    ).toBeNull();
    expect(
      pickBestDrugSuggestion("sulfametoxazol + trimetoprima", [
        {
          rxcui: "3",
          name: "Trimetoprima + Sulfametoxazol",
          normalizedName: "trimetoprima + sulfametoxazol",
          displayLabel: "Trimetoprima + Sulfametoxazol",
        },
      ])?.rxcui
    ).toBe("3");
    expect(
      pickBestDrugSuggestion("bissulfato de clopidogrel", [
        {
          rxcui: "",
          slug: "clopidogrel",
          name: "Clopidogrel",
          normalizedName: "clopidogrel",
          displayLabel: "Clopidogrel",
        },
      ])?.slug
    ).toBe("clopidogrel");
    expect(
      pickBestDrugSuggestion("carbonato de lítio", [
        {
          rxcui: "",
          slug: "litio",
          name: "Lítio",
          normalizedName: "lítio",
          displayLabel: "Lítio",
        },
      ])?.slug
    ).toBe("litio");
    expect(pickBestDrugSuggestion("warfarin", [])).toBeNull();
  });

  it("detects duplicate selected drugs by normalizedName, rxcui, or slug", () => {
    expect(
      isSameSelectedDrug(
        { normalizedName: "warfarin", rxcui: "11289" },
        { normalizedName: "WARFARIN", rxcui: "" }
      )
    ).toBe(true);
    expect(
      isSameSelectedDrug(
        { normalizedName: "coumadin", rxcui: "11289" },
        { normalizedName: "warfarin", rxcui: "11289" }
      )
    ).toBe(true);
    expect(
      isSameSelectedDrug(
        { normalizedName: "dipirona", rxcui: "", slug: "dipirona" },
        { normalizedName: "dipirona sodica", rxcui: "", slug: "dipirona" }
      )
    ).toBe(true);
    expect(
      isSameSelectedDrug(
        { normalizedName: "warfarin", rxcui: "11289" },
        { normalizedName: "ibuprofen", rxcui: "5640" }
      )
    ).toBe(false);
  });
});
