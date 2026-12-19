import {
  getClassSearchTermGroups,
  identifyCuratedPharmClasses,
  type CuratedPharmClassId,
} from "./pharm-classes";
import { stripSaltSuffix } from "./rxnorm";
import {
  getSharedRiskLabel,
  getSharedRiskPatterns,
  SHARED_RISK_PROFILES,
} from "./shared-risks";
import {
  buildFoldedIndex,
  escapeRegex,
  extractSentenceSnappedExcerpt,
  foldDiacritics,
} from "./text-matching";
import type {
  CheckInteractionsResponse,
  DrugLabelRecord,
  ExcerptMatchType,
  LabelExcerptMatch,
  LabelSectionKey,
  PairInteractionResult,
  PairMatchType,
  Region,
  SectionCategory,
  SelectedDrug,
  SharedRiskDrugEvidence,
} from "./types";

const SECTION_LABELS: Record<LabelSectionKey, string> = {
  drug_interactions: "Drug Interactions",
  contraindications: "Contraindications",
  warnings: "Warnings & Precautions",
  boxed_warning: "Boxed Warning",
  adverse_reactions: "Adverse Reactions",
};

const SECTION_CATEGORIES: Record<LabelSectionKey, SectionCategory> = {
  drug_interactions: "interaction",
  contraindications: "contraindication",
  warnings: "warning",
  boxed_warning: "warning",
  adverse_reactions: "warning",
};

const SECTION_CATEGORY_RANK: Record<SectionCategory, number> = {
  interaction: 0,
  contraindication: 1,
  warning: 2,
};

const EXCERPT_MATCH_TYPE_RANK: Record<ExcerptMatchType, number> = {
  direct: 0,
  class: 1,
  shared_risk: 2,
  cross_sensitivity: 3,
};

const HIGH_SIGNAL_CLINICAL_CUES = [
  // EN
  "contraindicated",
  "contraindication",
  "avoid",
  "concomitant",
  "concomitantly",
  "co-administration",
  "coadministration",
  "concurrent",
  "concurrently",
  "discontinue",
  // PT-BR (diacritic-folded)
  "contraindicado",
  "contraindicada",
  "contraindicacao",
  "evitar",
  "uso concomitante",
  "concomitante",
  "concomitantemente",
  "coadministracao",
  "descontinuar",
];

const CLINICAL_INTERACTION_CUES = [
  // EN
  "increase",
  "increases",
  "increased",
  "decrease",
  "decreases",
  "decreased",
  "risk",
  "toxicity",
  "myopathy",
  "rhabdomyolysis",
  "metabolism",
  "metabolized",
  "cyp3a4",
  "cyp2d6",
  "cyp2c9",
  "inhibitor",
  "inhibitors",
  "inducer",
  "inducers",
  "concentrations",
  "monitor",
  "monitoring",
  "dosage",
  // PT-BR (diacritic-folded)
  "aumento",
  "aumenta",
  "aumentar",
  "reducao",
  "reduz",
  "risco",
  "toxicidade",
  "miopatia",
  "rabdomiolise",
  "metabolismo",
  "metabolizado",
  "inibidor",
  "inibidores",
  "indutor",
  "indutores",
  "concentracao",
  "concentracoes",
  "monitorar",
  "monitoramento",
  "posologia",
];

const HIGH_SIGNAL_CUE_REGEX = new RegExp(
  `(?<![a-z0-9])(?:${HIGH_SIGNAL_CLINICAL_CUES.map((c) =>
    c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  ).join("|")})(?![a-z0-9])`,
  "gi"
);

const CLINICAL_INTERACTION_CUE_REGEX = new RegExp(
  `(?<![a-z0-9])(?:${CLINICAL_INTERACTION_CUES.map((c) =>
    c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  ).join("|")})(?![a-z0-9])`,
  "gi"
);

const HIGHLIGHTS_CROSS_REF_REGEX = /\(\s*\d+(?:\.\d+)+\s*\)/g;
const BULLET_MARKER_REGEX = /[•▪◦]/g;

const NON_INTERACTION_STUDY_PATTERNS = [
  // EN
  "no clinically significant",
  "no clinically relevant",
  "no significant (?:drug )?interaction",
  "no significant pharmacokinetic",
  "no effect on the pharmacokinetics",
  "did not (?:significantly |clinically )?(?:alter|affect|change|increase|decrease) the pharmacokinetics",
  "does not (?:significantly |clinically )?(?:alter|affect|change|increase|decrease) the pharmacokinetics",
  "did not (?:significantly |clinically )?interact with",
  "does not (?:significantly |clinically )?interact with",
  // PT-BR (diacritic-folded)
  "sem interacao clinicamente significativa",
  "sem interacao clinicamente relevante",
  "sem alteracao clinicamente significativa",
  "sem alteracao clinicamente relevante",
  "nao alterou (?:significativamente )?a farmacocinetica",
  "nao altera (?:significativamente )?a farmacocinetica",
  "nao houve interacao clinicamente significativa",
  "nao apresentou interacao clinicamente significativa",
];

const NON_INTERACTION_STUDY_REGEX = new RegExp(
  `(?<![a-z0-9])(?:${NON_INTERACTION_STUDY_PATTERNS.join("|")})(?![a-z0-9])`,
  "gi"
);

const NEGATIVE_STUDY_CONTRAST_REGEX =
  /(?<![a-z0-9])(?:but|however|although|except|yet|nevertheless|nonetheless|whereas|mas|porem|contudo|entretanto|exceto|embora|todavia)(?![a-z0-9])/i;

const NEGATIVE_STUDY_WARNING_CUE_REGEX =
  /(?<![a-z0-9])(?:avoid|contraindicated|contraindication|caution|warning|monitor|monitoring|discontinue|bleeding|hemorrhage|toxicity|toxic|myopathy|rhabdomyolysis|fatal|serious|severe|increase|increases|increased|decrease|decreases|decreased|elevate|elevated|reduce|reduces|reduced|potentiate|potentiates|inhibit|inhibits|inhibition|induce|induces|induction|risk|adverse|dosage adjustment|dose adjustment|evitar|evite|contraindicado|contraindicada|contraindicacao|cautela|precaucao|advertencia|monitorar|monitoramento|descontinuar|sangramento|hemorragia|toxicidade|miopatia|rabdomiolise|grave|aumenta|aumentar|aumento|reduz|reduzir|reducao|potencializa|inibe|inibicao|induz|inducao|risco|ajuste de dose)(?![a-z0-9])/i;

/**
 * Returns true only when a sentence-bounded context is a pure negative-interaction
 * clinical pharmacology statement with no contrast clause or actionable warning cues.
 */
