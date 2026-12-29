#!/usr/bin/env node

const BASE_URL = (process.env.RXCROSS_BASE_URL || "https://rxcross.ptgz.dev")
  .trim()
  .replace(/\/+$/, "");

const REQUEST_TIMEOUT_MS = 20_000;
const REQUIRE_PRESCRI =
  process.argv.includes("--require-prescri") ||
  process.env.REQUIRE_PRESCRI?.trim().toLowerCase() === "true";

const VALID_ERROR_CODES = new Set([
  "NOT_FOUND",
  "RATE_LIMITED",
  "UPSTREAM_ERROR",
  "MISSING_API_KEY",
]);

const VALID_PAIR_STATUSES = new Set([
  "mention_found",
  "no_mention_found",
  "incomplete_data",
]);

const VALID_PAIR_MATCH_TYPES = new Set([
  "direct",
  "class",
  "both",
  "shared_risk",
  "cross_sensitivity",
  "none",
]);

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function redactUrlSecrets(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.searchParams.has("api_key")) {
      parsed.searchParams.set("api_key", "[REDACTED]");
    }
    return parsed.toString();
  } catch {
    return String(rawUrl).replace(/([?&]api_key=)[^&]+/gi, "$1[REDACTED]");
  }
}

async function fetchJson(path, options = {}) {
  const url = path.startsWith("http") ? path : `${BASE_URL}${path}`;
  const safeUrl = redactUrlSecrets(url);
  const response = await fetch(url, {
    cache: "no-store",
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  let data = null;
  const text = await response.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(
      `Expected JSON from ${safeUrl} (HTTP ${response.status}), got: ${text.slice(0, 200)}`
    );
  }

  return { status: response.status, ok: response.ok, data, url: safeUrl };
}

function assertSuggestionShape(suggestion, context) {
  assert(
    suggestion && typeof suggestion === "object" && !Array.isArray(suggestion),
    `${context}: suggestion must be an object`
  );
  assert(
    typeof suggestion.rxcui === "string",
    `${context}: suggestion.rxcui must be a string`
  );
  assert(
    typeof suggestion.name === "string" && suggestion.name.trim().length > 0,
    `${context}: suggestion.name must be a non-empty string`
  );
  assert(
    typeof suggestion.normalizedName === "string" &&
      suggestion.normalizedName.trim().length > 0,
    `${context}: suggestion.normalizedName must be a non-empty string`
  );
  assert(
    typeof suggestion.displayLabel === "string" &&
      suggestion.displayLabel.trim().length > 0,
    `${context}: suggestion.displayLabel must be a non-empty string`
  );
}

function assertCheckResponseShape(data, expectedRegion, expectedDrugCount, context) {
  assert(
    data && typeof data === "object" && !Array.isArray(data),
    `${context}: response must be an object`
  );
  assert(
    data.region === expectedRegion,
    `${context}: expected region="${expectedRegion}", got ${JSON.stringify(data.region)}`
  );
  assert(
    typeof data.checkedAt === "string" && !Number.isNaN(Date.parse(data.checkedAt)),
    `${context}: checkedAt must be a valid ISO date string`
  );

  assert(
    Array.isArray(data.drugs) && data.drugs.length === expectedDrugCount,
    `${context}: expected ${expectedDrugCount} drugs, got ${Array.isArray(data.drugs) ? data.drugs.length : typeof data.drugs}`
  );

  for (const [index, drug] of data.drugs.entries()) {
    assert(
      typeof drug.rxcui === "string",
      `${context}: drugs[${index}].rxcui must be a string`
    );
    assert(
      typeof drug.name === "string" && drug.name.length > 0,
      `${context}: drugs[${index}].name must be a non-empty string`
    );
    assert(
      typeof drug.normalizedName === "string" && drug.normalizedName.length > 0,
      `${context}: drugs[${index}].normalizedName must be a non-empty string`
    );
    assert(
      typeof drug.foundInOpenFda === "boolean",
      `${context}: drugs[${index}].foundInOpenFda must be a boolean`
    );
    assert(
      Array.isArray(drug.genericNames),
      `${context}: drugs[${index}].genericNames must be an array`
    );
    assert(
      Array.isArray(drug.brandNames),
      `${context}: drugs[${index}].brandNames must be an array`
    );
    assert(
      Array.isArray(drug.pharmClasses),
      `${context}: drugs[${index}].pharmClasses must be an array`
    );
    assert(
      typeof drug.hasBoxedWarning === "boolean",
      `${context}: drugs[${index}].hasBoxedWarning must be a boolean`
    );
    if (drug.errorCode !== undefined) {
      assert(
        VALID_ERROR_CODES.has(drug.errorCode),
        `${context}: drugs[${index}].errorCode "${drug.errorCode}" is invalid`
      );
    }
  }

  const expectedPairs = (expectedDrugCount * (expectedDrugCount - 1)) / 2;
  assert(
    Array.isArray(data.pairs) && data.pairs.length === expectedPairs,
    `${context}: expected ${expectedPairs} pairs, got ${Array.isArray(data.pairs) ? data.pairs.length : typeof data.pairs}`
  );

  for (const [index, pair] of data.pairs.entries()) {
    assert(
      typeof pair.pairId === "string" && pair.pairId.length > 0,
      `${context}: pairs[${index}].pairId must be a non-empty string`
    );
    assert(
      VALID_PAIR_STATUSES.has(pair.status),
      `${context}: pairs[${index}].status "${pair.status}" is invalid`
    );
    assert(
      VALID_PAIR_MATCH_TYPES.has(pair.matchType),
      `${context}: pairs[${index}].matchType "${pair.matchType}" is invalid`
    );
    assert(
      Array.isArray(pair.matches),
      `${context}: pairs[${index}].matches must be an array`
    );
    assert(
      Array.isArray(pair.missingLabels),
      `${context}: pairs[${index}].missingLabels must be an array`
    );
  }

  assert(
    data.summary && typeof data.summary === "object",
    `${context}: summary must be an object`
  );
  assert(
    data.summary.totalDrugs === expectedDrugCount,
    `${context}: summary.totalDrugs expected ${expectedDrugCount}, got ${data.summary.totalDrugs}`
  );
  assert(
    data.summary.totalPairs === expectedPairs,
    `${context}: summary.totalPairs expected ${expectedPairs}, got ${data.summary.totalPairs}`
  );
  assert(
    typeof data.summary.pairsWithMentions === "number",
    `${context}: summary.pairsWithMentions must be a number`
  );
  assert(
    typeof data.summary.drugsNotFound === "number",
    `${context}: summary.drugsNotFound must be a number`
  );
  assert(
    typeof data.summary.rateLimited === "boolean",
    `${context}: summary.rateLimited must be a boolean`
  );
}

async function checkDrugsEndpoint(query, region) {
  const context = `GET /api/drugs (${region.toUpperCase()}, q=${query})`;
  const { status, ok, data, url } = await fetchJson(
    `/api/drugs?q=${encodeURIComponent(query)}&region=${encodeURIComponent(region)}`
  );

  assert(
    ok && status === 200,
    `${context}: expected HTTP 200 from ${url}, got ${status} (${JSON.stringify(data)})`
  );
  assert(
    data && typeof data === "object",
    `${context}: response must be an object`
  );
  assert(
    data.region === region,
    `${context}: expected region="${region}", got ${JSON.stringify(data.region)}`
  );
  assert(
    data.query === query.toLowerCase(),
    `${context}: expected query="${query.toLowerCase()}", got ${JSON.stringify(data.query)}`
  );
  assert(
    Array.isArray(data.suggestions) && data.suggestions.length > 0,
    `${context}: expected non-empty suggestions array`
  );

  assertSuggestionShape(data.suggestions[0], context);
  return data.suggestions;
}

function foldAscii(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isClinicalPrescriSectionKey(rawKey) {
  const folded = foldAscii(rawKey);
  if (!folded) return false;
  if (/armazenamento|conservac|estocagem/.test(folded)) return false;
  return /interac|medicamentosas|contraindic|contra-indic|contra indic|quando_nao_usar|quando nao devo usar|tarja_preta|tarja preta|tarja-preta|boxed_warning|aviso_importante|alerta_maximo|advertenc|precauc|cuidados|o que devo saber|restric/.test(
    folded
  );
}

function hasNonEmptySectionText(value) {
  if (typeof value === "string") {
    return value.replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/gi, " ").trim().length > 0;
  }
  if (Array.isArray(value)) {
    return value.some((entry) => hasNonEmptySectionText(entry));
  }
  if (value && typeof value === "object") {
    return [
      value.conteudo,
      value.texto,
      value.content,
      value.text,
      value.html,
      value.descricao,
    ].some((field) => hasNonEmptySectionText(field));
  }
  return false;
}

function hasNonEmptyClinicalPrescriSection(bula) {
  const rawSecoes = bula.secoes ?? bula.sections ?? bula.conteudo;

  if (Array.isArray(rawSecoes)) {
    for (const entry of rawSecoes) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const keys = [
        entry.codigo,
        entry.chave,
        entry.key,
        entry.tipo,
        entry.secao,
        entry.titulo,
        entry.title,
        entry.nome,
      ].filter((v) => typeof v === "string" && v.trim().length > 0);
      if (
        keys.some((key) => isClinicalPrescriSectionKey(key)) &&
        hasNonEmptySectionText(entry)
      ) {
        return true;
      }
    }
  } else if (rawSecoes && typeof rawSecoes === "object") {
    for (const [key, value] of Object.entries(rawSecoes)) {
      if (isClinicalPrescriSectionKey(key) && hasNonEmptySectionText(value)) {
        return true;
      }
    }
  }

  for (const [key, value] of Object.entries(bula)) {
    if (key === "secoes" || key === "sections" || key === "conteudo") continue;
    if (isClinicalPrescriSectionKey(key) && hasNonEmptySectionText(value)) {
      return true;
    }
  }

  return false;
}

