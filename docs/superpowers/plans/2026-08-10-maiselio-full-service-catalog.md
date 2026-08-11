# Maiselio Full Service Catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the existing Maiselio content pipeline from four to 35 validated QC service families, add local autocomplete search, and use a detailed 365-day GSC export to propose new local pages.

**Architecture:** Keep the current Perplexity → validation → GPT-5.6 Luna → Astro flow intact and replace duplicated service lists with one validated registry. The separate `dashboard` repository remains the only Google credential owner and writes a secret-free export; Maiselio imports that artifact, maps domains/services/cities deterministically, and builds reviewable manifests before any paid generation.

**Tech Stack:** Astro, TypeScript, Zod, Vitest, existing pipeline clients and runners, Python Google Search Console exporter, JSON artifacts, canonical municipal CSV.

## Global Constraints

- Extend the existing pipeline; do not create a replacement generator or parallel content system.
- Preserve the four approved research dossiers, four generated service guides, five region guides, six city guides, and 16 local guides.
- The catalogue contains exactly 35 canonical slugs: `agrandissement`, `beton`, `calfeutrage`, `ceramique`, `chauffage`, `cloture`, `cuisine`, `decontamination`, `drain-francais`, `electricite`, `emondage`, `excavation`, `extermination`, `fondations`, `fosse-septique`, `foyer`, `gouttieres`, `inspection-batiment`, `isolation`, `maconnerie`, `nettoyage-conduits`, `pavage`, `paysagement`, `peinture`, `piscine`, `plancher`, `plomberie`, `porte-garage`, `portes-fenetres`, `revetement-exterieur`, `salle-de-bain`, `sous-sol`, `terrasse`, `thermopompe`, `toiture`.
- Exclude moving and snow-removal services.
- Keep model defaults `sonar-deep-research` and `gpt-5.6-luna`; keep concurrency 8 Perplexity and 300 OpenAI.
- Never invent a Soumission Rénovation destination. A missing family mapping blocks public catalogue activation and lists the missing slugs.
- Keep every CTA behind `/soumission/{service}/`; autocomplete never links directly to a partner.
- Build and tests never call Google, Perplexity, or OpenAI.
- Paid research and writing require separate user approval after exact dry-run counts.
- Do not commit or display Google tokens, account secrets, raw credential objects, or API response headers.
- Preserve the user-owned modified `.superpowers/sdd/2026-08-10-maiselio-phase-2-content/progress.md` unless the user explicitly asks to commit it.

---

### Task 1: Detailed GSC Export in the Existing Dashboard

**Repository:** `dashboard`

**Files:**
- Modify: `fetch_gsc_now.py`
- Create: `test_fetch_gsc_now.py`
- Output at runtime only: `gsc_local_export.json`

**Interfaces:**
- Consumes: existing account/property registry and credentials in `.streamlit/secrets.toml`.
- Produces: `gsc_local_export.json` schema `{ generatedAt, startDate, endDate, requestedDays, partialDataWarning, sites[] }`, where each site has `{ domain, propertyUrl, group, rows[] }` and each row has `{ query, page, clicks, impressions, ctr, position }`.

- [ ] Write failing unit tests with a fake Search Console service for: 365-day dates; dimensions `query,page`; `rowLimit: 25000`; pagination using `startRow`; stop after a short page; exclude `prix-deneigement.ca` and `comparateur-demenageurs.ca`; no secrets/errors beyond a safe code in output.
- [ ] Run `python -m unittest test_fetch_gsc_now.py -v`; confirm RED because detailed export functions do not exist.
- [ ] Extract pure functions `date_window(days, today)`, `query_detail_rows(service, property_url, start, end, row_limit=25000)`, `select_qc_properties(properties, excluded_domains)`, and `build_detail_export(...)`.
- [ ] Add CLI flags `--details`, `--days` defaulting to 365 in detailed mode, and `--output`; retain the existing aggregate 28-day behavior when `--details` is absent.
- [ ] Set `partialDataWarning` to the official limitation message when a property returns 50,000 rows or a full final page; never claim the export is exhaustive.
- [ ] Run the unit tests and the dashboard’s existing tests. Commit dashboard files with `feat(gsc): export detailed local search signals`.

### Task 2: Canonical 35-Service Registry and Existing Redirect Mapping

**Repository:** `maiselio`

**Files:**
- Create: `pipeline/config/service-registry.json`
- Modify: `src/domain/schema.ts`
- Modify: `src/domain/content.ts`
- Replace: `src/content/services.json`
- Modify: `pipeline/config/services.json`
- Modify: `pipeline/domain/jobs.ts`
- Modify: `src/pages/soumission/[service].ts`
- Modify: `tests/content-schema.test.ts`
- Modify: `tests/pipeline-jobs.test.ts`
- Modify: `tests/redirect.test.ts`

**Interfaces:**
- Produces one `ServiceRegistryEntry` with `{ slug, name, category, summary, partnerUrl, synonyms, legacyDomains, sections, sources }`.
- `getServices()` and the existing pipeline job builders consume the same validated 35-entry registry.

