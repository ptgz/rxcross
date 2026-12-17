import { describe, expect, it } from "vitest";
import { parseMultiDrugQuery } from "@/lib/share-url";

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