export function isPureNegativeInteractionStatement(
  contextWindow: string
): boolean {
  if (!contextWindow) return false;
  const folded = foldDiacritics(contextWindow).toLowerCase();
  NON_INTERACTION_STUDY_REGEX.lastIndex = 0;
  if (!NON_INTERACTION_STUDY_REGEX.test(folded)) return false;
  if (NEGATIVE_STUDY_CONTRAST_REGEX.test(folded)) return false;
  NON_INTERACTION_STUDY_REGEX.lastIndex = 0;
  const residual = folded.replace(NON_INTERACTION_STUDY_REGEX, " ");
  return !NEGATIVE_STUDY_WARNING_CUE_REGEX.test(residual);
}

function getCleanedExcerptLength(excerpt: string): number {
  return excerpt
    .replace(/^[….\s]+|[….\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim().length;
}

/**
 * Scores a `direct` match excerpt so substantive clinical subsections outrank
 * FDA/ANVISA highlights summaries or bare cross-reference lists.
 */
export function scoreDirectMatchExcerpt(excerpt: string): number {
  const folded = foldDiacritics(excerpt).toLowerCase();

  // Reward distinct high-signal interaction/actionability cues
  const matchedHighSignal = new Set<string>();
  let highMatch: RegExpExecArray | null;
  HIGH_SIGNAL_CUE_REGEX.lastIndex = 0;
  while ((highMatch = HIGH_SIGNAL_CUE_REGEX.exec(folded)) !== null) {
    matchedHighSignal.add(highMatch[0]);
  }

  // Reward distinct supporting clinical interaction cues
  const matchedCues = new Set<string>();
  let cueMatch: RegExpExecArray | null;
  CLINICAL_INTERACTION_CUE_REGEX.lastIndex = 0;
  while ((cueMatch = CLINICAL_INTERACTION_CUE_REGEX.exec(folded)) !== null) {
    matchedCues.add(cueMatch[0]);
  }
  let score = matchedHighSignal.size * 5 + matchedCues.size * 3;

  // Penalize numbered highlights/summary lists with multiple "( 4.x )" / "( 5.x )" cross-refs
  const crossRefCount = (excerpt.match(HIGHLIGHTS_CROSS_REF_REGEX) ?? []).length;
  if (crossRefCount >= 2) {
    score -= 12 + (crossRefCount - 2) * 5;
  }

  // Penalize bulleted summary lists
  const bulletCount = (excerpt.match(BULLET_MARKER_REGEX) ?? []).length;
  if (bulletCount >= 2) {
    score -= 6 + (bulletCount - 2) * 2;
  }

  // Penalize explicit non-interaction clinical pharmacology statements so actionable warnings rank higher
  const nonInteractionCount = (
    folded.match(NON_INTERACTION_STUDY_REGEX) ?? []
  ).length;
  if (nonInteractionCount > 0) {
    score -= 18 + (nonInteractionCount - 1) * 6;
  }

  return score;
}

/**
 * Deduplicates repeated `direct` matches within the same (sourceDrug, targetDrug, section),
 * keeping the single most informative excerpt and recording dropped occurrences in
 * `additionalMentions`. Leaves `class`, `shared_risk`, and `cross_sensitivity` untouched.
 */
export function deduplicateDirectMatches(
  matches: LabelExcerptMatch[]
): LabelExcerptMatch[] {
  const directGroups = new Map<string, LabelExcerptMatch[]>();
  const orderedOutput: Array<
    { kind: "passthrough"; match: LabelExcerptMatch } | { kind: "directGroup"; key: string }
  > = [];

  for (const match of matches) {
    if (match.matchType !== "direct") {
      orderedOutput.push({ kind: "passthrough", match });
      continue;
    }

    const key = `${match.sourceDrugName.toLowerCase()}::${match.targetDrugName.toLowerCase()}::${match.section}`;
    const existing = directGroups.get(key);
    if (existing) {
      existing.push(match);
    } else {
      directGroups.set(key, [match]);
      orderedOutput.push({ kind: "directGroup", key });
    }
  }

  return orderedOutput.map((entry) => {
    if (entry.kind === "passthrough") return entry.match;

    const group = directGroups.get(entry.key)!;
    if (group.length === 1) return group[0];

    const ranked = [...group].sort((a, b) => {
      const scoreDiff =
        scoreDirectMatchExcerpt(b.excerpt) - scoreDirectMatchExcerpt(a.excerpt);
      if (scoreDiff !== 0) return scoreDiff;
      return (
        getCleanedExcerptLength(b.excerpt) - getCleanedExcerptLength(a.excerpt)
      );
    });

    const best = ranked[0];
    const mergedTerms = Array.from(
      new Set(group.flatMap((item) => item.matchedTerms))
    );

    return {
      ...best,
      matchedTerms: mergedTerms,
      additionalMentions: group.length - 1,
    };
  });
}

function getMatchSortGroup(match: LabelExcerptMatch): number {
  if (match.matchType === "direct" || match.matchType === "class") return 0;
  if (match.matchType === "shared_risk") return 1;
  return 2;
}

const CROSS_SENSITIVITY_WINDOW_CHARS = 180;

const CLASS_SECTION_SEVERITY_RANK: Record<LabelSectionKey, number> = {
  boxed_warning: 0,
  contraindications: 1,
  warnings: 2,
  drug_interactions: 3,
  adverse_reactions: 4,
};

const CROSS_SENSITIVITY_CUES = [
  // PT-BR
  "hipersensibilidade",
  "alergia",
  "alergico",
  "alergica",
  "angioedema",
  "anafilaxia",
  "broncospasmo",
  "urticaria",
  "reacao cruzada",
  // EN
  "hypersensitivity",
  "allergy",
  "allergic",
  "anaphylaxis",
  "bronchospasm",
  "cross-reactivity",
];

const CONCOMITANT_USE_GUARD_REGEX =
  /(?<![a-z0-9])(?:concomitant(?:ly)?|coadministr\w*|co-administr\w*|concurrent(?:ly)?|simultane\w*|contraindicated with|combined with|in combination with|given with|taken with|(?<!after\s)taking [^.]{0,40} with|contraindicad[oa] com|uso concomitante|administracao concomitante|uso simultaneo|em combinacao com|associad[oa] com|administrad[oa] com)(?![a-z0-9])/i;

const CROSS_SENSITIVITY_CUE_REGEX = new RegExp(
  `(?<![a-z0-9])(?:${CROSS_SENSITIVITY_CUES.map((c) =>
    c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  ).join("|")})(?![a-z0-9])`,
  "i"
);

const SENTENCE_CONTEXT_WINDOW_CHARS = 260;

/**
 * Extracts a sentence-bounded context around a match without splitting on semicolons,
 * so semicolon-joined contrast clauses (e.g., "...no pharmacokinetic interaction;
 * however, monitor for bleeding") remain intact for negative-study filtering.
 */
function extractSentenceContext(
  text: string,
  matchStart: number,
  matchEnd: number
): string {
  const rawStart = Math.max(0, matchStart - SENTENCE_CONTEXT_WINDOW_CHARS);
  const rawEnd = Math.min(text.length, matchEnd + SENTENCE_CONTEXT_WINDOW_CHARS);

  let before = text.slice(rawStart, matchStart);
  let after = text.slice(matchEnd, rawEnd);

  const backwardBoundary = /(?:\r?\n|[•▪◦]|[.!?]\s+|\b\d+\.\d+\s+)/g;
  let lastBoundaryEnd = 0;
  let bMatch: RegExpExecArray | null;
  while ((bMatch = backwardBoundary.exec(before)) !== null) {
    lastBoundaryEnd = bMatch.index + bMatch[0].length;
  }
  before = before.slice(lastBoundaryEnd);

  const forwardBoundary = /(?:\r?\n|[•▪◦]|[.!?](?:\s|$)|\b\d+\.\d+\s+)/;
  const fMatch = forwardBoundary.exec(after);
  if (fMatch) {
    after = after.slice(0, fMatch.index);
  }

  return `${before}${text.slice(matchStart, matchEnd)}${after}`.trim();
}

/**
 * Extracts a tight, sentence- and section-bounded clause around a match so
 * hypersensitivity cues from adjacent headings or unrelated sentences don't bleed in.
 */
export function extractCrossSensitivityContext(
  text: string,
  matchStart: number,
  matchEnd: number
): string {
  const rawStart = Math.max(0, matchStart - CROSS_SENSITIVITY_WINDOW_CHARS);
  const rawEnd = Math.min(text.length, matchEnd + CROSS_SENSITIVITY_WINDOW_CHARS);

  let before = text.slice(rawStart, matchStart);
  let after = text.slice(matchEnd, rawEnd);

  // Stop scanning backward at sentence boundaries, newlines, bullets, or numbered headings (e.g. "4.1 ")
  const backwardBoundary = /(?:\r?\n|[•▪◦]|[.!?;]\s+|\b\d+\.\d+\s+)/g;
  let lastBoundaryEnd = 0;
  let bMatch: RegExpExecArray | null;
  while ((bMatch = backwardBoundary.exec(before)) !== null) {
    lastBoundaryEnd = bMatch.index + bMatch[0].length;
  }
  before = before.slice(lastBoundaryEnd);

  // Stop scanning forward at sentence boundaries, newlines, bullets, or numbered headings
  const forwardBoundary = /(?:\r?\n|[•▪◦]|[.!?;](?:\s|$)|\b\d+\.\d+\s+)/;
  const fMatch = forwardBoundary.exec(after);
  if (fMatch) {
    after = after.slice(0, fMatch.index);
  }

  return `${before}${text.slice(matchStart, matchEnd)}${after}`.trim();
}

export function hasCrossSensitivityCue(contextWindow: string): boolean {
  if (!contextWindow) return false;
  const folded = foldDiacritics(contextWindow).toLowerCase();
  if (CONCOMITANT_USE_GUARD_REGEX.test(folded)) return false;
  return CROSS_SENSITIVITY_CUE_REGEX.test(folded);
}

const SEARCHABLE_SECTIONS: LabelSectionKey[] = [
  "drug_interactions",
  "contraindications",
  "warnings",
  "boxed_warning",
];

const SHARED_RISK_SECTIONS: LabelSectionKey[] = [...SEARCHABLE_SECTIONS];

const OTC_BRAND_STOPWORDS = new Set([
  "adult",
  "allergy",
  "arthritis",
  "basic",
  "caplet",
  "caplets",
  "capsule",
  "capsules",
  "chest",
  "child",
  "children",
  "clear",
  "complete",
  "congestion",
  "cough",
  "daily",
  "daytime",
  "digestive",
  "energy",
  "extra",
  "fever",
  "first",
  "gentle",
  "headache",
  "health",
  "heart",
  "herbal",
  "infant",
  "junior",
  "liquid",
  "maximum",
  "migraine",
  "mineral",
  "mucus",
  "multi",
  "muscle",
  "nasal",
  "natural",
  "night",
  "nighttime",
  "original",
  "prime",
  "rapid",
  "regular",
  "relief",
  "select",
  "severe",
  "sinus",
  "sleep",
  "smart",
  "stomach",
  "strength",
  "stress",
  "super",
  "tablet",
  "tablets",
  "throat",
  "total",
  "ultra",
  "value",
  "vitamin",
  "women",
]);

const ABSENCE_PRE_NEGATION_REGEX =
  /(?<![a-z0-9])(?:no (?:evidence of|cases? of|reports? of|risk of|clinically (?:relevant|significant)|significant|qt|qtc|prolongation|inhibition|induction|bleeding|hemorrhage|hyperkalemia|hepatotoxicity|nephrotoxicity|serotonin|torsades|acute|renal|hepatic|liver|kidney|drug-induced|cyp\w*|effect|change)|does not (?:significantly |clinically |markedly |appear to )?(?:cause|prolong|inhibit|induce|increase|affect|produce|result in|lead to)|did not (?:significantly |clinically )?(?:cause|prolong|inhibit|induce|increase|affect|produce|show|demonstrate|observe|report)|(?:is|are|was|were|has|have) not (?:been )?(?:associated with|expected|observed|reported|seen|shown|identified|linked to|metabolized (?:by|via)|metabolised (?:by|via)|a (?:substrate|inhibitor|inducer)|an (?:inhibitor|inducer))|not (?:associated with|expected|observed|reported|seen|shown|likely to cause|metabolized (?:by|via)|metabolised (?:by|via))|without (?:evidence of|prolongation|inhibition|induction|bleeding|risk of|clinically (?:relevant|significant)|significant|causing|increasing)|ausencia de|sem (?:evidencia de|prolongamento|casos? de|relatos? de|risco de|inibicao|inducao|alterac(?:ao|oes)|efeitos?)|nao (?:houve|causa|prolonga|inibe|induz|aumenta|produz|provoca|altera|apresentou|foi observad[oa]|foram observad[oa]s|foi relatad[oa]|foram relatad[oa]s|ha evidencia de|esta associad[oa] a|estao associad[oa]s a|e esperad[oa]|sao esperad[oa]s|e metabolizad[oa] (?:por|pel[oa]|via)|e (?:um |uma )?(?:inibidor|indutor|substrato)|se observou))(?![a-z0-9])/i;

const PASSIVE_COPULA_NEGATION_REGEX =
  /(?<![a-z0-9])(?:(?:is|are|was|were)\s+not\s+(?:significantly\s+|clinically\s+|extensively\s+|primarily\s+|substantially\s+)?(?:metabolized|metabolised)\s+(?:by|via)|not\s+(?:significantly\s+|clinically\s+|extensively\s+|primarily\s+|substantially\s+)?(?:metabolized|metabolised)\s+(?:by|via)|(?:is|are|was|were)\s+not\s+(?:a|an)\s+(?:strong\s+|potent\s+|moderate\s+|weak\s+|major\s+|significant\s+)?(?:(?:cytochrome\s+p450\s+|cyp\s*)(?:3a4|2d6)\s+)?(?:substrate|inhibitor|inducer)|(?:is|are|was|were)\s+not\s+(?:substrates|inhibitors|inducers)|nao\s+(?:e|sao|foi|foram)\s+(?:significativamente\s+|clinicamente\s+|extensivamente\s+|principalmente\s+)?metabolizad[oa]s?\s+(?:por|pel[oa]|via)|nao\s+(?:e|sao)\s+(?:um\s+|uma\s+)?(?:potente\s+|forte\s+|moderad[oa]\s+|frac[oa]\s+)?(?:(?:citocromo\s+p450\s+|cyp\s*)(?:3a4|2d6)\s+)?(?:inibidor(?:es|a|as)?|indutor(?:es|a|as)?|substrato(?:s)?))(?![a-z0-9])/i;

const IMMEDIATE_PRE_ABSENCE_REGEX =
  /(?:^|(?<![a-z0-9]))(?:(?:no|without)\s+|(?:neither|nor)\s+(?:(?:a|an|the)\s+)?(?:(?:strong|potent|moderate|weak|major|clinically\s+(?:relevant|significant)|significant)\s+)?)$/i;

const PRE_NEGATION_BOUNDARY_REGEX =
  /(?:[\r\n.!?;,]|(?<![a-z0-9])(?:but|however|although|yet|mas|porem|contudo|entretanto)(?![a-z0-9]))/gi;

const POST_NEGATION_BOUNDARY_REGEX =
  /(?:[\r\n.!?;,]|(?<![a-z0-9])(?:but|however|although|yet|mas|porem|contudo|entretanto)(?![a-z0-9]))/i;

const ABSENCE_POST_NEGATION_REGEX =
  /(?<![a-z0-9])(?:(?:is|are|was|were|has|have) not (?:been )?(?:observed|expected|reported|seen|shown|identified|associated|demonstrated|anticipated)|not (?:observed|expected|reported|seen|shown|anticipated)|did not occur|does not occur|nao (?:foi observad[oa]|foram observad[oa]s|e esperad[oa]|sao esperad[oa]s|foi relatad[oa]|foram relatad[oa]s|foi identificad[oa]|ocorreu|ocorreram|se observou))(?![a-z0-9])/i;

const POST_NEGATION_WINDOW_CHARS = 35;

export function isLocallyNegated(
  foldedText: string,
  matchStart: number,
  matchEnd = matchStart
): boolean {
  const rawWindowStart = Math.max(0, matchStart - 60);
  let before = foldedText.slice(rawWindowStart, matchStart);
  let lastBoundaryEnd = 0;
  let boundaryMatch: RegExpExecArray | null;
  PRE_NEGATION_BOUNDARY_REGEX.lastIndex = 0;
  while ((boundaryMatch = PRE_NEGATION_BOUNDARY_REGEX.exec(before)) !== null) {
    lastBoundaryEnd = boundaryMatch.index + boundaryMatch[0].length;
  }
  if (lastBoundaryEnd > 0) {
    before = before.slice(lastBoundaryEnd);
  }
  const clauseUpToMatchEnd = `${before}${foldedText.slice(matchStart, matchEnd)}`;
  if (
    IMMEDIATE_PRE_ABSENCE_REGEX.test(before) ||
    ABSENCE_PRE_NEGATION_REGEX.test(before) ||
    PASSIVE_COPULA_NEGATION_REGEX.test(clauseUpToMatchEnd)
  ) {
    return true;
  }

  const rawWindowEnd = Math.min(
    foldedText.length,
    matchEnd + POST_NEGATION_WINDOW_CHARS
  );
  let after = foldedText.slice(matchEnd, rawWindowEnd);
  const afterBoundaryMatch = POST_NEGATION_BOUNDARY_REGEX.exec(after);
  if (afterBoundaryMatch) {
    after = after.slice(0, afterBoundaryMatch.index);
  }
  return ABSENCE_POST_NEGATION_REGEX.test(after);
}

const MAX_FULL_SECTION_CHARS = 12000;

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

function capSectionText(text: string, maxChars = MAX_FULL_SECTION_CHARS): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const cutoff = trimmed.lastIndexOf(". ", maxChars);
  if (cutoff > maxChars - 500) {
    return `${trimmed.slice(0, cutoff + 1)} …`;
  }
  return `${trimmed.slice(0, maxChars).trim()}…`;
}

/**
 * Builds candidate literal search terms for a target drug (normalized name, salt-stripped root,
 * generic names, and recognizable single-word brand names).
 */
function buildDirectSearchTerms(
  drug: SelectedDrug,
  label?: DrugLabelRecord,
  region: Region = "us"
): string[] {
  const rawCandidates = new Set<string>();

  const addCandidate = (value: string) => {
    const clean = value.trim().toLowerCase();
    if (clean.length >= 4) {
      rawCandidates.add(clean);
    }
    const stripped = stripSaltSuffix(clean);
    if (stripped.length >= 4) {
      rawCandidates.add(stripped);
    }
    if (region === "br") {
      const ptStripped = stripPortugueseSalt(clean);
      if (ptStripped.length >= 4) {
        rawCandidates.add(ptStripped);
      }
    }
  };

  const addDrugAndParts = (value: string) => {
    addCandidate(value);
    for (const part of value.split(/[,/;+]/)) {
      addCandidate(part);
    }
  };

  addDrugAndParts(drug.name);
  addDrugAndParts(drug.normalizedName);

  if (label?.found) {
    for (const generic of label.genericNames) {
      addCandidate(generic);
      for (const part of generic.split(/[,/;+]|\s+(?:and|e)\s+/i)) {
        addCandidate(part);
      }
    }
    for (const brand of label.brandNames.slice(0, 3)) {
      const cleanBrand = brand.trim().toLowerCase();
      if (
        cleanBrand.length >= 5 &&
        !/\s/.test(cleanBrand) &&
        !OTC_BRAND_STOPWORDS.has(cleanBrand)
      ) {
        rawCandidates.add(cleanBrand);
      }
    }
  }

  return Array.from(rawCandidates).sort((a, b) => b.length - a.length);
}

const EXCERPT_CANDIDATE_POOL = 24;
const MAX_DIRECT_EXCERPTS_PER_SECTION = 6;

/**
 * Extracts readable, sentence-aware excerpts around accent- and case-insensitive
 * word-boundary regex matches in a drug label section.
 */
function extractExcerptsFromText(
  text: string,
  terms: string[],
  maxExcerpts = EXCERPT_CANDIDATE_POOL
): Array<{
  excerpt: string;
  matchedTerms: string[];
  primaryMatchedTerm: string;
  contextWindow: string;
  sentenceContext: string;
}> {
  if (!text || terms.length === 0) return [];

  const foldedTerms = Array.from(
    new Set(
      terms
        .map((t) => foldDiacritics(t).toLowerCase().trim())
        .filter((t) => t.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  if (foldedTerms.length === 0) return [];

  const { folded, indexMap } = buildFoldedIndex(text);
  const pattern = new RegExp(
    `(?<![a-z0-9])(${foldedTerms.map(escapeRegex).join("|")})(?![a-z0-9])`,
    "gi"
  );

  const matches: Array<{ index: number; end: number; term: string }> = [];

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(folded)) !== null) {
    const origStart = indexMap[match.index];
    const origEnd = indexMap[match.index + match[0].length - 1] + 1;
    matches.push({
      index: origStart,
      end: origEnd,
      term: text.slice(origStart, origEnd),
    });
    if (matches.length >= 60) break;
  }

  if (matches.length === 0) return [];

  const results: Array<{
    excerpt: string;
    matchedTerms: string[];
    primaryMatchedTerm: string;
    contextWindow: string;
    sentenceContext: string;
  }> = [];
  const usedRanges: Array<[number, number]> = [];

  for (const m of matches) {
    if (results.length >= maxExcerpts) break;

    if (usedRanges.some(([start, end]) => m.index >= start && m.index <= end)) {
      continue;
    }

    const { start, end, snippet } = extractSentenceSnappedExcerpt(
      text,
      m.index,
      m.end
    );

    usedRanges.push([start, end]);

    const snippetFolded = buildFoldedIndex(snippet);
    const snippetTerms = new Set<string>();
    const snippetRegex = new RegExp(
      `(?<![a-z0-9])(${foldedTerms.map(escapeRegex).join("|")})(?![a-z0-9])`,
      "gi"
    );
    let innerMatch: RegExpExecArray | null;
    while ((innerMatch = snippetRegex.exec(snippetFolded.folded)) !== null) {
      const sStart = snippetFolded.indexMap[innerMatch.index];
      const sEnd =
        snippetFolded.indexMap[innerMatch.index + innerMatch[0].length - 1] + 1;
      snippetTerms.add(snippet.slice(sStart, sEnd).toLowerCase());
    }

    const contextWindow = extractCrossSensitivityContext(text, m.index, m.end);
    const sentenceContext = extractSentenceContext(text, m.index, m.end);

    results.push({
      excerpt: snippet,
      matchedTerms: Array.from(snippetTerms),
      primaryMatchedTerm: m.term,
      contextWindow,
      sentenceContext,
    });
  }

  return results;
}

export function findDirectionalMatches(
  sourceDrug: SelectedDrug,
  sourceLabel: DrugLabelRecord,
  targetDrug: SelectedDrug,
  targetLabel?: DrugLabelRecord,
  region: Region = "us"
): LabelExcerptMatch[] {
  if (!sourceLabel.found) return [];

  const directTerms = buildDirectSearchTerms(targetDrug, targetLabel, region);
  const classGroups =
    targetLabel?.found && targetLabel.pharmClasses.length > 0
      ? getClassSearchTermGroups(targetLabel.pharmClasses, region)
      : [];

  const directMatches: LabelExcerptMatch[] = [];
  const classMatches: LabelExcerptMatch[] = [];
  const seenExcerpts = new Set<string>();

  const normalizeExcerptKey = (section: LabelSectionKey, excerpt: string) =>
    `${section}::${excerpt.replace(/\s+/g, " ").trim().toLowerCase()}`;

  for (const section of SEARCHABLE_SECTIONS) {
    const blocks = sourceLabel.sections[section] ?? [];
    if (!blocks.length) continue;

    const combinedText = blocks.join(" ");
    const fullSectionText = capSectionText(combinedText);
    const sectionCategory = SECTION_CATEGORIES[section];
    const isContraindicationOrWarning =
      sectionCategory === "contraindication" || sectionCategory === "warning";

    // Tier 1: Direct literal drug mention (filter negative PK & score before capping)
    if (directTerms.length > 0) {
      const excerpts = extractExcerptsFromText(
        combinedText,
        directTerms,
        EXCERPT_CANDIDATE_POOL
      );
      const sectionDirectCandidates: LabelExcerptMatch[] = [];
      const seenDirectKeys = new Set<string>();

      for (const item of excerpts) {
        if (isPureNegativeInteractionStatement(item.sentenceContext)) continue;

        const excerptKey = normalizeExcerptKey(section, item.excerpt);
        if (seenExcerpts.has(excerptKey) || seenDirectKeys.has(excerptKey)) {
          continue;
        }
        seenDirectKeys.add(excerptKey);

        const matchType: ExcerptMatchType =
          isContraindicationOrWarning &&
          hasCrossSensitivityCue(item.contextWindow)
            ? "cross_sensitivity"
            : "direct";

        sectionDirectCandidates.push({
          sourceDrugName: sourceDrug.name,
          targetDrugName: targetDrug.name,
          matchType,
          primaryMatchedTerm: item.primaryMatchedTerm,
          section,
          sectionCategory,
          sectionLabel: SECTION_LABELS[section],
          excerpt: item.excerpt,
          fullSectionText,
          matchedTerms: item.matchedTerms,
          sourceDailyMedUrl: sourceLabel.dailyMedUrl,
        });
      }

      sectionDirectCandidates.sort((a, b) => {
        if (a.matchType !== b.matchType) {
          return a.matchType === "direct" ? -1 : 1;
        }
        const scoreDiff =
          scoreDirectMatchExcerpt(b.excerpt) - scoreDirectMatchExcerpt(a.excerpt);
        if (scoreDiff !== 0) return scoreDiff;
        return (
          getCleanedExcerptLength(b.excerpt) - getCleanedExcerptLength(a.excerpt)
        );
      });

      const keptDirect = sectionDirectCandidates.slice(
        0,
        MAX_DIRECT_EXCERPTS_PER_SECTION
      );
      for (const match of keptDirect) {
        seenExcerpts.add(normalizeExcerptKey(section, match.excerpt));
        directMatches.push(match);
      }
    }

    // Tier 2: Pharmacological class-level mention (filter negative PK & score before capping at 2 per section)
    const sectionClassMatches: LabelExcerptMatch[] = [];
    const seenClassKeys = new Set<string>();
    for (const group of classGroups) {
      const excerpts = extractExcerptsFromText(
        combinedText,
        group.terms,
        EXCERPT_CANDIDATE_POOL
      );
      for (const item of excerpts) {
        if (isPureNegativeInteractionStatement(item.sentenceContext)) continue;

        const excerptKey = normalizeExcerptKey(section, item.excerpt);
        if (seenExcerpts.has(excerptKey) || seenClassKeys.has(excerptKey)) {
          continue;
        }
        seenClassKeys.add(excerptKey);

        const matchType: ExcerptMatchType =
          isContraindicationOrWarning &&
          hasCrossSensitivityCue(item.contextWindow)
            ? "cross_sensitivity"
            : "class";

        sectionClassMatches.push({
          sourceDrugName: sourceDrug.name,
          targetDrugName: targetDrug.name,
          matchType,
          matchedClass: group.className,
          primaryMatchedTerm: item.primaryMatchedTerm,
          section,
          sectionCategory,
          sectionLabel: SECTION_LABELS[section],
          excerpt: item.excerpt,
          fullSectionText,
          matchedTerms: item.matchedTerms,
          sourceDailyMedUrl: sourceLabel.dailyMedUrl,
        });
      }
    }

    sectionClassMatches.sort((a, b) => {
      if (a.matchType !== b.matchType) {
        return a.matchType === "class" ? -1 : 1;
      }
      const scoreDiff =
        scoreDirectMatchExcerpt(b.excerpt) - scoreDirectMatchExcerpt(a.excerpt);
      if (scoreDiff !== 0) return scoreDiff;
      return (
        getCleanedExcerptLength(b.excerpt) - getCleanedExcerptLength(a.excerpt)
      );
    });
    const keptClass = sectionClassMatches.slice(0, 2);
    for (const match of keptClass) {
      seenExcerpts.add(normalizeExcerptKey(section, match.excerpt));
      classMatches.push(match);
    }
  }

  classMatches.sort((a, b) => {
    if (a.matchType !== b.matchType) {
      return a.matchType === "class" ? -1 : 1;
    }
    const severityDiff =
      CLASS_SECTION_SEVERITY_RANK[a.section] -
      CLASS_SECTION_SEVERITY_RANK[b.section];
    if (severityDiff !== 0) return severityDiff;
    const scoreDiff =
      scoreDirectMatchExcerpt(b.excerpt) - scoreDirectMatchExcerpt(a.excerpt);
    if (scoreDiff !== 0) return scoreDiff;
    return (
      getCleanedExcerptLength(b.excerpt) - getCleanedExcerptLength(a.excerpt)
    );
  });

  // Present direct mentions before class-level mentions; cap class excerpts per direction for readability
  return [...directMatches, ...classMatches.slice(0, 3)];
}

function buildSharedRiskRegex(patterns: string[]): RegExp {
  return new RegExp(
    `(?<![a-z0-9])(${patterns.join("|")})(?![a-z0-9])`,
    "gi"
  );
}

/**
 * Finds the first readable excerpt in a drug's safety sections matching a shared-risk regex.
 */
function findDrugRiskEvidence(
  drug: SelectedDrug,
  label: DrugLabelRecord,
  patterns: string[],
  sectionsToSearch: LabelSectionKey[] = SHARED_RISK_SECTIONS
): SharedRiskDrugEvidence | null {
  if (!label.found || patterns.length === 0) return null;

  for (const section of sectionsToSearch) {
    const blocks = label.sections[section] ?? [];
    if (!blocks.length) continue;

    const combinedText = blocks.join(" ");
    const { folded, indexMap } = buildFoldedIndex(combinedText);
    const regex = buildSharedRiskRegex(patterns);
    let match: RegExpExecArray | null;
    let validMatch: RegExpExecArray | null = null;
    while ((match = regex.exec(folded)) !== null) {
      if (!isLocallyNegated(folded, match.index, match.index + match[0].length)) {
        validMatch = match;
        break;
      }
    }
    if (!validMatch) continue;

    const origStart = indexMap[validMatch.index];
    const origEnd = indexMap[validMatch.index + validMatch[0].length - 1] + 1;
    const primaryMatchedTerm = combinedText.slice(origStart, origEnd);

    const { snippet } = extractSentenceSnappedExcerpt(
      combinedText,
      origStart,
      origEnd
    );

    const snippetFolded = buildFoldedIndex(snippet);
    const snippetTerms = new Set<string>();
    const snippetRegex = buildSharedRiskRegex(patterns);
    let innerMatch: RegExpExecArray | null;
    while ((innerMatch = snippetRegex.exec(snippetFolded.folded)) !== null) {
      const sStart = snippetFolded.indexMap[innerMatch.index];
      const sEnd =
        snippetFolded.indexMap[innerMatch.index + innerMatch[0].length - 1] + 1;
      snippetTerms.add(snippet.slice(sStart, sEnd).toLowerCase());
    }

    return {
      drugName: drug.name,
      section,
      sectionCategory: SECTION_CATEGORIES[section],
      sectionLabel: SECTION_LABELS[section],
      excerpt: snippet,
      fullSectionText: capSectionText(combinedText),
      matchedTerms: Array.from(snippetTerms),
      primaryMatchedTerm,
      dailyMedUrl: label.dailyMedUrl,
    };
  }

  return null;
}

/**
 * Tier 3: Detects shared pharmacodynamic, pharmacokinetic (CYP450), and
 * organ-toxicity risks where both drugs independently reference the same
 * risk or pathway even when neither label names the other.
 */
export function findSharedRiskMatches(
  drugA: SelectedDrug,
  labelA: DrugLabelRecord,
  drugB: SelectedDrug,
  labelB: DrugLabelRecord,
  existingMatches: LabelExcerptMatch[],
  region: Region = "us"
): LabelExcerptMatch[] {
  if (!labelA.found || !labelB.found) return [];

  const directOrClassMatches = existingMatches.filter(
    (m) => m.matchType === "direct" || m.matchType === "class"
  );

  const sharedMatches: LabelExcerptMatch[] = [];

  for (const profile of SHARED_RISK_PROFILES) {
    const patterns = getSharedRiskPatterns(profile, region);
    if (patterns.length === 0) continue;

    // Avoid duplicate spam when a direct or class match already covers the exact same risk
    const alreadyCovered = directOrClassMatches.some((m) => {
      const checkRegex = buildSharedRiskRegex(patterns);
      return checkRegex.test(foldDiacritics(m.excerpt).toLowerCase());
    });
    if (alreadyCovered) continue;

    const evidenceA = findDrugRiskEvidence(
      drugA,
      labelA,
      patterns,
      SHARED_RISK_SECTIONS
    );
    if (!evidenceA) continue;

    const evidenceB = findDrugRiskEvidence(
      drugB,
      labelB,
      patterns,
      SHARED_RISK_SECTIONS
    );
    if (!evidenceB) continue;

    const riskLabel = getSharedRiskLabel(profile, region);
    const primaryEvidence =
      SECTION_CATEGORY_RANK[evidenceA.sectionCategory] <=
      SECTION_CATEGORY_RANK[evidenceB.sectionCategory]
        ? evidenceA
        : evidenceB;

    sharedMatches.push({
      sourceDrugName: drugA.name,
      targetDrugName: drugB.name,
      matchType: "shared_risk",
      riskId: profile.id,
      riskLabel,
      riskCategory: profile.category,
      sharedRiskEvidence: {
        drugA: evidenceA,
        drugB: evidenceB,
      },
      primaryMatchedTerm: primaryEvidence.primaryMatchedTerm,
      section: primaryEvidence.section,
      sectionCategory: primaryEvidence.sectionCategory,
      sectionLabel: primaryEvidence.sectionLabel,
      excerpt: primaryEvidence.excerpt,
      matchedTerms: Array.from(
        new Set([...evidenceA.matchedTerms, ...evidenceB.matchedTerms])
      ),
      sourceDailyMedUrl: primaryEvidence.dailyMedUrl,
    });
  }

  return sharedMatches;
}

function trimBoxedWarning(text: string | null): string | null {
  if (!text) return null;
  const cleaned = text.replace(/^WARNING:\s*/i, "").trim();
  if (cleaned.length <= 520) return cleaned;
  const cutoff = cleaned.lastIndexOf(". ", 520);
  if (cutoff > 220) {
    return `${cleaned.slice(0, cutoff + 1)} …`;
  }
  return `${cleaned.slice(0, 520).trim()}…`;
}

function resolvePairMatchType(matches: LabelExcerptMatch[]): PairMatchType {
  const hasDirect = matches.some((m) => m.matchType === "direct");
  const hasClass = matches.some((m) => m.matchType === "class");
  const hasSharedRisk = matches.some((m) => m.matchType === "shared_risk");
  const hasCrossSensitivity = matches.some(
    (m) => m.matchType === "cross_sensitivity"
  );

  if (hasDirect && hasClass) return "both";
  if (hasDirect) return "direct";
  if (hasClass) return "class";
  if (hasSharedRisk) return "shared_risk";
  if (hasCrossSensitivity) return "cross_sensitivity";
  return "none";
}

function buildTherapeuticDuplicationExcerpt(
  classLabel: string,
  region: Region
): string {
  if (region === "br") {
    return `Duplicidade terapêutica (mesma classe: ${classLabel}) — combinar dois medicamentos da mesma classe aumenta o risco de efeitos adversos aditivos sem benefício clínico claro. Consulte um médico ou farmacêutico.`;
  }
  return `Therapeutic duplication (same class: ${classLabel}) — taking two drugs from the same pharmacologic class increases the risk of additive adverse effects without clear clinical benefit. Consult a clinician or pharmacist.`;
}

/**
 * Detects when two distinct drugs belong to the same curated high-signal
 * pharmacologic class, surfacing at most one therapeutic duplication alert
 * per shared class per pair even when neither label cites the other by name.
 */
export function findTherapeuticDuplicationMatches(
  drugA: SelectedDrug,
  labelA: DrugLabelRecord,
  drugB: SelectedDrug,
  labelB: DrugLabelRecord,
  region: Region = "us"
): LabelExcerptMatch[] {
  const normA = foldDiacritics(drugA.normalizedName).toLowerCase().trim();
  const normB = foldDiacritics(drugB.normalizedName).toLowerCase().trim();
  if (normA && normB && normA === normB) return [];
  if (drugA.rxcui && drugB.rxcui && drugA.rxcui === drugB.rxcui) return [];

  const namesA = [
    drugA.name,
    drugA.normalizedName,
    ...(labelA.found ? labelA.genericNames : []),
  ];
  const namesB = [
    drugB.name,
    drugB.normalizedName,
    ...(labelB.found ? labelB.genericNames : []),
  ];

  const classesA = identifyCuratedPharmClasses(
    namesA,
    labelA.pharmClasses,
    region
  );
  const classesB = identifyCuratedPharmClasses(
    namesB,
    labelB.pharmClasses,
    region
  );

  if (classesA.length === 0 || classesB.length === 0) return [];

  const classIdsB = new Set(classesB.map((c) => c.id));
  const seenShared = new Set<CuratedPharmClassId>();
  const duplicationMatches: LabelExcerptMatch[] = [];

  for (const cls of classesA) {
    if (!classIdsB.has(cls.id) || seenShared.has(cls.id)) continue;
    seenShared.add(cls.id);

    const excerpt = buildTherapeuticDuplicationExcerpt(cls.label, region);

    duplicationMatches.push({
      sourceDrugName: drugA.name,
      targetDrugName: drugB.name,
      matchType: "class",
      isTherapeuticDuplication: true,
      matchedClass: cls.label,
      primaryMatchedTerm: cls.label,
      section: "warnings",
      sectionCategory: "warning",
      sectionLabel: SECTION_LABELS.warnings,
      excerpt,
      fullSectionText: excerpt,
      matchedTerms: [],
      sourceDailyMedUrl: labelA.dailyMedUrl ?? labelB.dailyMedUrl ?? null,
    });
  }

  return duplicationMatches;
}

export function buildInteractionReport(
  drugs: SelectedDrug[],
  labels: DrugLabelRecord[],
  region: Region = "us"
): CheckInteractionsResponse {
  const pairs: PairInteractionResult[] = [];
  const sectionTexts: Record<string, string> = {};

  const getDrugKey = (drug: SelectedDrug) =>
    drug.rxcui || drug.slug || drug.normalizedName;

  const registerSectionText = (
    drug: SelectedDrug,
    section: LabelSectionKey,
    text?: string
  ): string | undefined => {
    if (!text) return undefined;
    const key = `${getDrugKey(drug)}::${section}`;
    if (!(key in sectionTexts)) {
      sectionTexts[key] = capSectionText(text);
    }
    return key;
  };

  const compactMatch = (
    match: LabelExcerptMatch,
    drugA: SelectedDrug,
    drugB: SelectedDrug
  ): LabelExcerptMatch => {
    if (match.matchType === "shared_risk" && match.sharedRiskEvidence) {
      const { drugA: evA, drugB: evB } = match.sharedRiskEvidence;
      const keyA = registerSectionText(drugA, evA.section, evA.fullSectionText);
      const keyB = registerSectionText(drugB, evB.section, evB.fullSectionText);
      const { fullSectionText: _omitTop, ...restMatch } = match;
      const { fullSectionText: _omitA, ...restA } = evA;
      const { fullSectionText: _omitB, ...restB } = evB;
      void _omitTop;
      void _omitA;
      void _omitB;

      return {
        ...restMatch,
        sharedRiskEvidence: {
          drugA: { ...restA, sectionTextKey: keyA },
          drugB: { ...restB, sectionTextKey: keyB },
        },
      };
    }

    if (match.isTherapeuticDuplication) {
      const { fullSectionText: _omitDup, ...restDup } = match;
      void _omitDup;
      return restDup;
    }

    const sourceDrug =
      match.sourceDrugName === drugA.name ? drugA : drugB;
    const sectionTextKey = registerSectionText(
      sourceDrug,
      match.section,
      match.fullSectionText
    );
    const { fullSectionText: _omitFull, ...rest } = match;
    void _omitFull;
    return sectionTextKey ? { ...rest, sectionTextKey } : rest;
  };

  for (let i = 0; i < drugs.length; i++) {
    for (let j = i + 1; j < drugs.length; j++) {
      const drugA = drugs[i];
      const drugB = drugs[j];
      const labelA = labels[i];
      const labelB = labels[j];

      const matchesAtoB = findDirectionalMatches(
        drugA,
        labelA,
        drugB,
        labelB,
        region
      );
      const matchesBtoA = findDirectionalMatches(
        drugB,
        labelB,
        drugA,
        labelA,
        region
      );
      const directionalMatches = deduplicateDirectMatches([
        ...matchesAtoB,
        ...matchesBtoA,
      ]);
      const duplicationMatches = findTherapeuticDuplicationMatches(
        drugA,
        labelA,
        drugB,
        labelB,
        region
      );
      const sharedRiskMatches = findSharedRiskMatches(
        drugA,
        labelA,
        drugB,
        labelB,
        directionalMatches,
        region
      );
      const allMatches = [
        ...directionalMatches,
        ...duplicationMatches,
        ...sharedRiskMatches,
      ]
        .sort((a, b) => {
          const groupDiff = getMatchSortGroup(a) - getMatchSortGroup(b);
          if (groupDiff !== 0) return groupDiff;
          const sectionDiff =
            SECTION_CATEGORY_RANK[a.sectionCategory] -
            SECTION_CATEGORY_RANK[b.sectionCategory];
          if (sectionDiff !== 0) return sectionDiff;
          return (
            EXCERPT_MATCH_TYPE_RANK[a.matchType] -
            EXCERPT_MATCH_TYPE_RANK[b.matchType]
          );
        })
        .map((match) => compactMatch(match, drugA, drugB));

      const missingLabels: string[] = [];
      if (!labelA.found) missingLabels.push(drugA.name);
      if (!labelB.found) missingLabels.push(drugB.name);

      const matchType = resolvePairMatchType(allMatches);

      let status: PairInteractionResult["status"] = "no_mention_found";
      if (matchType !== "none") {
        status = "mention_found";
      } else if (missingLabels.length > 0) {
        status = "incomplete_data";
      }

      pairs.push({
        pairId: `${drugA.rxcui || drugA.slug || drugA.normalizedName}__${drugB.rxcui || drugB.slug || drugB.normalizedName}`,
        drugA,
        drugB,
        status,
        matchType,
        matches: allMatches,
        missingLabels,
      });
    }
  }

  // Sort pairs with actionable findings first: both -> direct -> class -> shared_risk -> cross_sensitivity -> incomplete -> none
  const matchTypeRank: Record<PairMatchType, number> = {
    both: 0,
    direct: 1,
    class: 2,
    shared_risk: 3,
    cross_sensitivity: 4,
    none: 5,
  };

  pairs.sort((a, b) => {
    const rankDiff = matchTypeRank[a.matchType] - matchTypeRank[b.matchType];
    if (rankDiff !== 0) return rankDiff;
    const statusRank = { mention_found: 0, incomplete_data: 1, no_mention_found: 2 };
    return statusRank[a.status] - statusRank[b.status];
  });

  const drugsSummary = drugs.map((drug, idx) => {
    const label = labels[idx];
    return {
      rxcui: drug.rxcui,
      slug: label.slug ?? drug.slug,
      name: drug.name,
      normalizedName: drug.normalizedName,
      foundInOpenFda: label.found,
      genericNames: label.genericNames,
      brandNames: label.brandNames,
      pharmClasses: label.pharmClasses,
      setId: label.setId,
      dailyMedUrl: label.dailyMedUrl,
      hasBoxedWarning: label.hasBoxedWarning,
      boxedWarningExcerpt: trimBoxedWarning(label.boxedWarningText),
      effectiveTime: label.effectiveTime,
      errorCode: label.errorCode,
      errorMessage: label.errorMessage,
    };
  });

  return {
    region,
    checkedAt: new Date().toISOString(),
    drugs: drugsSummary,
    pairs,
    sectionTexts,
    summary: {
      totalDrugs: drugs.length,
      totalPairs: pairs.length,
      pairsWithMentions: pairs.filter((p) => p.status === "mention_found").length,
      directMentionPairs: pairs.filter((p) =>
        p.matches.some((m) => m.matchType === "direct")
      ).length,
      classMentionPairs: pairs.filter((p) =>
        p.matches.some((m) => m.matchType === "class")
      ).length,
      sharedRiskPairs: pairs.filter((p) =>
        p.matches.some((m) => m.matchType === "shared_risk")
      ).length,
      crossSensitivityPairs: pairs.filter((p) =>
        p.matches.some((m) => m.matchType === "cross_sensitivity")
      ).length,
      drugsWithBoxedWarning: drugsSummary.filter((d) => d.hasBoxedWarning).length,
      drugsNotFound: drugsSummary.filter((d) => !d.foundInOpenFda).length,
      rateLimited: labels.some((l) => l.errorCode === "RATE_LIMITED"),
    },
  };
}