- [ ] Write RED tests asserting the exact 35-slug order, unique normalized synonyms, HTTPS partner URLs, at least one legacy domain per family, and identical service inventories in site and pipeline jobs.
- [ ] Inventory partner URLs read-only from `engine_qc/config_*.json`, existing output/config files for GSC-only families, and the four Maiselio entries. Produce a missing-mapping report; if any family lacks a verified URL, stop this task and ask the user for only those URLs.
- [ ] Create the 35-entry registry. Preserve the current slugs and partner URLs for `toiture`, `thermopompe`, `fondations`, and `inspection-batiment`.
- [ ] Add exact grouped synonyms and legacy domains, including toiture variants, thermopompe variants, pavage variants, salle-de-bain/douche, and fondations/fissures.
- [ ] Make `src/content/services.json` a generated compatibility artifact or replace its imports with the registry, but keep one authoritative data source only.
- [ ] Make `buildResearchJobs()` return 35 service research jobs and preserve all region/city/local job behavior.
- [ ] Verify all `/soumission/{slug}/` routes resolve only to registry partner URLs and keep UTM behavior.
- [ ] Run targeted tests, complete Vitest, Astro check, and scanner. Commit with `feat(maiselio): add complete QC service registry`.

### Task 3: Repair and Import Site Age Data

**Repository:** `maiselio` plus the root data source

**Files:**
- Correct data source: `../sites_age.json`
- Create: `pipeline/domain/site-age.ts`
- Create: `pipeline/data/site-ages.json`
- Create: `pipeline/scripts/import-site-ages.ts`
- Create: `tests/pipeline-site-age.test.ts`
- Modify: `package.json`

**Interfaces:**
- `importSiteAges(sourcePath, outputPath)` reads the corrected source and writes `{ generatedAt, sites: [{ domain, registered, niche }] }`.
- `monthsActive(registered, exportEndDate)` returns a positive decimal clamped to at least `1` for normalization.

- [ ] Add a failing test that parses the real source, detects duplicate domains, validates ISO dates, proves source SHA remains unchanged during import, and checks representative young/old domains.
- [ ] Correct the misplaced closing brace/comma in `sites_age.json` without changing domain records or dates; preserve a pre-edit hash and record the structural-only change in the report.
- [ ] Implement the read-only importer and normalized Maiselio artifact.
- [ ] Add `content:site-ages` and run it once; inspect the exact record count and representative values.
- [ ] Run targeted/full tests and commit only Maiselio code/artifact in the Maiselio repository. Leave the root data correction documented because the workspace root is not the Maiselio repository.

### Task 4: Import, Map, and Rank Local GSC Signals

**Repository:** `maiselio`

**Files:**
- Create: `pipeline/domain/gsc-signals.ts`
- Create: `pipeline/domain/city-matcher.ts`
- Create: `pipeline/domain/local-candidates.ts`
- Create: `pipeline/scripts/import-gsc-signals.ts`
- Create: `pipeline/scripts/build-local-candidates.ts`
- Create: `pipeline/fixtures/gsc/local-export.json`
- Create: `tests/pipeline-gsc-signals.test.ts`
- Create: `pipeline/data/gsc-local-candidates.json`
- Modify: `package.json`

**Interfaces:**
- `normalizeGscExport(input)` validates and strips everything outside the documented export schema.
- `matchCities(query, page, municipalProfiles)` returns validated canonical city slugs with evidence `query`, `page`, or `both`.
- `rankLocalCandidates(rows, registry, ages)` returns candidates with raw metrics, evidence, `baseScore`, `monthlyScore`, and `recommended`.

- [ ] Write RED tests for accent/case normalization, Québec city aliases, city slug detection, ambiguous names, false positives, excluded domains, unknown services, and deterministic sort.
- [ ] Define eligibility exactly as `clicks >= 1 OR impressions >= 25`. Compute `baseScore = clicks * 100 + impressions / max(position, 1)`, multiply by `1.25` when both query and page identify the same city, and compute `monthlyScore = baseScore / max(monthsActive, 1)`. Use monthly score only as the tie-breaker after base score.
- [ ] Map domain → service only through `legacyDomains`; no inference from free text domain names after the registry is loaded.
- [ ] Generate a review artifact containing all eligible candidates, ranked by service and globally, but do not modify `src/content/local-pages.json` yet.
- [ ] Add `content:gsc-import` and `content:local-candidates` commands. Both operate offline after export creation.
- [ ] Run targeted/full tests and commit with `feat(maiselio): rank GSC local page candidates`.

### Task 5: Relevanssi-Style Local Autocomplete and Full Directory

**Repository:** `maiselio`

**Files:**
- Create: `src/domain/service-search.ts`
- Modify: `src/components/ProjectFinder.astro`
- Modify: `src/pages/services/index.astro`
- Modify: `src/pages/index.astro`
- Modify: `src/components/SiteFooter.astro`
- Create: `tests/service-search.test.ts`
- Modify: `tests/discovery-pages.test.ts`
- Modify: `tests/brand-shell.test.ts`

