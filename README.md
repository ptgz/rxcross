<p align="center">
  <img src="./public/logo-horizontal.svg" alt="RxCross" width="736" />
</p>

[![CI](https://github.com/ptgz/rxcross/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/ptgz/rxcross/actions/workflows/ci.yml) 
[![Contract Monitor](https://github.com/ptgz/rxcross/actions/workflows/contract-monitor.yml/badge.svg)](https://github.com/ptgz/rxcross/actions/workflows/contract-monitor.yml)

# FDA & ANVISA Drug Label Interaction Checker

A bilingual web application for cross-checking drug interactions directly against official **U.S. FDA drug labels** and **Brazilian ANVISA bulas**, built with **Next.js (App Router)**, **TypeScript**, and **Tailwind CSS** — zero database required and ready for one-click deployment on **Vercel**.

---

## Live Demos

Skip the empty search box and open a pre-populated cross-reference dossier directly:

- **[Simvastatin + Clarithromycin (US / FDA)](https://rxcross.ptgz.dev/?region=us&drugs=simvastatin,clarithromycin)** — Classic contraindication demonstrating direct mentions, pharmacological class matching (`HMG-CoA Reductase Inhibitor`), same-section deduplication, and shared risks.
- **[Escitalopram + Azitromicina (BR / ANVISA)](https://rxcross.ptgz.dev/?region=br&drugs=escitalopram,azitromicina)** — Portuguese *bula* lookup surfacing shared additive risk (`QT prolongation` / `prolongamento do intervalo QT`).
- **[Dipyrone + Ibuprofen (US → BR Fallback)](https://rxcross.ptgz.dev/?region=us&drugs=dipyrone,ibuprofen)** — Demonstrates the missing-label warning banner and one-click fallback to BR (ANVISA) with cross-region alias resolution (`Dipyrone` → `Dipirona`).

---

## Overview & Stack

- **Framework:** Next.js 16 (App Router, Route Handlers, `unstable_cache` / `fetch` caching with 7-day `revalidate: 604800` and 1-hour `NOT_FOUND` negative caching)
- **Language:** TypeScript
- **Styling:** Tailwind CSS v4 with editorial clinical typography (**Newsreader** + **IBM Plex Sans**)
- **Testing:** `Vitest` + `happy-dom` + `@testing-library/react` (unit tests for matching, deduplication, shared risks, cross-sensitivity guards, cross-region drug alias heuristics, API routes, and React component interaction flows)
- **UX Highlights:** Bilingual UI (`EN` / `PT-BR`), geo/`Accept-Language` auto-region detection (`x-vercel-ip-country` & browser language fallback), multi-drug `+,` quick entry (paste or type comma/plus-separated drugs to resolve in batch), shareable URLs (`?region=...&drugs=...`), one-click US ↔ BR region fallback, match-tier filter pills, therapeutic duplication alerts, print/PDF clinical dossier export, and generated Open Graph preview (`opengraph-image.tsx`)
- **Data Sources:**
  - **US (`US (FDA)`):**
    - **NLM Clinical Tables Drug Ingredients API + RxNorm REST API (NLM/NIH)** — single-request active ingredient prefix autocomplete (`clinicaltables.nlm.nih.gov/api/drug_ingredients/v3/search`) with RxNorm `IN`/`MIN` normalization and `RxCUI` fallback
    - **openFDA Drug Label API** — structured official FDA prescribing information (`drug_interactions`, OTC `ask_doctor_or_pharmacist` / `do_not_use`, `warnings` / `warnings_and_cautions`, `contraindications`, and `boxed_warning`)
  - **BR (`BR (ANVISA)`):**
    - **ANVISA via Prescri API (`remedios.prescri.com.br/api/public/v1`)** — Brazilian medication/active-ingredient search (`/busca`) and structured *bula* sections (`/bulas/{slug}`)

---

## Why RxNorm + openFDA (Instead of the Legacy RxNav Interaction API)?

The National Library of Medicine **discontinued the RxNav Drug Interaction API in January 2024**. Rather than relying on deprecated endpoints, proprietary commercial databases, or maintaining a custom database, **RxCross** combines two active, authoritative public APIs:

1. **NLM Clinical Tables Drug Ingredients API (`/api/drug_ingredients/v3/search`) + RxNorm API (`/REST/approximateTerm.json` and `/REST/rxcui/{id}/properties.json`)** — Clinical Tables powers fast single-request prefix autocomplete for RxNorm active ingredients (`IN`), with an RxNorm `/approximateTerm.json` + `/properties.json` fallback when primary hits are sparse (typos and multi-ingredient `MIN` combinations). Results are strictly filtered to `IN` and `MIN`, discarding dosage-form and packaged product types (`DFG`, `SCD`, `SBD`, `SCDG`, `SCDF`, `GPCK`, `BPCK`) for clean autocomplete and accurate openFDA matching.
2. **openFDA Drug Label API (`/drug/label.json`)** — queried in parallel (`Promise.all`) for every selected medication. In addition to the structured labeling sections (`drug_interactions`, OTC `ask_doctor_or_pharmacist` / `do_not_use`, `contraindications`, `warnings`, and `boxed_warning`), the backend extracts each drug's **Established Pharmacologic Class** (`openfda.pharm_class_epc`) to power multi-tier interaction detection.

Upstream label lookups and non-empty autocomplete responses use Next.js server caching (`unstable_cache` with 7-day `revalidate: 604800` for slim openFDA `DrugLabelRecord` entries and non-empty autocomplete results, 1-hour `revalidate: 3600` for deterministic openFDA `NOT_FOUND` records, and 7-day `fetch` caching for ANVISA *bulas*) while keeping transient errors and empty searches uncached—minimizing latency and respecting public API rate limits without requiring a database.

---

## Multi-Tier Interaction Detection

FDA and ANVISA prescribing information frequently warns about entire drug classes, shared physiological risks, or cross-sensitivity history rather than listing every individual drug name. A literal-only check produces classic false negatives — for example, **Escitalopram + Ibuprofen** (bleeding risk) often does not mention `"ibuprofen"` or `"escitalopram"` by name, because labels refer to **`NSAIDs`** and **`SSRIs`** instead.

To address this, `POST /api/check` runs a four-tier pairwise cross-check across official label sections:

1. **Tier 1 — Direct mention:** Bidirectional active-ingredient & salt-stripped matching (English and Portuguese, accent- and case-insensitive with word boundaries) with same-section deduplication that prefers detailed clinical sentences over highlights or TOC lines, displaying a `+N more in this section` indicator when additional occurrences are collapsed.
2. **Tier 2 — Pharmacological class-level mention:** Extracts `openfda.pharm_class_epc` (or ANVISA therapeutic class / active-ingredient class mapping in BR mode) and expands it via `src/lib/pharm-classes.ts` into clinical acronyms and Portuguese/English synonyms (`NSAID`/`AINE`, `SSRI`/`ISRS`, `statin`/`estatina`, `MAOI`/`IMAO`, `PPI`/`IBP`, etc.).
3. **Tier 3 — Shared additive risk:** Independent risk/pathway detection across both labels via `src/lib/shared-risks.ts` (e.g., QT prolongation, CYP450 overlap, hepatotoxicity, nephrotoxicity, serotonin syndrome, bleeding risk), tucked cleanly under an `Additional shared risks` toggle when primary direct or class hits already exist.
4. **Tier 4 — Cross-sensitivity / history:** Sentence-bounded hypersensitivity/allergy context detection with false-positive guards that ignore unrelated parentheticals and neighboring section headers.
5. **Therapeutic duplication alerts:** Flags pairs sharing a curated pharmacological class (e.g., two NSAIDs, SSRIs, or statins) so overlapping therapy is surfaced alongside interaction findings.

Each pair highlights the exact matched term in context, surfaces the triggering pharmacological class or shared risk profile, and supports match-tier filter pills in the results dossier.

### One-Click Region Fallback

When a selected medication has no official label in the active region (for example, checking **Dipyrone** in `US (FDA)` mode), RxCross displays a missing-label warning banner with a one-click button to re-run the check in the alternate region (`US ↔ BR`). Cross-region drug name resolution in `src/lib/drug-aliases.ts` combines an explicit EN↔PT alias map (e.g., `Dipyrone` → `Dipirona`, `Acetaminophen` → `Paracetamol`, `Simvastatin` → `Sinvastatina`) with heuristic orthography and suffix rules (e.g., `-statin` ↔ `-statina`, `-mycin` ↔ `-micina`, `-ine` ↔ `-ina`) when an exact alias entry is not present.

---

## Architecture

### Route Handlers
- `GET /api/drugs?q=...&region=us|br` — Proxies NLM Clinical Tables prefix autocomplete with RxNorm `IN`/`MIN` fallback (`region=us`, default), or Prescri's ANVISA `/busca` endpoint (`region=br`, minimum 3 characters, 400ms client debounce).
- `POST /api/check` — Accepts `{ region?: "us" | "br", drugs }` (2–8 drugs), fetches FDA labels from openFDA or ANVISA *bulas* from Prescri in parallel, performs bidirectional multi-tier pairwise cross-checking, extracts sentence-aware deduplicated excerpts, flags `boxed_warning` notices, and returns structured per-drug `NOT_FOUND` states inside the HTTP `200` report when labels are missing, while returning `503` for missing `PRESCRI_API_KEY` and `429` for rate limits.

### Project Structure

```text
src/
├── app/
│   ├── api/
│   │   ├── drugs/
│   │   │   ├── __tests__/
│   │   │   │   └── route.test.ts  # Unit tests for GET /api/drugs validation, caching & rate limit
│   │   │   └── route.ts           # GET /api/drugs?q=...&region=us|br (RxNorm / Prescri ANVISA)
│   │   └── check/
│   │       ├── __tests__/
│   │       │   └── route.test.ts  # Unit tests for POST /api/check validation & execution paths
│   │       └── route.ts           # POST /api/check (openFDA / ANVISA bula cross-checker)
│   ├── globals.css                # Clinical palette tokens, print rules, and base styles
│   ├── icon.svg                   # Application favicon / brand mark
│   ├── layout.tsx                 # Newsreader + IBM Plex Sans fonts and metadataBase
│   ├── opengraph-image.tsx        # Generated Open Graph preview image (1200×630)
│   ├── page.tsx                   # Main checker workspace
│   ├── robots.ts                  # Robots.txt route metadata (sitemap URL)
│   ├── sitemap.ts                 # XML sitemap route metadata
│   └── twitter-image.tsx          # Dynamic Twitter/X summary card image
├── components/
│   ├── __tests__/
│   │   ├── DrugSearchInput.test.tsx     # Component tests for autocomplete abort/cache, dismissal & multi-drug errors
│   │   ├── HighlightedExcerpt.test.tsx  # Component tests for diacritic-insensitive & overlapping highlighting
│   │   ├── InteractionChecker.test.tsx  # Component tests for check abort, 429 contract & URL hydration/sync
│   │   ├── ResultsDossier.test.tsx      # Component tests for tier filters, print/PDF & shared-risk toggles
│   │   └── RxCrossWorkspace.test.tsx    # Component tests for region switching, handoff & popstate flows
│   ├── DisclaimerBar.tsx          # Dynamic US/BR educational disclaimer footer
│   ├── DrugSearchInput.tsx        # Keyboard-accessible RxNorm / ANVISA autocomplete
│   ├── HighlightedExcerpt.tsx     # Accent-insensitive term highlighting inside label excerpts
│   ├── InteractionChecker.tsx     # Selected chips, region-aware examples, check trigger
│   ├── RegionToggle.tsx           # Compact segmented US (FDA) | BR (ANVISA) switcher
│   ├── ResultsDossier.tsx         # Summary ledger, tier filter pills, print/PDF dossier, Boxed Warnings
│   └── RxCrossWorkspace.tsx       # Top-level region state, URL sync, fallback banner & layout
└── lib/
    ├── __tests__/
    │   ├── drug-aliases.test.ts            # Unit tests for EN↔PT drug alias map & heuristics
    │   ├── matching.test.ts                # Unit tests for multi-tier matching, dedup & guards
    │   ├── openfda.test.ts                 # Unit tests for openFDA client, salt fallback & error states
    │   ├── prescri.test.ts                 # Unit tests for Prescri ANVISA client & bula parsing
    │   ├── rate-limit.test.ts              # Unit tests for in-memory per-IP rate limiter
    │   ├── region.test.ts                  # Unit tests for geo/Accept-Language region resolution
    │   ├── rxnorm.test.ts                  # Unit tests for RxNorm IN/MIN filtering & fan-out cap
    │   ├── share-url.test.ts               # Unit tests for shareable URL, suggestion matching & multi-drug parsing
    │   ├── therapeutic-duplication.test.ts # Unit tests for same-class/ingredient duplication alerts
    │   └── url.test.ts                     # Unit tests for external URL scheme sanitization
    ├── drug-aliases.ts            # Cross-region EN↔PT alias map and orthography heuristics
    ├── i18n.ts                    # Bilingual EN / PT-BR UI copy dictionary
    ├── interactions.ts            # Multi-tier cross-check engine, dedup & excerpt extraction
    ├── openfda.ts                 # openFDA client + EPC extraction (unstable_cache: 7-day found, 1-hour NOT_FOUND)
    ├── pharm-classes.ts           # EPC & Portuguese class normalization and synonym map
    ├── prescri.ts                 # Prescri ANVISA API client (/busca unstable_cache & /bulas/{slug}, 7-day cache)
    ├── rate-limit.ts              # Zero-dependency in-memory per-IP rate limiter for API routes
    ├── region.ts                  # Geo (x-vercel-ip-country) & Accept-Language region resolution
    ├── rxnorm.ts                  # NLM Clinical Tables + RxNorm IN/MIN client (7-day unstable_cache for non-empty hits)
    ├── share-url.ts               # Shareable ?region=...&drugs=... URL parsing & serialization
    ├── shared-risks.ts            # Shared additive risk & pathway profiles (EN / PT-BR)
    ├── social-image.tsx           # Shared ImageResponse layout for OG / Twitter previews
    ├── text-matching.ts           # Shared diacritic folding, regex escaping & excerpt windowing
    ├── types.ts                   # Shared TypeScript interfaces
    └── url.ts                     # External URL scheme sanitization helper
```

---

## Getting Started

### Prerequisites
- Node.js 20+
- npm 10+

### Run Locally

```bash
# 1. Install dependencies
npm install

# 2. (Optional) Configure environment variables
cp .env.example .env.local

# 3. Start the development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

To run the unit test suite (`Vitest`) and verify the production build:

```bash
npm test
npm run build
npm run start
```

---

## Environment Variables

Copy `.env.example` to `.env.local` to configure environment variables for local development (never commit `.env.local` or real keys):

| Variable | Required | Description |
| --- | --- | --- |
| `OPENFDA_API_KEY` | No | Free API key from [openFDA](https://open.fda.gov/apis/authentication/). US mode works without a key at 1,000 requests/day; adding a key increases the limit to 120,000 requests/day. |
| `PRESCRI_API_KEY` | For `BR (ANVISA)` | API key from [Prescri](https://remedios.prescri.com.br) sent via the `x-api-key` header for Brazilian ANVISA medication search and *bula* retrieval. |
| `NEXT_PUBLIC_SITE_URL` | No | Canonical public site URL (e.g., `https://rxcross.ptgz.dev`) used for Next.js `metadataBase` and Open Graph / Twitter social preview URLs in `src/app/layout.tsx`. Defaults to `https://rxcross.ptgz.dev` when unset. |

---

## Deploying to Vercel

1. Push this repository to GitHub and import it in Vercel.
2. Add `PRESCRI_API_KEY` (required for **BR / ANVISA** mode), and optionally `OPENFDA_API_KEY` and `NEXT_PUBLIC_SITE_URL`, under **Project Settings → Environment Variables**.
3. Deploy — no database or additional infrastructure is required.

---

## Educational & Portfolio Disclaimer

This application is an educational and portfolio project powered by public **openFDA** and **RxNorm (NLM/NIH)** data (US mode) and official **ANVISA** *bula* data via the **Prescri API** (BR mode). Textual cross-checking of drug labels is not a comprehensive clinical decision support system and does not replace evaluation by a licensed physician or pharmacist.

---

## License

This project is licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** — see [LICENSE](./LICENSE) for the full text.