function assertSectionTextsContract(data, pair, context) {
  assert(
    data.sectionTexts &&
      typeof data.sectionTexts === "object" &&
      !Array.isArray(data.sectionTexts) &&
      Object.keys(data.sectionTexts).length > 0,
    `${context}: expected non-empty sectionTexts map`
  );

  const referencedKeys = [];
  for (const match of pair.matches) {
    if (typeof match.sectionTextKey === "string" && match.sectionTextKey) {
      referencedKeys.push(match.sectionTextKey);
    }
    if (
      typeof match.sharedRiskEvidence?.drugA?.sectionTextKey === "string" &&
      match.sharedRiskEvidence.drugA.sectionTextKey
    ) {
      referencedKeys.push(match.sharedRiskEvidence.drugA.sectionTextKey);
    }
    if (
      typeof match.sharedRiskEvidence?.drugB?.sectionTextKey === "string" &&
      match.sharedRiskEvidence.drugB.sectionTextKey
    ) {
      referencedKeys.push(match.sharedRiskEvidence.drugB.sectionTextKey);
    }
  }

  assert(
    referencedKeys.length > 0,
    `${context}: expected at least one match with a sectionTextKey`
  );

  for (const key of referencedKeys) {
    assert(
      typeof data.sectionTexts[key] === "string" &&
        data.sectionTexts[key].trim().length > 0,
      `${context}: sectionTexts["${key}"] must be a non-empty string`
    );
  }
}

