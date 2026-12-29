import { unstable_cache } from "next/cache";
import { stripPortugueseSalt } from "./interactions";
import {
  extractPharmClasses,
  foldDiacritics,
  inferPortuguesePharmClasses,
} from "./pharm-classes";
import { normalizeDrugName, toTitleCase } from "./rxnorm";
import { sanitizeExternalUrl } from "./url";
import type {
  DrugLabelRecord,
  DrugSuggestion,
  LabelSectionKey,
  SelectedDrug,
} from "./types";

const PRESCRI_BASE_URL = "https://remedios.prescri.com.br/api/public/v1";
const CACHE_TTL_SECONDS = 86400 * 7;
const FETCH_TIMEOUT_MS = 8000;
const TOTAL_FETCH_BUDGET_MS = 10_000;
const MAX_FALLBACK_BULA_ATTEMPTS = 3;

export type PrescriErrorCode =
  | "MISSING_API_KEY"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "UPSTREAM_ERROR";

export class PrescriApiError extends Error {
  statusCode: number;
  code: PrescriErrorCode;

  constructor(message: string, statusCode: number, code: PrescriErrorCode) {
    super(message);
    this.name = "PrescriApiError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function getPrescriApiKey(): string | null {
  const key = process.env.PRESCRI_API_KEY?.trim();
  return key ? key : null;
}

export function slugifyPortuguese(value: string): string {
  return foldDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function stripPrescriPresentationSuffix(slug: string): string | null {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;

  const withoutDosage = normalized.replace(
    /-\d+-?(?:mg|mcg|g|ml|ui|l)(?:-.*)?$/,
    ""
  );
  const stripped = (
    withoutDosage !== normalized
      ? withoutDosage
      : normalized.replace(/-\d+$/, "")
  ).replace(/-+$/, "");

  if (!stripped || stripped === normalized) return null;
  return stripped;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function readString(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  return "";
}

function readStringArray(value: unknown): string[] {
  if (typeof value === "string") {
    return value
      .split(/[,;/|+]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    const out: string[] = [];
    for (const entry of value) {
      if (typeof entry === "string" && entry.trim()) {
        out.push(entry.trim());
      } else {
        const rec = asRecord(entry);
        const label =
          readString(rec?.nome) ||
          readString(rec?.name) ||
          readString(rec?.descricao) ||
          readString(rec?.titulo);
        if (label) out.push(label);
      }
    }
    return out;
  }
  return [];
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  aacute: "á",
  Aacute: "Á",
  agrave: "à",
  Agrave: "À",
  acirc: "â",
  Acirc: "Â",
  atilde: "ã",
  Atilde: "Ã",
  ccedil: "ç",
  Ccedil: "Ç",
  eacute: "é",
  Eacute: "É",
  ecirc: "ê",
  Ecirc: "Ê",
  iacute: "í",
  Iacute: "Í",
  oacute: "ó",
  Oacute: "Ó",
  ocirc: "ô",
  Ocirc: "Ô",
  otilde: "õ",
  Otilde: "Õ",
  uacute: "ú",
  Uacute: "Ú",
  uuml: "ü",
  Uuml: "Ü",
  ordm: "º",
  ordf: "ª",
  ndash: "–",
  mdash: "—",
};

function decodeHtmlEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (fullMatch, entity: string) => {
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const codePoint = Number.parseInt(entity.slice(2), 16);
        return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : fullMatch;
      }
      if (entity.startsWith("#")) {
        const codePoint = Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : fullMatch;
      }
      return NAMED_HTML_ENTITIES[entity] ?? NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? fullMatch;
    }
  );
}

function stripHtmlToPlainText(raw: string): string {
  const withoutTags = raw
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, " ")
    .replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/gi, " ");

  return decodeHtmlEntities(withoutTags).replace(/\s+/g, " ").trim();
}

function extractTextBlocks(value: unknown): string[] {
  if (typeof value === "string") {
    const cleaned = stripHtmlToPlainText(value);
    return cleaned ? [cleaned] : [];
  }
  if (Array.isArray(value)) {
    const blocks: string[] = [];
    for (const entry of value) {
      blocks.push(...extractTextBlocks(entry));
    }
    return blocks;
  }
  const rec = asRecord(value);
  if (rec) {
    const directText =
      readString(rec.conteudo) ||
      readString(rec.texto) ||
      readString(rec.content) ||
      readString(rec.text) ||
      readString(rec.html) ||
      readString(rec.descricao);
    if (directText) {
      const cleaned = stripHtmlToPlainText(directText);
      return cleaned ? [cleaned] : [];
    }
  }
  return [];
}

