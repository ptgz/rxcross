import { describe, expect, it } from "vitest";
import { getDrugSearchCandidates, translateDrugName } from "@/lib/drug-aliases";

describe("drug-aliases", () => {
  describe("explicit cross-region aliases", () => {
    it("resolves explicit aliases first for US -> BR and BR -> US", () => {
      expect(translateDrugName("dipyrone", "br")).toBe("dipirona");
      expect(translateDrugName("acetaminophen", "br")).toBe("paracetamol");
      expect(translateDrugName("ácido acetilsalicílico", "us")).toBe("aspirin");

      expect(getDrugSearchCandidates("dipyrone", "br")[0]).toBe("dipirona");
      expect(getDrugSearchCandidates("acetaminophen", "br")[0]).toBe("paracetamol");
      expect(getDrugSearchCandidates("ácido acetilsalicílico", "us")[0]).toBe("aspirin");
    });

    it("matches explicit aliases accent- and case-insensitively", () => {
      expect(translateDrugName("Dipyrone", "br")).toBe("dipirona");
      expect(translateDrugName("DIPYRONE", "br")).toBe("dipirona");
      expect(translateDrugName("acido acetilsalicilico", "us")).toBe("aspirin");
      expect(translateDrugName("ACIDO ACETILSALICILICO", "us")).toBe("aspirin");

      expect(getDrugSearchCandidates("Dipyrone", "br")[0]).toBe("dipirona");
      expect(getDrugSearchCandidates("DIPYRONE", "br")[0]).toBe("dipirona");
      expect(getDrugSearchCandidates("acido acetilsalicilico", "us")[0]).toBe("aspirin");
    });

    it("resolves secondary explicit aliases and common salt suffixes", () => {
      expect(translateDrugName("metamizole", "br")).toBe("dipirona");
      expect(translateDrugName("dipirona sódica", "us")).toBe("dipyrone");
      expect(translateDrugName("dipyrone sodium", "br")).toBe("dipirona");
    });

    it("strips Portuguese leading salt prefixes and synced salt suffixes during BR -> US resolution", () => {
      expect(translateDrugName("Cloridrato de Fluoxetina", "us")).toBe("fluoxetine");
      expect(translateDrugName("Maleato de Enalapril", "us")).toBe("enalapril");
      expect(translateDrugName("Besilato de Anlodipino", "us")).toBe("anlodipino");
      expect(translateDrugName("Diclofenaco de Potássio", "us")).toBe("diclofenac");
      expect(translateDrugName("Esomeprazol Magnésico", "us")).toBe("esomeprazole");
      expect(translateDrugName("Valproato de Sódio", "us")).toBe("valproate");
      expect(getDrugSearchCandidates("Cloridrato de Fluoxetina", "us")[0]).toBe(
        "fluoxetine"
      );
    });
  });

  describe("candidate ordering and original-name preservation", () => {
    it("tries the original name before heuristic guesses so identical INNs are not mangled", () => {
      const metoprololCandidates = getDrugSearchCandidates("metoprolol", "us");
      expect(metoprololCandidates[0]).toBe("metoprolol");
      expect(metoprololCandidates).toEqual(["metoprolol", "metoprolole"]);

      const escitalopramUs = getDrugSearchCandidates("escitalopram", "us");
      const escitalopramBr = getDrugSearchCandidates("escitalopram", "br");
      expect(escitalopramUs).toEqual(["escitalopram"]);
      expect(escitalopramBr).toEqual(["escitalopram"]);
      expect(translateDrugName("escitalopram", "us")).toBe("escitalopram");
      expect(translateDrugName("escitalopram", "br")).toBe("escitalopram");
    });
  });

  describe("heuristic suffix and orthography guesses", () => {
    it("generates Portuguese spelling guesses for unlisted English drugs", () => {
      expect(translateDrugName("furosemide", "br")).toBe("furosemida");
      expect(translateDrugName("norepinephrine", "br")).toBe("norepinefrina");

      expect(getDrugSearchCandidates("furosemide", "br")).toEqual([
        "furosemide",
        "furosemida",
      ]);
      expect(getDrugSearchCandidates("norepinephrine", "br")).toEqual([
        "norepinephrine",
        "norepinefrina",
      ]);
    });

    it("generates English suffix guesses for unlisted Portuguese drugs", () => {
      expect(translateDrugName("furosemida", "us")).toBe("furosemide");
      expect(getDrugSearchCandidates("furosemida", "us")).toEqual([
        "furosemida",
        "furosemide",
      ]);
    });
  });

  describe("deduplication and empty inputs", () => {
    it("deduplicates candidates cleanly regardless of case or accents", () => {
      expect(getDrugSearchCandidates("dipirona", "br")).toEqual(["dipirona"]);
      expect(getDrugSearchCandidates("Dipirona", "br")).toEqual(["dipirona"]);
      expect(getDrugSearchCandidates("dipyrone", "br")).toEqual([
        "dipirona",
        "dipyrone",
      ]);
      expect(getDrugSearchCandidates("ácido acetilsalicílico", "br")).toEqual([
        "ácido acetilsalicílico",
      ]);
    });

    it("handles blank and whitespace-only inputs safely", () => {
      expect(getDrugSearchCandidates("", "br")).toEqual([]);
      expect(getDrugSearchCandidates("   ", "us")).toEqual([]);
      expect(translateDrugName("   ", "br")).toBe("");
    });
  });
});