function toCheckDrugInput(suggestion, fallbackName) {
  const input = {
    name: suggestion?.name || fallbackName,
    normalizedName: suggestion?.normalizedName || fallbackName.toLowerCase(),
  };
  if (suggestion?.rxcui && /^\d+$/.test(suggestion.rxcui)) {
    input.rxcui = suggestion.rxcui;
  }
  if (suggestion?.slug && /^[a-zA-Z0-9_-]+$/.test(suggestion.slug)) {
    input.slug = suggestion.slug;
  }
  return input;
}

async function run() {
  console.log(`Running RxCross contract checks against ${BASE_URL}`);

  const results = [];

  async function runStep(name, fn) {
    const startedAt = Date.now();
    try {
      const detail = await fn();
      const elapsedMs = Date.now() - startedAt;
      console.log(`PASS  ${name} (${elapsedMs}ms)${detail ? ` - ${detail}` : ""}`);
      results.push({ name, ok: true });
    } catch (error) {
      const elapsedMs = Date.now() - startedAt;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`FAIL  ${name} (${elapsedMs}ms) - ${message}`);
      results.push({ name, ok: false, message });
    }
  }

  let usWarfarin = null;
  let usAspirin = null;
  let brDrugA = null;
  let brDrugB = null;

  await runStep("Upstream NLM Clinical Tables schema (no-store)", async () => {
    const { status, ok, data, url } = await fetchJson(
      "https://clinicaltables.nlm.nih.gov/api/drug_ingredients/v3/search?terms=aceta&df=code,name&maxList=12"
    );
    assert(
      ok && status === 200,
      `Clinical Tables upstream: expected HTTP 200 from ${url}, got ${status}`
    );
    assert(
      Array.isArray(data) && Array.isArray(data[3]) && data[3].length > 0,
      "Clinical Tables upstream: expected tuple response with non-empty [code, name] display rows"
    );
    const hasAcetaminophen = data[3].some(
      (row) =>
        Array.isArray(row) &&
        typeof row[0] === "string" &&
        /^\d+$/.test(row[0]) &&
        typeof row[1] === "string" &&
        /acetaminophen/i.test(row[1])
    );
    assert(
      hasAcetaminophen,
      'Clinical Tables upstream: expected prefix "aceta" to return Acetaminophen with a numeric RxCUI'
    );
    return `rows=${data[3].length}`;
  });

  await runStep("Upstream RxNorm /approximateTerm schema (no-store)", async () => {
    const { status, ok, data, url } = await fetchJson(
      "https://rxnav.nlm.nih.gov/REST/approximateTerm.json?term=warfarin&maxEntries=5"
    );
    assert(
      ok && status === 200,
      `RxNorm /approximateTerm upstream: expected HTTP 200 from ${url}, got ${status}`
    );
    const candidates = data?.approximateGroup?.candidate;
    assert(
      Array.isArray(candidates) &&
        candidates.length > 0 &&
        candidates.some(
          (c) => typeof c?.rxcui === "string" && /^\d+$/.test(c.rxcui)
        ),
      "RxNorm /approximateTerm upstream: missing expected approximateGroup.candidate entries"
    );
    return `candidates=${candidates.length}`;
  });

  await runStep("Upstream RxNorm /rxcui/{id}/properties schema (no-store)", async () => {
    const { status, ok, data, url } = await fetchJson(
      "https://rxnav.nlm.nih.gov/REST/rxcui/11289/properties.json"
    );
    assert(
      ok && status === 200,
      `RxNorm /properties upstream: expected HTTP 200 from ${url}, got ${status}`
    );
    const props = data?.properties;
    assert(
      props &&
        props.rxcui === "11289" &&
        typeof props.name === "string" &&
        props.name.trim().length > 0 &&
        props.tty === "IN",
      "RxNorm /properties upstream: missing expected properties.{rxcui,name,tty=IN} for warfarin (11289)"
    );
    return `rxcui=${props.rxcui}, name=${props.name}, tty=${props.tty}`;
  });

  await runStep("Upstream openFDA schema (no-store)", async () => {
    const apiKey = process.env.OPENFDA_API_KEY?.trim();
    const keyQuery = apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : "";
    const { status, ok, data, url } = await fetchJson(
      `https://api.fda.gov/drug/label.json?search=${encodeURIComponent('openfda.generic_name.exact:"WARFARIN" AND _exists_:drug_interactions')}&limit=1${keyQuery}`
    );
    assert(
      ok && status === 200,
      `openFDA upstream: expected HTTP 200 from ${url}, got ${status}`
    );
    const first = data?.results?.[0];
    assert(
      first &&
        Array.isArray(first.openfda?.generic_name) &&
        Array.isArray(first.drug_interactions) &&
        first.drug_interactions.length > 0,
      "openFDA upstream: missing expected results[0].openfda.generic_name or non-empty drug_interactions"
    );
    return `set_id=${first.set_id ?? "unknown"}`;
  });

  if (process.env.PRESCRI_API_KEY?.trim()) {
    const prescriApiKey = process.env.PRESCRI_API_KEY.trim();
    let prescriProbeSlugs = ["varfarina", "varfarina-sodica"];

    await runStep("Upstream Prescri /busca schema (no-store)", async () => {
      const { status, ok, data, url } = await fetchJson(
        "https://remedios.prescri.com.br/api/public/v1/busca?q=varfarina&limite=3",
        {
          headers: {
            "x-api-key": prescriApiKey,
          },
        }
      );
      assert(
        ok && status === 200,
        `Prescri upstream /busca: expected HTTP 200 from ${url}, got ${status}`
      );
      const list = Array.isArray(data)
        ? data
        : data?.resultados ?? data?.medicamentos ?? data?.bulas ?? data?.data?.resultados ?? data?.data;
      assert(
        Array.isArray(list) && list.length > 0,
        "Prescri upstream /busca: expected non-empty search results"
      );

      const first = list[0];
      assert(
        first && typeof first === "object" && !Array.isArray(first),
        "Prescri upstream /busca: first result must be an object"
      );
      const hasNameField = [
        first.titulo,
        first.nome,
        first.name,
        first.produto,
        first.medicamento,
        first.principio_ativo,
        first.principioAtivo,
        first.substancia,
        first.substancias,
        first.ativo,
      ].some((v) =>
        typeof v === "string" ? v.trim().length > 0 : Array.isArray(v) && v.length > 0
      );
      assert(
        hasNameField,
        "Prescri upstream /busca: first result missing expected title/active-ingredient field"
      );

      const candidateSlugs = [];
      for (const item of list) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const candidateSlug =
          item.slug ||
          item.bula_slug ||
          item.bulaSlug ||
          item.bula?.slug ||
          item.url_slug ||
          item.id;
        if (
          typeof candidateSlug === "string" &&
          /^[a-z0-9_-]+$/i.test(candidateSlug.trim())
        ) {
          const normalized = candidateSlug.trim().toLowerCase();
          if (!candidateSlugs.includes(normalized)) {
            candidateSlugs.push(normalized);
          }
        }
      }

      assert(
        candidateSlugs.length > 0,
        "Prescri upstream /busca: search results missing expected slug field"
      );
      prescriProbeSlugs = candidateSlugs;

      return `results=${list.length}, slugs=${prescriProbeSlugs.join(",")}`;
    });

    await runStep("Upstream Prescri /bulas/{slug} schema (no-store)", async () => {
      let populatedSlug = null;
      const skippedEmptySlugs = [];

      for (const candidateSlug of prescriProbeSlugs) {
        const { status, ok, data, url } = await fetchJson(
          `https://remedios.prescri.com.br/api/public/v1/bulas/${encodeURIComponent(candidateSlug)}`,
          {
            headers: {
              "x-api-key": prescriApiKey,
            },
          }
        );
        assert(
          ok && status === 200,
          `Prescri upstream /bulas: expected HTTP 200 from ${url}, got ${status}`
        );
        const bula = data?.dados ?? data?.bula ?? data?.data ?? data;
        assert(
          bula && typeof bula === "object" && !Array.isArray(bula),
          `Prescri upstream /bulas (${candidateSlug}): response must contain a bula object`
        );

        const hasIdentityField = Boolean(
          bula.principio?.nome ||
            bula.principio_ativo ||
            bula.principioAtivo ||
            bula.nome ||
            bula.nome_comercial ||
            bula.bula_fonte?.medicamento_nome
        );
        assert(
          hasIdentityField,
          `Prescri upstream /bulas (${candidateSlug}): missing expected drug identity field (principio/nome/bula_fonte)`
        );

        if (hasNonEmptyClinicalPrescriSection(bula)) {
          populatedSlug = candidateSlug;
          break;
        }
        skippedEmptySlugs.push(candidateSlug);
      }

      assert(
        populatedSlug !== null,
        `Prescri upstream /bulas: expected at least one /busca candidate (${prescriProbeSlugs.join(", ")}) to contain a non-empty clinical section (interacoes/contraindicacoes/advertencias/tarja_preta)`
      );

      return skippedEmptySlugs.length > 0
        ? `slug=${populatedSlug} (skipped empty shells: ${skippedEmptySlugs.join(",")})`
        : `slug=${populatedSlug}`;
    });
  } else if (REQUIRE_PRESCRI) {
    await runStep("Upstream Prescri schema (required)", async () => {
      throw new Error(
        "PRESCRI_API_KEY is not set while --require-prescri / REQUIRE_PRESCRI=true is enabled"
      );
    });
  } else {
    console.log("SKIP  Upstream Prescri schema (no-store) - PRESCRI_API_KEY not set");
  }

  await runStep("GET / SSR health", async () => {
    const url = `${BASE_URL}/`;
    const response = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "text/html" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const html = await response.text();
    const contentType = response.headers.get("content-type") ?? "";

    assert(
      response.ok && response.status === 200,
      `GET /: expected HTTP 200 from ${url}, got ${response.status}`
    );
    assert(
      contentType.toLowerCase().includes("text/html"),
      `GET /: expected text/html content-type, got "${contentType}"`
    );
    assert(
      html.includes("RxCross") && html.includes("<main"),
      "GET /: expected rendered RxCross HTML document with <main> landmark"
    );
    assert(
      !html.includes("NEXT_HTTP_ERROR_FALLBACK") &&
        !html.includes("__next_error__"),
      "GET /: detected Next.js error boundary markup in SSR response"
    );

    return `bytes=${html.length}`;
  });

  await runStep("US /api/drugs", async () => {
    const warfarinSuggestions = await checkDrugsEndpoint("warfarin", "us");
    const aspirinSuggestions = await checkDrugsEndpoint("aspirin", "us");

    usWarfarin =
      warfarinSuggestions.find((s) => s.normalizedName === "warfarin") ||
      warfarinSuggestions[0];
    usAspirin =
      aspirinSuggestions.find((s) => s.normalizedName === "aspirin") ||
      aspirinSuggestions[0];

    return `warfarin=${warfarinSuggestions.length}, aspirin=${aspirinSuggestions.length} suggestions`;
  });

  await runStep("BR /api/drugs", async () => {
    const varfarinaSuggestions = await checkDrugsEndpoint("varfarina", "br");
    const azitromicinaSuggestions = await checkDrugsEndpoint("azitromicina", "br");

    brDrugA =
      varfarinaSuggestions.find((s) => s.normalizedName === "varfarina") ||
      varfarinaSuggestions[0];
    brDrugB =
      azitromicinaSuggestions.find((s) => s.normalizedName === "azitromicina") ||
      azitromicinaSuggestions[0];

    return `varfarina=${varfarinaSuggestions.length}, azitromicina=${azitromicinaSuggestions.length} suggestions`;
  });

  await runStep("US /api/check", async () => {
    const payload = {
      region: "us",
      drugs: [
        toCheckDrugInput(usWarfarin, "Warfarin"),
        toCheckDrugInput(usAspirin, "Aspirin"),
      ],
    };

    const { status, ok, data, url } = await fetchJson("/api/check", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    assert(
      ok && status === 200,
      `POST /api/check (US): expected HTTP 200 from ${url}, got ${status} (${JSON.stringify(data)})`
    );

    assertCheckResponseShape(data, "us", 2, "POST /api/check (US)");

    assert(
      data.summary.rateLimited === false,
      "POST /api/check (US): summary.rateLimited must be false"
    );
    assert(
      data.summary.drugsNotFound === 0,
      `POST /api/check (US): expected 0 drugsNotFound, got ${data.summary.drugsNotFound}`
    );
    assert(
      data.drugs.every((d) => d.foundInOpenFda === true && !d.errorCode),
      "POST /api/check (US): expected all drugs found in openFDA without errorCode"
    );
    assert(
      data.pairs[0].status === "mention_found" &&
        data.pairs[0].matches.length > 0,
      `POST /api/check (US): expected mention_found with matches for Warfarin + Aspirin, got status=${data.pairs[0].status}, matches=${data.pairs[0].matches.length}`
    );
    assert(
      data.pairs[0].matchType === "direct" ||
        data.pairs[0].matchType === "both",
      `POST /api/check (US): expected matchType direct/both for Warfarin + Aspirin, got ${data.pairs[0].matchType}`
    );
    assertSectionTextsContract(data, data.pairs[0], "POST /api/check (US)");

    const firstMatch = data.pairs[0].matches[0];
    assert(
      typeof firstMatch.sourceDrugName === "string" &&
        typeof firstMatch.targetDrugName === "string" &&
        typeof firstMatch.excerpt === "string" &&
        firstMatch.excerpt.length > 0,
      "POST /api/check (US): match entry missing expected fields"
    );

    return `status=${data.pairs[0].status}, matchType=${data.pairs[0].matchType}, matches=${data.pairs[0].matches.length}`;
  });

  await runStep("BR /api/check", async () => {
    const payload = {
      region: "br",
      drugs: [
        toCheckDrugInput(brDrugA, "Varfarina"),
        toCheckDrugInput(brDrugB, "Azitromicina"),
      ],
    };

    const { status, ok, data, url } = await fetchJson("/api/check", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    assert(
      ok && status === 200,
      `POST /api/check (BR): expected HTTP 200 from ${url}, got ${status} (${JSON.stringify(data)})`
    );

    assertCheckResponseShape(data, "br", 2, "POST /api/check (BR)");

    assert(
      data.summary.rateLimited === false,
      "POST /api/check (BR): summary.rateLimited must be false"
    );
    assert(
      data.summary.drugsNotFound === 0,
      `POST /api/check (BR): expected 0 drugsNotFound, got ${data.summary.drugsNotFound}`
    );
    assert(
      data.drugs.every((d) => d.foundInOpenFda === true && !d.errorCode),
      "POST /api/check (BR): expected all drugs found in ANVISA/Prescri without errorCode"
    );
    assert(
      data.pairs[0].status === "mention_found" &&
        data.pairs[0].matches.length > 0,
      `POST /api/check (BR): expected mention_found with matches for Varfarina + Azitromicina, got status=${data.pairs[0].status}, matches=${data.pairs[0].matches.length}`
    );
    assert(
      ["direct", "class", "both", "shared_risk"].includes(
        data.pairs[0].matchType
      ),
      `POST /api/check (BR): expected actionable matchType for Varfarina + Azitromicina, got ${data.pairs[0].matchType}`
    );
    assertSectionTextsContract(data, data.pairs[0], "POST /api/check (BR)");

    return `status=${data.pairs[0].status}, matchType=${data.pairs[0].matchType}, matches=${data.pairs[0].matches.length}`;
  });

  const failed = results.filter((r) => !r.ok);
  if (failed.length > 0) {
    console.error(`\nContract monitor failed (${failed.length}/${results.length} checks failed).`);
    process.exit(1);
  }

  console.log(`\nAll ${results.length} contract checks passed.`);
}

run().catch((error) => {
  console.error("Unhandled contract monitor error:", error);
  process.exit(1);
});