function buildIngredientDedupeKey(name: string): string {
  const parts = name
    .split(/\s*(?:\+|\/|,|;|\|)\s*/)
    .map((part) => foldDiacritics(part).toLowerCase().replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return Array.from(new Set(parts)).sort().join(" + ");
}

function formatActiveIngredientCombination(parts: string[]): string {
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const part of parts) {
    const normalized = normalizeDrugName(part);
    if (!normalized || normalized.length < 2) continue;
    const key = foldDiacritics(normalized).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(normalized);
  }

  return cleaned.join(" + ");
}

const PT_MATCH_STOPWORDS = new Set([
  "de",
  "da",
  "do",
  "dos",
  "das",
  "e",
  "and",
  "com",
  "cloridrato",
  "oxalato",
  "maleato",
  "sulfato",
  "bissulfato",
  "hidrogenossulfato",
  "mesilato",
  "besilato",
  "tartarato",
  "hemitartarato",
  "succinato",
  "fosfato",
  "acetato",
  "fumarato",
  "hemifumarato",
  "bromidrato",
  "citrato",
  "nitrato",
  "gluconato",
  "lactato",
  "carbonato",
  "dicloridrato",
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
  "diidratada",
  "diidratado",
  "triidratada",
  "triidratado",
  "anidra",
  "anidro",
  "dissodica",
  "dissodico",
  "hemidratada",
  "hemidratado",
  "meglumina",
  "trometamol",
]);

function stripPortugueseSaltForMatch(value: string): string {
  const parts = value
    .split(/\s*(?:\+|\/|,|;|\|)\s*/)
    .map((part) => stripPortugueseSalt(part))
    .filter(Boolean);

  return parts.join(" + ");
}

function tokenizeForPrescriMatch(value: string): string[] {
  const stripped = stripPortugueseSaltForMatch(value);
  const tokens = stripped
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !PT_MATCH_STOPWORDS.has(token));
  if (tokens.length > 0) return tokens;

  return foldDiacritics(value)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !PT_MATCH_STOPWORDS.has(token));
}

function pickMatchingPrescriCandidate(
  drug: SelectedDrug,
  candidates: DrugSuggestion[]
): DrugSuggestion | null {
  if (candidates.length === 0) return null;

  const targetRaw = drug.name || drug.normalizedName;
  const targetSlug = drug.slug?.trim().toLowerCase() || "";
  const targetFolded = foldDiacritics(targetRaw).toLowerCase().trim();
  const targetNormFolded = foldDiacritics(drug.normalizedName || targetRaw)
    .toLowerCase()
    .trim();
  const targetStripped = stripPortugueseSaltForMatch(targetRaw);
  const targetKey = buildIngredientDedupeKey(targetRaw);
  const targetIsMulti = targetKey.includes(" + ");
  const targetTokens = tokenizeForPrescriMatch(targetRaw);

  // 1. Exact slug, ingredient-set dedupeKey, normalized/salt-stripped name, or commercial subtitle match
  const exact = candidates.find((candidate) => {
    const candSlug = candidate.slug?.trim().toLowerCase() || "";
    if (targetSlug && candSlug && candSlug === targetSlug) return true;
    const candKey = buildIngredientDedupeKey(candidate.normalizedName);
    if (targetKey && candKey === targetKey) return true;
    const candFolded = foldDiacritics(candidate.normalizedName).toLowerCase().trim();
    if (candFolded === targetFolded || candFolded === targetNormFolded) return true;
    if (candKey.includes(" + ") === targetIsMulti && targetStripped.length >= 3) {
      const candStripped = stripPortugueseSaltForMatch(candidate.normalizedName);
      if (candStripped === targetStripped) return true;
    }
    if (candidate.subtitle) {
      const subFolded = foldDiacritics(candidate.subtitle).toLowerCase().trim();
      if (subFolded === targetFolded || subFolded === targetNormFolded) return true;
    }
    return false;
  });
  if (exact) return exact;

  // 2. Prefix match preserving single- vs multi-ingredient cardinality
  const prefix = candidates.find((candidate) => {
    const candKey = buildIngredientDedupeKey(candidate.normalizedName);
    if (candKey.includes(" + ") !== targetIsMulti) return false;
    const candFolded = foldDiacritics(candidate.normalizedName).toLowerCase().trim();
    const candStripped = stripPortugueseSaltForMatch(candidate.normalizedName);
    return (
      (targetFolded.length >= 4 && candFolded.startsWith(targetFolded)) ||
      (candFolded.length >= 4 && targetFolded.startsWith(candFolded)) ||
      (targetStripped.length >= 4 && candStripped.startsWith(targetStripped)) ||
      (candStripped.length >= 4 && targetStripped.startsWith(candStripped))
    );
  });
  if (prefix) return prefix;

  // 3. Meaningful token overlap check (reject unrelated fallback candidates)
  if (targetTokens.length === 0) return null;

  let bestCandidate: DrugSuggestion | null = null;
  let bestScore = -1;

  for (const candidate of candidates) {
    const candKey = buildIngredientDedupeKey(candidate.normalizedName);
    if (candKey.includes(" + ") !== targetIsMulti) continue;

    const candTokenSet = new Set([
      ...tokenizeForPrescriMatch(candidate.normalizedName),
      ...tokenizeForPrescriMatch(candidate.subtitle ?? ""),
    ]);
    if (candTokenSet.size === 0) continue;

    const overlapCount = targetTokens.filter((token) =>
      candTokenSet.has(token)
    ).length;
    if (overlapCount === 0) continue;

    const ratio = overlapCount / targetTokens.length;
    if (targetTokens.length === 1) {
      if (overlapCount !== 1) continue;
    } else if (overlapCount < 2 || ratio < 0.5) {
      continue;
    }

    const score = ratio * 100 + overlapCount * 10 - (candTokenSet.size - overlapCount);
    if (score > bestScore) {
      bestScore = score;
      bestCandidate = candidate;
    }
  }

  return bestCandidate;
}

