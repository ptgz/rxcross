<p align="center">
  <img src="./public/logo-horizontal.svg" alt="RxCross" width="736" />
</p>

# FDA & ANVISA Drug Label Interaction Checker

A clinical web MVP for cross-checking drug interactions directly against official **U.S. FDA drug labels** and **Brazilian ANVISA bulas**, built with **Next.js (App Router)**, **TypeScript**, and **Tailwind CSS** — zero database required and ready for one-click deployment on **Vercel**.

---

## Live Demos

Skip the empty search box and open a pre-populated cross-reference dossier directly:

- **[Simvastatin + Clarithromycin (US / FDA)](https://rxcross.ptgz.dev/?region=us&drugs=simvastatin,clarithromycin)** — Classic contraindication demonstrating direct mentions, pharmacological class matching (`HMG-CoA Reductase Inhibitor`), same-section deduplication, and shared risks.
- **[Escitalopram + Azitromicina (BR / ANVISA)](https://rxcross.ptgz.dev/?region=br&drugs=escitalopram,azitromicina)** — Portuguese *bula* lookup surfacing shared additive risk (`QT prolongation` / `prolongamento do intervalo QT`).
- **[Dipyrone + Ibuprofen (US → BR Fallback)](https://rxcross.ptgz.dev/?region=us&drugs=dipyrone,ibuprofen)** — Demonstrates the missing-label warning banner and one-click fallback to BR (ANVISA) with cross-region alias resolution (`Dipyrone` → `Dipirona`).

---

## Overview & Stack

- **Framework:** Next.js 16 (App Router, Route Handlers, native `fetch` caching with `revalidate: 86400`)
- **Language:** TypeScript
- **Styling:** Tailwind CSS v4 with editorial clinical typography (**Newsreader** + **IBM Plex Sans**)
- **Data Sources:**
  - **US (`US (FDA)`):**
    - **RxNorm REST API (NLM/NIH)** — active ingredient autocomplete, normalization, and `RxCUI` lookup
    - **openFDA Drug Label API** — structured official FDA prescribing information (`drug_interactions`, `warnings` / `warnings_and_cautions`, `contraindications`, and `boxed_warning`)
  - **BR (`BR (ANVISA)`):**
    - **ANVISA via Prescri API (`remedios.prescri.com.br/api/public/v1`)** — Brazilian medication/active-ingredient search (`/busca`) and structured *bula* sections (`/bulas/{slug}`)

---

## Why RxNorm + openFDA (Instead of the Legacy RxNav Interaction API)?

The National Library of Medicine **discontinued the RxNav Drug Interaction API in January 2024**. Rather than relying on deprecated endpoints, proprietary commercial databases, or a custom database for this MVP, **RxCross** combines two active, authoritative public APIs:

1. **RxNorm API (`/REST/drugs.json`, `/REST/approximateTerm.json`, and `/REST/rxcui/{id}/properties.json`)** — used strictly for drug name normalization and `RxCUI` resolution. Suggestions are filtered to pure active ingredients (`IN`) and multi-ingredient combinations (`MIN`), discarding dosage-form and packaged product types (`DFG`, `SCD`, `SBD`, `SCDG`, `SCDF`, `GPCK`, `BPCK`) for clean autocomplete and accurate openFDA matching.
2. **openFDA Drug Label API (`/drug/label.json`)** — queried in parallel (`Promise.all`) for every selected medication. In addition to the structured labeling sections (`drug_interactions`, `contraindications`, `warnings`, `boxed_warning`), the backend extracts each drug's **Established Pharmacologic Class** (`openfda.pharm_class_epc`) to power two-tier interaction detection.

All external requests use Next.js native server caching (`next: { revalidate: 86400 }`) to minimize latency and respect public API rate limits without requiring a database.

---

## Two-Tier Interaction Detection

FDA prescribing information frequently warns about entire drug classes rather than listing every individual drug name. A literal-only check produces classic false negatives — for example, **Escitalopram + Ibuprofen** (bleeding risk) often does not mention `"ibuprofen"` or `"escitalopram"` by name, because FDA labels refer to **`NSAIDs`** and **`SSRIs`** instead.

To address this, `POST /api/check` runs a two-tier cross-check across `drug_interactions`, `contraindications`, `warnings`, and `boxed_warning`:

1. **Tier 1 — Direct mention:** Scans Drug A's label for Drug B's normalized active ingredient, salt-stripped root (English and Portuguese), and generic/brand names (and vice versa) using accent- and case-insensitive word-boundary matching.
2. **Tier 2 — Pharmacological class-level mention (`pharm_class_epc` / Portuguese class synonyms):** Strips the `[EPC]` tag from each drug's `openfda.pharm_class_epc` metadata (or ANVISA therapeutic class / active-ingredient class mapping in BR mode) and expands it to clinical acronyms and synonyms in `src/lib/pharm-classes.ts` — including English (`SSRI`, `NSAID`, `statin`, `MAOI`, `PPI`, etc.) and Portuguese (`ISRS`, `AINE`/`AINEs`, `anti-inflamatório não esteroidal`, `IMAO`, `inibidor da MAO`, `benzodiazepínico`, `opioide`, `anticoagulante`, `corticosteroide`, `IBP`, `estatina`, `betabloqueador`).

Each pair reports whether findings are `direct`, `class`, `both`, or `none`, highlighting the exact matched term in context and displaying the triggering pharmacological class.

---

## Architecture

### Route Handlers
- `GET /api/drugs?q=...&region=us|br` — Proxies RxNorm (`region=us`, default) filtering strictly to `IN` and `MIN` concepts, or Prescri's ANVISA `/busca` endpoint (`region=br`, minimum 3 characters, 400ms client debounce).
- `POST /api/check` — Accepts `{ region?: "us" | "br", drugs }` (2–8 drugs), fetches FDA labels from openFDA or ANVISA *bulas* from Prescri in parallel, performs bidirectional two-tier pairwise cross-checking, extracts sentence-aware excerpts, flags `boxed_warning` notices, and returns structured error states for missing labels (`404`), missing `PRESCRI_API_KEY` (`503`), or rate limits (`429`).

### Project Structure

```text
src/
├── app/
│   ├── api/
│   │   ├── drugs/route.ts      # GET /api/drugs?q=...&region=us|br (RxNorm / Prescri ANVISA)
│   │   └── check/route.ts      # POST /api/check (openFDA / ANVISA bula cross-checker)
│   ├── globals.css             # Clinical palette tokens and base styles
│   ├── layout.tsx              # Newsreader + IBM Plex Sans fonts and metadata
│   └── page.tsx                # Main checker workspace
├── components/
│   ├── DisclaimerBar.tsx       # Dynamic US/BR educational disclaimer footer
│   ├── DrugSearchInput.tsx     # Keyboard-accessible RxNorm / ANVISA autocomplete
│   ├── HighlightedExcerpt.tsx  # Accent-insensitive term highlighting inside label excerpts
│   ├── InteractionChecker.tsx  # Selected chips, region-aware examples, check trigger
│   ├── RegionToggle.tsx        # Compact segmented US (FDA) | BR (ANVISA) switcher
│   ├── ResultsDossier.tsx      # Summary ledger, Boxed Warnings, pairwise dossier
│   └── RxCrossWorkspace.tsx    # Top-level region state, URL sync, header & layout
└── lib/
    ├── interactions.ts         # Two-tier cross-check (direct + class) and excerpts
    ├── openfda.ts              # openFDA client + EPC extraction (revalidate: 86400)
    ├── pharm-classes.ts        # EPC & Portuguese class normalization and synonym map
    ├── prescri.ts              # Prescri ANVISA API client (/busca & /bulas/{slug})
    ├── rxnorm.ts               # RxNorm client and IN/MIN filtering
    └── types.ts                # Shared TypeScript interfaces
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

To verify the production build:

```bash
npm run build
npm run start
```

---

## Environment Variables

Copy `.env.example` to `.env.local` to configure API keys for local development (never commit `.env.local` or real keys):

| Variable | Required | Description |
| --- | --- | --- |
| `OPENFDA_API_KEY` | No | Free API key from [openFDA](https://open.fda.gov/apis/authentication/). US mode works without a key at 1,000 requests/day; adding a key increases the limit to 120,000 requests/day. |
| `PRESCRI_API_KEY` | For `BR (ANVISA)` | API key from [Prescri](https://remedios.prescri.com.br) sent via the `x-api-key` header for Brazilian ANVISA medication search and *bula* retrieval. |

---

## Deploying to Vercel

1. Push this repository to GitHub and import it in Vercel.
2. Add `PRESCRI_API_KEY` (required for **BR / ANVISA** mode) and optionally `OPENFDA_API_KEY` under **Project Settings → Environment Variables**.
3. Deploy — no database or additional infrastructure is required.

---

## Educational & Portfolio Disclaimer

This application is an educational and portfolio project powered by public **openFDA** and **RxNorm (NLM/NIH)** data (US mode) and official **ANVISA** *bula* data via the **Prescri API** (BR mode). Textual cross-checking of drug labels is not a comprehensive clinical decision support system and does not replace evaluation by a licensed physician or pharmacist.

---

## License

This project is licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** — see [LICENSE](./LICENSE) for the full text.
