<p align="center">
  <img src="./public/logo-horizontal.svg" alt="RxCross" height="176" />
</p>

# FDA Drug Label Interaction Checker

A clinical web MVP for cross-checking drug interactions directly against official FDA drug labels, built with **Next.js (App Router)**, **TypeScript**, and **Tailwind CSS** — zero database required and ready for one-click deployment on **Vercel**.

---

## Overview & Stack

- **Framework:** Next.js 16 (App Router, Route Handlers, native `fetch` caching with `revalidate: 86400`)
- **Language:** TypeScript
- **Styling:** Tailwind CSS v4 with editorial clinical typography (**Newsreader** + **IBM Plex Sans**)
- **Data Sources:**
  - **RxNorm REST API (NLM/NIH)** — active ingredient autocomplete, normalization, and `RxCUI` lookup
  - **openFDA Drug Label API** — structured official FDA prescribing information (`drug_interactions`, `warnings` / `warnings_and_cautions`, `contraindications`, and `boxed_warning`)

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

1. **Tier 1 — Direct mention:** Scans Drug A's label for Drug B's normalized active ingredient, salt-stripped root, and FDA generic/brand names (and vice versa) using word-boundary (`\b`) case-insensitive regex.
2. **Tier 2 — Pharmacological class-level mention (`pharm_class_epc`):** Strips the `[EPC]` tag from each drug's `openfda.pharm_class_epc` metadata and maps it to common FDA label acronyms and synonyms in `src/lib/pharm-classes.ts` (e.g., *Selective Serotonin Reuptake Inhibitor* → `SSRI`/`SSRIs`; *Nonsteroidal Anti-inflammatory Drug* → `NSAID`/`NSAIDs`; *HMG-CoA Reductase Inhibitor* → `statin`/`statins`; *Monoamine Oxidase Inhibitor* → `MAOI`/`MAOIs`; plus ACE inhibitors, beta-blockers, benzodiazepines, opioids, anticoagulants, corticosteroids, SNRIs, and PPIs).

Each pair reports whether findings are `direct`, `class`, `both`, or `none`, highlighting the exact matched term in context and displaying the triggering pharmacological class.

---

## Architecture

### Route Handlers
- `GET /api/drugs?q=...` — Proxies RxNorm on the server (avoiding CORS), filters strictly to `IN` and `MIN` concepts, deduplicates by normalized name, and ranks exact/prefix matches first.
- `POST /api/check` — Accepts 2–8 drugs, fetches their FDA labels in parallel from openFDA, performs bidirectional pairwise cross-checking, extracts sentence-aware excerpts, flags `boxed_warning` notices, and returns structured error states for missing labels (`404`) or rate limits (`429`).

### Project Structure

```text
src/
├── app/
│   ├── api/
│   │   ├── drugs/route.ts      # GET /api/drugs?q=... (RxNorm IN/MIN autocomplete)
│   │   └── check/route.ts      # POST /api/check (openFDA label cross-checker)
│   ├── globals.css             # Clinical palette tokens and base styles
│   ├── layout.tsx              # Newsreader + IBM Plex Sans fonts and metadata
│   └── page.tsx                # Main checker workspace
├── components/
│   ├── DisclaimerBar.tsx       # Fixed educational disclaimer footer
│   ├── DrugSearchInput.tsx     # Keyboard-accessible RxNorm autocomplete
│   ├── HighlightedExcerpt.tsx  # Term highlighting inside FDA label excerpts
│   ├── InteractionChecker.tsx  # Selected chips, one-click examples, check trigger
│   └── ResultsDossier.tsx      # Summary ledger, Boxed Warnings, pairwise dossier
└── lib/
    ├── interactions.ts         # Two-tier cross-check (direct + class) and excerpts
    ├── openfda.ts              # openFDA client + EPC extraction (revalidate: 86400)
    ├── pharm-classes.ts        # EPC normalization and clinical acronym/synonym map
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

Copy `.env.example` to `.env.local` if you want higher openFDA rate limits:

| Variable | Required | Description |
| --- | --- | --- |
| `OPENFDA_API_KEY` | No | Free API key from [openFDA](https://open.fda.gov/apis/authentication/). The app works without a key at 1,000 requests/day; adding a key increases the limit to 120,000 requests/day. |

---

## Deploying to Vercel

1. Push this repository to GitHub and import it in Vercel.
2. *(Optional)* Add `OPENFDA_API_KEY` under **Project Settings → Environment Variables**.
3. Deploy — no database or additional infrastructure is required.

---

## Educational & Portfolio Disclaimer

This application is an educational and portfolio project powered by public **openFDA** and **RxNorm (NLM/NIH)** data. Textual cross-checking of FDA drug labels is not a comprehensive clinical decision support system and does not replace evaluation by a licensed physician or pharmacist.

---

## License

This project is licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** — see [LICENSE](./LICENSE) for the full text.