function extractSearchCandidateItems(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.map(asRecord).filter((r): r is Record<string, unknown> => r !== null);
  }

  const root = asRecord(payload);
  if (!root) return [];

  const containers: unknown[] = [
    root.resultados,
    root.medicamentos,
    root.bulas,
    root.principios_ativos,
    root.principiosAtivos,
    root.items,
    root.results,
    root.data,
  ];

  const dataObj = asRecord(root.data);
  if (dataObj) {
    containers.push(
      dataObj.resultados,
      dataObj.medicamentos,
      dataObj.bulas,
      dataObj.principios_ativos,
      dataObj.principiosAtivos,
      dataObj.items,
      dataObj.results
    );
  }

  const collected: Record<string, unknown>[] = [];
  for (const container of containers) {
    if (Array.isArray(container)) {
      for (const item of container) {
        const rec = asRecord(item);
        if (rec) collected.push(rec);
      }
    }
  }

  return collected;
}

class UncacheablePrescriSearchResult extends Error {
  readonly suggestions: DrugSuggestion[];

  constructor(suggestions: DrugSuggestion[]) {
    super("UNCACHEABLE_PRESCRI_SEARCH_RESULT");
    this.name = "UncacheablePrescriSearchResult";
    this.suggestions = suggestions;
  }
}

class UpstreamPrescriSearchError extends Error {
  readonly upstreamError: unknown;

  constructor(upstreamError: unknown) {
    super("UPSTREAM_PRESCRI_SEARCH_ERROR");
    this.name = "UpstreamPrescriSearchError";
    this.upstreamError = upstreamError;
  }
}

