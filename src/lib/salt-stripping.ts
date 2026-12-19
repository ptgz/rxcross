import { foldDiacritics } from "./text-matching";

const SALT_SUFFIXES = [
  "sodium",
  "potassium",
  "hydrochloride",
  "hcl",
  "calcium",
  "mesylate",
  "tartrate",
  "succinate",
  "sulfate",
  "maleate",
  "besylate",
  "citrate",
  "phosphate",
  "acetate",
  "chloride",
  "fumarate",
  "malate",
  "nitrate",
  "bromide",
  "gluconate",
  "lactate",
  "monohydrate",
  "dihydrate",
  "trihydrate",
  "anhydrous",
  "disodium",
  "tromethamine",
  "meglumine",
  "olamine",
  "pamoate",
  "oxalate",
  "bisulfate",
  "bitartrate",
  "hydrobromide",
  "magnesium",
  "carbonate",
  "bicarbonate",
  "oxide",
  "hydroxide",
  "hyclate",
  "cilexetil",
  "medoxomil",
  "erbumine",
  "etexilate",
  "tosylate",
  "dihydrochloride",
  "propionate",
  "furoate",
  "dipropionate",
  "axetil",
  "proxetil",
  "mofetil",
  "benzoate",
  "valerate",
  "hemihydrate",
];

export const BARE_MINERAL_BASES = new Set([
  "sodium",
  "potassium",
  "calcium",
  "magnesium",
  "aluminum",
  "aluminium",
  "ferrous",
  "ferric",
  "iron",
  "zinc",
]);

/**
 * Removes common pharmaceutical salt forms to improve openFDA matching
 * (e.g., "warfarin sodium" -> "warfarin"), while refusing to collapse
 * inorganic/mineral salts down to bare counterion elements (e.g.,
 * "calcium carbonate" stays "calcium carbonate", whereas "lithium carbonate"
 * still strips to "lithium").
 */
export function stripSaltSuffix(name: string): string {
  const trimmed = name.trim().toLowerCase();
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return trimmed;

  while (words.length > 1 && SALT_SUFFIXES.includes(words[words.length - 1])) {
    const candidate = words.slice(0, -1).join(" ");
    if (BARE_MINERAL_BASES.has(candidate)) {
      break;
    }
    words.pop();
  }
  return words.join(" ");
}

/**
 * Returns true when `candidate` is an inorganic salt whose leading element is `bareBase`
 * followed exclusively by recognized salt suffixes (e.g., "potassium chloride" for "potassium"),
 * preventing organic drug salts like "losartan potassium" from matching bare "potassium".
 */
export function isBareMineralSaltOf(
  candidate: string,
  bareBase: string
): boolean {
  const normalizedBase = bareBase.trim().toLowerCase();
  if (!BARE_MINERAL_BASES.has(normalizedBase)) return false;

  const words = candidate.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length < 2 || words[0] !== normalizedBase) return false;

  return words.slice(1).every((word) => SALT_SUFFIXES.includes(word));
}

export const PT_SALT_PREFIXES = [
  "cloridrato de ",
  "oxalato de ",
  "maleato de ",
  "sulfato de ",
  "bissulfato de ",
  "hidrogenossulfato de ",
  "mesilato de ",
  "besilato de ",
  "tartarato de ",
  "hemitartarato de ",
  "succinato de ",
  "fosfato de ",
  "acetato de ",
  "fumarato de ",
  "hemifumarato de ",
  "bromidrato de ",
  "citrato de ",
  "nitrato de ",
  "gluconato de ",
  "lactato de ",
  "carbonato de ",
  "dicloridrato de ",
];

const PT_SALT_SUFFIXES = new Set([
  "sodica",
  "sodico",
  "potassica",
  "potassico",
  "calcica",
  "calcico",
  "magnesica",
  "magnesico",
  "monoidratada",
  "monoidratado",
  "di-hidratada",
  "di-hidratado",
  "diidratada",
  "diidratado",
  "tri-hidratada",
  "tri-hidratado",
  "anidra",
  "anidro",
  "dissodica",
  "dissodico",
  "hemidratada",
  "hemidratado",
  "hidrogenossulfato",
  "meglumina",
  "trometamol",
]);

export const BARE_PT_MINERAL_BASES = new Set([
  "sodio",
  "potassio",
  "calcio",
  "magnesio",
  "aluminio",
  "ferro",
  "ferroso",
  "ferrico",
  "zinco",
]);

const PT_INORGANIC_ANIONS = new Set([
  "cloreto",
  "bicarbonato",
  "carbonato",
  "hidroxido",
  "oxido",
  "sulfato",
  "bissulfato",
  "hidrogenossulfato",
  "fosfato",
  "citrato",
  "gluconato",
  "acetato",
  "lactato",
  "nitrato",
  "brometo",
  "iodeto",
  "fluoreto",
  "fumarato",
  "hemifumarato",
  "maleato",
  "tartarato",
  "hemitartarato",
  "succinato",
  "mesilato",
  "besilato",
  "oxalato",
  "cloridrato",
  "dicloridrato",
  "bromidrato",
]);

const PT_PREPOSITIONAL_SALT_SUFFIX_RE =
  /\s+de\s+(?:sodio|potassio|calcio|magnesio)$/;

export function stripPortugueseSalt(value: string): string {
  const original = foldDiacritics(value)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  let folded = original;
  let preservedInorganicSalt = false;

  for (const prefix of PT_SALT_PREFIXES) {
    if (folded.startsWith(prefix)) {
      const remainder = folded.slice(prefix.length).trim();
      if (remainder && BARE_PT_MINERAL_BASES.has(remainder)) {
        preservedInorganicSalt = true;
      } else if (remainder) {
        folded = remainder;
      }
      break;
    }
  }

  const words = folded.split(/\s+/).filter(Boolean);
  while (words.length > 1 && PT_SALT_SUFFIXES.has(words[words.length - 1])) {
    const candidate = words.slice(0, -1).join(" ");
    if (BARE_PT_MINERAL_BASES.has(candidate)) {
      break;
    }
    words.pop();
  }

  let stripped = words.join(" ");
  if (!preservedInorganicSalt && PT_PREPOSITIONAL_SALT_SUFFIX_RE.test(stripped)) {
    const candidate = stripped
      .replace(PT_PREPOSITIONAL_SALT_SUFFIX_RE, "")
      .trim();
    if (
      candidate &&
      !BARE_PT_MINERAL_BASES.has(candidate) &&
      !PT_INORGANIC_ANIONS.has(candidate)
    ) {
      stripped = candidate;
    }
  }
  return stripped;
}
