import type { Region } from "./types";

interface AliasEntry {
  us: string;
  br: string;
  usAliases?: string[];
  brAliases?: string[];
}

const CROSS_REGION_ALIASES: AliasEntry[] = [
  { us: "dipyrone", br: "dipirona", usAliases: ["metamizole", "metamizol"] },
  { us: "acetaminophen", br: "paracetamol" },
  { us: "aspirin", br: "ácido acetilsalicílico" },
  { us: "ibuprofen", br: "ibuprofeno" },
  { us: "naproxen", br: "naproxeno" },
  { us: "diclofenac", br: "diclofenaco" },
  { us: "warfarin", br: "varfarina" },
  { us: "simvastatin", br: "sinvastatina" },
  { us: "clarithromycin", br: "claritromicina" },
  { us: "azithromycin", br: "azitromicina" },
  { us: "amoxicillin", br: "amoxicilina" },
  { us: "fluoxetine", br: "fluoxetina" },
  { us: "sertraline", br: "sertralina" },
  { us: "escitalopram", br: "escitalopram" },
  { us: "metoprolol", br: "metoprolol" },
  { us: "lisinopril", br: "lisinopril" },
  { us: "omeprazole", br: "omeprazol" },
];

function foldKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const COMMON_SALT_SUFFIX_RE =
  /\s+(?:sodium|potassium|calcium|hydrochloride|hcl|sulfate|phosphate|maleate|tartrate|mesylate|besylate|succinate|fumarate|citrate|acetate|monohydrate|dihydrate|trihydrate|sodica|sodico|potassica|potassico|calcica|calcico|cloridrato|sulfato|fosfato|maleato|tartarato|mesilato|besilato|succinato|fumarato|citrato|acetato|monoidratada|monoidratado|diidratada|triidratada)$/i;

function stripCommonSaltSuffix(folded: string): string {
  let current = folded;
  for (let i = 0; i < 2; i++) {
    const next = current.replace(COMMON_SALT_SUFFIX_RE, "").trim();
    if (next === current) break;
    current = next;
  }
  return current;
}

const TO_BR_MAP = new Map<string, string>();
const TO_US_MAP = new Map<string, string>();

for (const entry of CROSS_REGION_ALIASES) {
  const usKeys = [entry.us, ...(entry.usAliases ?? [])];
  const brKeys = [entry.br, ...(entry.brAliases ?? [])];

  for (const key of [...usKeys, ...brKeys]) {
    const folded = foldKey(key);
    TO_BR_MAP.set(folded, entry.br);
    TO_US_MAP.set(folded, entry.us);
  }
}

/**
 * Translates common active ingredient names between US (English) and BR (Portuguese)
 * in a case- and accent-insensitive way. Falls back to the original trimmed name
 * if no alias mapping exists.
 */
export function translateDrugName(name: string, targetRegion: Region): string {
  const trimmed = name.trim();
  if (!trimmed) return "";

  const targetMap = targetRegion === "br" ? TO_BR_MAP : TO_US_MAP;
  const folded = foldKey(trimmed);

  const direct = targetMap.get(folded);
  if (direct) return direct;

  const stripped = stripCommonSaltSuffix(folded);
  if (stripped && stripped !== folded) {
    const strippedMatch = targetMap.get(stripped);
    if (strippedMatch) return strippedMatch;
  }

  return trimmed;
}