async function searchPrescriDrugsUncached(
  normalizedQuery: string,
  apiKey: string,
  timeoutMs: number
): Promise<DrugSuggestion[]> {
  const url = `${PRESCRI_BASE_URL}/busca?q=${encodeURIComponent(normalizedQuery)}&limite=10`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "x-api-key": apiKey,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (response.status === 429) {
    throw new PrescriApiError(
      "Prescri ANVISA API rate limit reached. Please wait a moment and try again.",
      429,
      "RATE_LIMITED"
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new PrescriApiError(
      "Prescri API key was rejected. Check your PRESCRI_API_KEY configuration.",
      502,
      "UPSTREAM_ERROR"
    );
  }

  if (!response.ok) {
    throw new PrescriApiError(
      `Prescri API returned status ${response.status}.`,
      502,
      "UPSTREAM_ERROR"
    );
  }

  const payload = (await response.json()) as unknown;
  const items = extractSearchCandidateItems(payload);

  const seenKeys = new Set<string>();
  const suggestions: DrugSuggestion[] = [];

  for (const item of items) {
    const itemType = readString(item.tipo).toLowerCase();
    const activeIngredients = readStringArray(
      item.principio_ativo ??
        item.principioAtivo ??
        item.substancia ??
        item.substancias ??
        item.ativo
    );
    const rawTitle =
      readString(item.titulo) ||
      readString(item.nome) ||
      readString(item.name) ||
      readString(item.produto) ||
      readString(item.medicamento);
    const rawCommercial =
      readString(item.nome_comercial) ||
      readString(item.nomeComercial) ||
      (itemType !== "principio_ativo" ? rawTitle : "");

    const primaryParts =
      itemType === "principio_ativo"
        ? rawTitle
          ? readStringArray(rawTitle)
          : activeIngredients
        : activeIngredients.length > 0
          ? activeIngredients
          : readStringArray(rawTitle);
    const cleanName = formatActiveIngredientCombination(primaryParts);
    if (!cleanName || cleanName.length < 2) continue;

    const normalizedName = cleanName.toLowerCase();
    const dedupeKey = buildIngredientDedupeKey(cleanName);

    const bulaObj = asRecord(item.bula);
    const slug =
      readString(item.slug) ||
      readString(item.bula_slug) ||
      readString(item.bulaSlug) ||
      readString(bulaObj?.slug) ||
      readString(item.url_slug) ||
      readString(item.id) ||
      slugifyPortuguese(cleanName);

    if (!slug || seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const displayName = toTitleCase(cleanName);
    const normalizedCommercial = rawCommercial
      ? normalizeDrugName(rawCommercial)
      : "";
    const commercialKey = normalizedCommercial
      ? buildIngredientDedupeKey(normalizedCommercial)
      : "";
    const brandHint =
      normalizedCommercial &&
      commercialKey !== dedupeKey &&
      foldDiacritics(normalizedCommercial).toLowerCase() !==
        foldDiacritics(normalizedName)
        ? toTitleCase(normalizedCommercial)
        : undefined;

    suggestions.push({
      rxcui: "",
      slug,
      name: displayName,
      normalizedName,
      displayLabel: displayName,
      termType: itemType === "principio_ativo" ? "IN" : "ANVISA",
      subtitle: brandHint,
    });
  }

  const foldedQuery = foldDiacritics(normalizedQuery);
  suggestions.sort((a, b) => {
    const aKey = foldDiacritics(a.normalizedName);
    const bKey = foldDiacritics(b.normalizedName);
    const aExact = aKey === foldedQuery ? 0 : 1;
    const bExact = bKey === foldedQuery ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;

    const aStarts = aKey.startsWith(foldedQuery) ? 0 : 1;
    const bStarts = bKey.startsWith(foldedQuery) ? 0 : 1;
    if (aStarts !== bStarts) return aStarts - bStarts;

    const aTypeRank = a.termType === "IN" ? 0 : 1;
    const bTypeRank = b.termType === "IN" ? 0 : 1;
    if (aTypeRank !== bTypeRank) return aTypeRank - bTypeRank;

    if (aKey.length !== bKey.length) return aKey.length - bKey.length;
    return aKey.localeCompare(bKey);
  });

  return suggestions.slice(0, 8);
}

const getCachedPrescriSearch = unstable_cache(
  async (normalizedQuery: string): Promise<DrugSuggestion[]> => {
    const apiKey = getPrescriApiKey();
    if (!apiKey) {
      throw new UpstreamPrescriSearchError(
        new PrescriApiError(
          "ANVISA (BR) search requires PRESCRI_API_KEY to be configured on the server.",
          503,
          "MISSING_API_KEY"
        )
      );
    }

    let suggestions: DrugSuggestion[];
    try {
      suggestions = await searchPrescriDrugsUncached(
        normalizedQuery,
        apiKey,
        FETCH_TIMEOUT_MS
      );
    } catch (error) {
      throw new UpstreamPrescriSearchError(error);
    }

    if (suggestions.length === 0) {
      throw new UncacheablePrescriSearchResult(suggestions);
    }
    return suggestions;
  },
  ["prescri-drugs-v1"],
  { revalidate: CACHE_TTL_SECONDS }
);

/**
 * Searches Brazilian ANVISA medications/active ingredients via Prescri Public API.
 * Rate-limit friendly: requires >= 3 characters and caches non-empty suggestion lists
 * for 7 days via `unstable_cache`, keeping empty responses uncached so `/api/drugs`'s
 * 60-second empty-result cache policy takes effect.
 */
export async function searchPrescriDrugs(
  query: string,
  timeoutMs: number = FETCH_TIMEOUT_MS
): Promise<DrugSuggestion[]> {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length < 3) {
    return [];
  }

  const apiKey = getPrescriApiKey();
  if (!apiKey) {
    throw new PrescriApiError(
      "ANVISA (BR) search requires PRESCRI_API_KEY to be configured on the server.",
      503,
      "MISSING_API_KEY"
    );
  }

  if (timeoutMs !== FETCH_TIMEOUT_MS) {
    return searchPrescriDrugsUncached(normalizedQuery, apiKey, timeoutMs);
  }

  try {
    return await getCachedPrescriSearch(normalizedQuery);
  } catch (error) {
    if (error instanceof UncacheablePrescriSearchResult) {
      return error.suggestions;
    }
    if (error instanceof UpstreamPrescriSearchError) {
      throw error.upstreamError;
    }
    return searchPrescriDrugsUncached(normalizedQuery, apiKey, timeoutMs);
  }
}

function classifyPortugueseSectionKey(rawKey: string): LabelSectionKey | null {
  const folded = foldDiacritics(rawKey).toLowerCase();

  if (
    folded.includes("armazenamento") ||
    folded.includes("conservac") ||
    folded.includes("estocagem")
  ) {
    return null;
  }

  if (
    folded.includes("interac") ||
    folded.includes("medicamentosas")
  ) {
    return "drug_interactions";
  }

  if (
    folded.includes("contraindic") ||
    folded.includes("contra-indic") ||
    folded.includes("contra indic") ||
    folded.includes("quando_nao_usar") ||
    folded.includes("quando nao devo usar")
  ) {
    return "contraindications";
  }

  if (
    folded.includes("tarja_preta") ||
    folded.includes("tarja preta") ||
    folded.includes("tarja-preta") ||
    folded.includes("boxed_warning") ||
    folded.includes("aviso_importante") ||
    folded.includes("alerta_maximo")
  ) {
    return "boxed_warning";
  }

  if (
    folded.includes("advertenc") ||
    folded.includes("precauc") ||
    folded.includes("cuidados") ||
    folded.includes("o que devo saber") ||
    folded.includes("restric")
  ) {
    return "warnings";
  }

  return null;
}

function emptyLabelRecord(
  drug: SelectedDrug,
  errorCode: DrugLabelRecord["errorCode"],
  errorMessage: string
): DrugLabelRecord {
  return {
    queryName: drug.name,
    rxcui: drug.rxcui,
    slug: drug.slug,
    found: false,
    errorCode,
    errorMessage,
    genericNames: [],
    brandNames: [],
    pharmClasses: [],
    setId: null,
    dailyMedUrl: null,
    hasBoxedWarning: false,
    boxedWarningText: null,
    sections: {
      drug_interactions: [],
      warnings: [],
      contraindications: [],
      boxed_warning: [],
    },
  };
}

async function requestBulaBySlug(
  slug: string,
  apiKey: string,
  timeoutMs: number = FETCH_TIMEOUT_MS
): Promise<{ status: number; data: unknown | null }> {
  const normalizedSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(normalizedSlug)) {
    return { status: 404, data: null };
  }
  const url = `${PRESCRI_BASE_URL}/bulas/${encodeURIComponent(normalizedSlug)}`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "x-api-key": apiKey,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (response.status === 404) {
    return { status: 404, data: null };
  }
  if (response.status === 429) {
    return { status: 429, data: null };
  }
  if (!response.ok) {
    return { status: response.status, data: null };
  }

  return { status: 200, data: (await response.json()) as unknown };
}