**Interfaces:**
- `normalizeSearchText(value)` removes accents, case, punctuation, repeated whitespace, and hyphen differences.
- `searchServices(services, query, limit=8)` returns canonical services ordered exact → full prefix → token prefix → substring → French name.

- [ ] Write RED unit tests for minimum two characters, accents, case, synonyms, grouped variants, ranking, deterministic ties, and eight-result limit.
- [ ] Implement the pure search functions without dependencies or fuzzy matching.
- [ ] Replace the service `<select>` with an accessible combobox/listbox that embeds only the public search index, supports arrows/Enter/Escape/Tab, announces counts, and navigates to canonical service routes.
- [ ] Keep the optional territory selector and sessionStorage behavior. A normal GET `/services/?q=...` remains the no-JavaScript fallback.
- [ ] Render all 35 services in categorized directory links, update popular homepage cards without displaying all 35 at once, and make footer service links point to representative categories rather than hard-coding only four.
- [ ] Run targeted/full tests, Astro check, build and scan. Perform one bounded desktop/320 px check. Commit with `feat(maiselio): add intelligent service discovery`.

### Task 6: Expand Existing Content Pipeline and Produce Paid Dry Runs

**Repository:** `maiselio`

**Files:**
- Modify: `pipeline/domain/jobs.ts`
- Modify: `pipeline/prompts/research.ts`
- Modify: `pipeline/prompts/writing.ts`
- Modify: `pipeline/scripts/generate-all.ts`
- Modify: `pipeline/README.md`
- Modify: relevant pipeline tests

**Interfaces:**
- Existing commands remain: `content:research`, `content:write`, `content:all`, `content:dry-run`.
- Dry-run reports exact `researchMissing`, `serviceWritingMissing`, and later `localWritingMissing` IDs, model defaults, concurrency, and zero network calls.

- [ ] Write RED tests proving 35 research/service jobs, exactly four existing service outputs skipped, 31 missing research jobs, and preservation of all existing region/city/local jobs.
- [ ] Update prompts to consume registry name/category/synonyms while retaining strict source/date/direct-claim requirements.
- [ ] Ensure service writing reads the matched service dossier and never municipal data; local writing continues to use service dossier plus municipal profile.
- [ ] Run `npm.cmd run content:dry-run`; expected first paid gate is exactly 31 Perplexity research jobs and 31 Luna service jobs, with local count reported separately and still unapproved.
- [ ] Run complete offline QA and commit with `feat(maiselio): extend content jobs to full catalog`.
- [ ] **STOP GATE 1:** show the 31 research IDs, model/concurrency, and exact commands to the user; do not call Perplexity or Luna without explicit approval.

### Task 7: Generate and Validate the 31 Missing Service Guides

**Repository:** `maiselio`

**Files produced:**
- `pipeline/research/services/{slug}.json` for 31 missing services
- `pipeline/generated/services/{slug}.json` for 31 missing services
- manifest/log files remain ignored according to existing policy

- [ ] After approval, run missing Perplexity jobs with the existing 8-worker pool; never force-regenerate the four approved dossiers.
- [ ] Validate every dossier structurally and for direct source/claim relevance. Regenerate only rejected IDs; never hand-edit generated research.
- [ ] Open Gate 1B only when all 35 dossiers pass. Report rejected/retried IDs and no raw keys/responses.
- [ ] After explicit Luna approval, run only missing service writing with the existing 300-worker pool and `gpt-5.6-luna`.
- [ ] Run schema/artefact/provenance QA. Regenerate only pages with material visible defects; use editorial tolerances already configured and avoid review loops over harmless word-count variance.
- [ ] Build all 35 service routes, confirm sitemap inclusion and internal `/soumission/{slug}/` CTAs, run full QA, and commit approved research/generated artifacts with `content(maiselio): publish complete service library`.

### Task 8: Approve and Generate GSC-Selected Local Pages

**Repository:** `maiselio`

**Files:**
- Modify after approval only: `src/content/local-pages.json`
- Generate after approval: `pipeline/generated/local-pages/*.json`
- Modify: relevant route, job and launch tests only if required by the expanded manifest

- [ ] Run the dashboard detailed exporter for 365 days with the approved domain list; this is a read-only Google API call and requires user approval.
- [ ] Import the export and generate the ranked candidate artifact offline.
- [ ] Present candidate count, recommended IDs, raw GSC metrics, city evidence and planned Luna call count. Do not select hidden or unreported pages.
- [ ] **STOP GATE 2:** user approves or edits the exact local manifest.
- [ ] Add approved combinations to the local-page inventory, preserving the existing 16 entries.
- [ ] Run content dry-run and confirm only approved new local IDs are missing.
- [ ] After explicit approval, generate those local pages with Luna; no new Perplexity city/region/service calls.
- [ ] Validate content, municipal provenance, service sources, routes, canonicals and sitemap. Commit approved inventory and JSON artifacts.
- [ ] Run final `npm.cmd run qa`, confirm all tests/Astro/build/scanner pass without API calls, preview representative service/local/search flows, then use `superpowers:finishing-a-development-branch` for merge/push choice.