function parseBulaSections(bula: Record<string, unknown>): DrugLabelRecord["sections"] {
  const sections: DrugLabelRecord["sections"] = {
    drug_interactions: [],
    warnings: [],
    contraindications: [],
    boxed_warning: [],
  };

  const addToBucket = (bucket: LabelSectionKey | null, value: unknown) => {
    if (!bucket) return;
    const target = sections[bucket];
    if (!target) return;
    const blocks = extractTextBlocks(value);
    for (const block of blocks) {
      if (block && !target.includes(block)) {
        target.push(block);
      }
    }
  };

  const rawSecoes = bula.secoes ?? bula.sections ?? bula.conteudo;

  // Case 1: sections returned as an array of objects
  if (Array.isArray(rawSecoes)) {
    for (const entry of rawSecoes) {
      const rec = asRecord(entry);
      if (!rec) continue;
      const candidateKeys = [
        readString(rec.codigo),
        readString(rec.chave),
        readString(rec.key),
        readString(rec.tipo),
        readString(rec.secao),
        readString(rec.titulo),
        readString(rec.title),
        readString(rec.nome),
      ].filter(Boolean);
      let bucket: LabelSectionKey | null = null;
      for (const candidate of candidateKeys) {
        bucket = classifyPortugueseSectionKey(candidate);
        if (bucket) break;
      }
      addToBucket(bucket, rec);
    }
  } else {
    // Case 2: sections returned as an object map
    const secoesObj = asRecord(rawSecoes);
    if (secoesObj) {
      for (const [key, value] of Object.entries(secoesObj)) {
        const bucket = classifyPortugueseSectionKey(key);
        addToBucket(bucket, value);
      }
    }
  }

  // Case 3: top-level section keys directly on the bula object
  for (const [key, value] of Object.entries(bula)) {
    if (key === "secoes" || key === "sections" || key === "conteudo") continue;
    const bucket = classifyPortugueseSectionKey(key);
    addToBucket(bucket, value);
  }

  return sections;
}

function extractClinicalBula(payload: unknown): {
  root: Record<string, unknown>;
  bula: Record<string, unknown>;
  sections: DrugLabelRecord["sections"];
} | null {
  const root = asRecord(payload);
  const bula =
    asRecord(root?.dados) ??
    asRecord(root?.bula) ??
    asRecord(root?.data) ??
    root;
  if (!root || !bula) return null;

  const sections = parseBulaSections(bula);
  const hasAnyClinicalSection =
    sections.drug_interactions.length > 0 ||
    sections.warnings.length > 0 ||
    sections.contraindications.length > 0 ||
    sections.boxed_warning.length > 0;

  if (!hasAnyClinicalSection) return null;
  return { root, bula, sections };
}

class UncacheablePrescriBulaResult extends Error {
  readonly record: DrugLabelRecord;

  constructor(record: DrugLabelRecord) {
    super("UNCACHEABLE_PRESCRI_BULA_RESULT");
    this.name = "UncacheablePrescriBulaResult";
    this.record = record;
  }
}

async function fetchPrescriBulaUncached(
  drug: SelectedDrug,
  apiKey: string
): Promise<DrugLabelRecord> {
  const deadline = Date.now() + TOTAL_FETCH_BUDGET_MS;
  let resolvedSlug = (
    drug.slug?.trim() || slugifyPortuguese(drug.normalizedName || drug.name)
  ).toLowerCase();
  let parsedBula: {
    root: Record<string, unknown>;
    bula: Record<string, unknown>;
    sections: DrugLabelRecord["sections"];
  } | null = null;
  let lastStatus = 404;
  const triedSlugs = new Set<string>();

  const getRemainingTimeoutMs = (): number | null => {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) return null;
    return Math.min(FETCH_TIMEOUT_MS, remainingMs);
  };

  const tryFetchBula = async (
    slug: string
  ): Promise<
    | {
        ok: true;
        slug: string;
        parsed: NonNullable<typeof parsedBula>;
      }
    | { ok: false; earlyReturn?: DrugLabelRecord }
  > => {
    const candidates = [slug];
    const strippedSlug = stripPrescriPresentationSuffix(slug);
    if (strippedSlug) candidates.push(strippedSlug);

    for (const candidateSlug of candidates) {
      if (triedSlugs.has(candidateSlug)) continue;
      const timeoutMs = getRemainingTimeoutMs();
      if (timeoutMs === null) {
        return {
          ok: false,
          earlyReturn: emptyLabelRecord(
            drug,
            "UPSTREAM_ERROR",
            `Tempo esgotado ao consultar a API ANVISA (Prescri) para ${drug.name}.`
          ),
        };
      }

      triedSlugs.add(candidateSlug);
      const result = await requestBulaBySlug(candidateSlug, apiKey, timeoutMs);
      lastStatus = result.status;

      if (result.status === 429) {
        return {
          ok: false,
          earlyReturn: emptyLabelRecord(
            drug,
            "RATE_LIMITED",
            "Limite temporário de requisições da API ANVISA (Prescri) atingido. Tente novamente em instantes."
          ),
        };
      }

      if (result.data) {
        const parsed = extractClinicalBula(result.data);
        if (parsed) {
          return { ok: true, slug: candidateSlug, parsed };
        }
      }

      if (result.status !== 404) {
        break;
      }
    }

    return { ok: false };
  };

  try {
    if (resolvedSlug) {
      const initial = await tryFetchBula(resolvedSlug);
      if (initial.ok) {
        resolvedSlug = initial.slug;
        parsedBula = initial.parsed;
      } else if (initial.earlyReturn) {
        return initial.earlyReturn;
      }
    }

    // Fallback: resolve canonical slug via /busca if direct slug lookup returned 404
    // or returned HTTP 200 without structured clinical sections
    if (!parsedBula && (lastStatus === 404 || lastStatus === 200)) {
      const primaryQuery = (drug.name || drug.normalizedName).trim();
      const strippedQuery = stripPortugueseSaltForMatch(primaryQuery);
      const fallbackQueries: string[] = [];
      const seenQueries = new Set<string>();

      for (const q of [primaryQuery, strippedQuery]) {
        const folded = foldDiacritics(q).toLowerCase().trim();
        if (folded.length >= 3 && !seenQueries.has(folded)) {
          seenQueries.add(folded);
          fallbackQueries.push(q);
        }
      }

      let fallbackAttempts = 0;

      for (const query of fallbackQueries) {
        if (parsedBula || fallbackAttempts >= MAX_FALLBACK_BULA_ATTEMPTS) {
          break;
        }
        const searchTimeoutMs = getRemainingTimeoutMs();
        if (searchTimeoutMs === null) {
          return emptyLabelRecord(
            drug,
            "UPSTREAM_ERROR",
            `Tempo esgotado ao consultar a API ANVISA (Prescri) para ${drug.name}.`
          );
        }

        const candidates = await searchPrescriDrugs(query, searchTimeoutMs);

        while (fallbackAttempts < MAX_FALLBACK_BULA_ATTEMPTS) {
          const untriedCandidates = candidates.filter((candidate) => {
            const slug = candidate.slug?.trim().toLowerCase();
            return Boolean(slug) && !triedSlugs.has(slug!);
          });
          const matchedCandidate = pickMatchingPrescriCandidate(
            drug,
            untriedCandidates
          );
          const fallbackSlug = matchedCandidate?.slug?.trim().toLowerCase();
          if (!fallbackSlug) break;

          fallbackAttempts += 1;
          const retry = await tryFetchBula(fallbackSlug);
          if (retry.ok) {
            resolvedSlug = retry.slug;
            parsedBula = retry.parsed;
            break;
          }
          if (retry.earlyReturn) {
            return retry.earlyReturn;
          }
          if (lastStatus !== 404 && lastStatus !== 200) {
            break;
          }
        }

        if (parsedBula || (lastStatus !== 404 && lastStatus !== 200)) {
          break;
        }
      }
    }
  } catch (error) {
    if (error instanceof PrescriApiError) {
      return emptyLabelRecord(drug, error.code, error.message);
    }
    return emptyLabelRecord(
      drug,
      "UPSTREAM_ERROR",
      `Não foi possível obter a bula da ANVISA para ${drug.name} na Prescri API no momento.`
    );
  }

  if (!parsedBula) {
    const isUpstream = lastStatus >= 500 || lastStatus === 401 || lastStatus === 403;
    return emptyLabelRecord(
      drug,
      isUpstream ? "UPSTREAM_ERROR" : "NOT_FOUND",
      isUpstream
        ? `Erro na API ANVISA (Prescri, HTTP ${lastStatus}) ao consultar ${drug.name}.`
        : `Nenhuma bula estruturada da ANVISA foi encontrada para "${drug.name}".`
    );
  }

  const { root, bula, sections } = parsedBula;

  const principioObj = asRecord(bula.principio);
  const bulaFonteObj = asRecord(bula.bula_fonte);

  const genericNames = readStringArray(
    principioObj?.nome ??
      bula.principio_ativo ??
      bula.principioAtivo ??
      bula.substancia ??
      bula.substancias ??
      bula.ativo
  );
  if (genericNames.length === 0) {
    genericNames.push(drug.name);
  }

  const brandNames = readStringArray(
    bulaFonteObj?.medicamento_nome ??
      bula.nome ??
      bula.nome_comercial ??
      bula.nomeComercial ??
      bula.produto ??
      bula.medicamento
  );

  const rawClasses = readStringArray(
    bula.classe_terapeutica ??
      bula.classeTerapeutica ??
      bula.grupo_farmacologico ??
      bula.grupoFarmacologico ??
      bula.classes ??
      bula.categoria
  );

  const inferredClasses = inferPortuguesePharmClasses([
    drug.name,
    drug.normalizedName,
    ...genericNames,
  ]);

  const pharmClasses = extractPharmClasses([...rawClasses, ...inferredClasses]);

  const manufacturer =
    readString(bula.laboratorio) ||
    readString(bula.empresa) ||
    readString(bula.fabricante) ||
    undefined;

  const effectiveTime =
    readString(bulaFonteObj?.data_publicacao) ||
    readString(bula.data_atualizacao) ||
    readString(bula.dataAtualizacao) ||
    readString(bula.data_publicacao) ||
    readString(bula.atualizado_em) ||
    readString(bula.updated_at) ||
    undefined;

  const bulaUrl = sanitizeExternalUrl(
    readString(root?.url) ||
      readString(bula.url) ||
      readString(bula.bula_url) ||
      readString(bula.bulaUrl) ||
      readString(bula.link) ||
      (resolvedSlug ? `https://remedios.prescri.com.br/bula/${encodeURIComponent(resolvedSlug)}` : null)
  );

  return {
    queryName: drug.name,
    rxcui: drug.rxcui,
    slug: resolvedSlug,
    found: true,
    genericNames,
    brandNames,
    pharmClasses,
    setId: resolvedSlug || null,
    dailyMedUrl: bulaUrl,
    manufacturer,
    effectiveTime,
    hasBoxedWarning: sections.boxed_warning.length > 0,
    boxedWarningText:
      sections.boxed_warning.length > 0 ? sections.boxed_warning.join(" ") : null,
    sections,
  };
}

const getCachedPrescriBula = unstable_cache(
  async (
    normalizedName: string,
    slug: string,
    rxcui: string
  ): Promise<DrugLabelRecord> => {
    const apiKey = getPrescriApiKey();
    if (!apiKey) {
      throw new UncacheablePrescriBulaResult(
        emptyLabelRecord(
          {
            rxcui,
            slug: slug || undefined,
            name: normalizedName,
            normalizedName,
          },
          "MISSING_API_KEY",
          "A consulta às bulas da ANVISA requer PRESCRI_API_KEY configurada no servidor."
        )
      );
    }

    const record = await fetchPrescriBulaUncached(
      {
        rxcui,
        slug: slug || undefined,
        name: normalizedName,
        normalizedName,
      },
      apiKey
    );

    if (!record.found) {
      throw new UncacheablePrescriBulaResult(record);
    }

    return record;
  },
  ["prescri-bula-v1"],
  { revalidate: CACHE_TTL_SECONDS }
);

/**
 * Fetches a structured ANVISA bula from Prescri API for a selected Brazilian medication.
 * Falls back to `/busca` slug resolution if the provided slug is missing, returns 404,
 * or returns HTTP 200 without structured clinical sections.
 * Only populated clinical bulas (`found: true`) are cached for 7 days via `unstable_cache`,
 * so empty 200 shells and transient upstream errors are never pinned in cache.
 */
export async function fetchPrescriBula(drug: SelectedDrug): Promise<DrugLabelRecord> {
  const apiKey = getPrescriApiKey();
  if (!apiKey) {
    return emptyLabelRecord(
      drug,
      "MISSING_API_KEY",
      "A consulta às bulas da ANVISA requer PRESCRI_API_KEY configurada no servidor."
    );
  }

  const normalizedName = (drug.normalizedName || drug.name).trim().toLowerCase();
  const normalizedSlug = (drug.slug ?? "").trim().toLowerCase();
  const normalizedRxcui = (drug.rxcui ?? "").trim();

  try {
    const cached = await getCachedPrescriBula(
      normalizedName,
      normalizedSlug,
      normalizedRxcui
    );
    return {
      ...cached,
      queryName: drug.name,
    };
  } catch (error) {
    if (error instanceof UncacheablePrescriBulaResult) {
      return {
        ...error.record,
        queryName: drug.name,
      };
    }
    return fetchPrescriBulaUncached(drug, apiKey);
  }
}
