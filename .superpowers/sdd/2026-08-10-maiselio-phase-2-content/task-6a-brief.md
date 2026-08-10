### Task 6A: Integrate canonical municipal CSV profiles before paid content generation

**Goal:** Make `MUN_2021_enrichi.csv` the deterministic source for municipal and regional population/housing facts, pass those profiles to GPT, and prevent Perplexity territory research from duplicating those fields.

**Canonical source:** `C:\Users\bellj\OneDrive\Desktop\Programmatic seo\Empire-PSEO\MUN_2021_enrichi.csv`, UTF-8-SIG, 1,259 data rows.

**Pilot scope:** Cities `montreal`, `quebec`, `laval`, `gatineau`, `longueuil`, `saint-jerome`; regions `montreal-region`, `monteregie`, `capitale-nationale`, `laurentides`, `outaouais`.

**Files:**
- Create: `pipeline/domain/municipal-data.ts`
- Create: `pipeline/scripts/import-municipal-data.ts`
- Create: `pipeline/data/municipal-profiles.json`
- Create: `tests/pipeline-municipal-data.test.ts`
- Modify: `pipeline/domain/schema.ts`
- Modify: `pipeline/prompts/research.ts`
- Modify: `pipeline/prompts/writing.ts`
- Modify: `pipeline/clients/openai.ts`
- Modify: `pipeline/scripts/write-content.ts`
- Modify: `pipeline/README.md`
- Modify: `package.json`

**Contracts:**
- `MunicipalProfile` includes `slug`, `name`, `kind`, `censusYear: 2021`, `population`, `densityPerKm2`, `areaKm2`, `ownerHouseholds`, `ownerHouseholdPercent`, `singleDetachedPercent`, `pre1981HousingPercent`, `medianHouseholdIncome`, `medianDwellingValue`, `externalCommutePercent`, and provenance label.
- Missing numeric CSV cells become `null`, never zero.
- `loadCanonicalMunicipalCsv(path): MunicipalityRow[]` supports UTF-8-SIG and validates required headers/numbers.
- `buildPilotMunicipalProfiles(rows): MunicipalProfile[]` returns exactly 11 profiles in stable slug order.
- `getMunicipalProfile(slug): MunicipalProfile | undefined` loads committed JSON for writing.

**Region mapping:**
- `Montréal (06)` → `montreal-region`
- `Montérégie (16)` → `monteregie`
- `Capitale-Nationale (03)` → `capitale-nationale`
- `Laurentides (15)` → `laurentides`
- `Outaouais (07)` → `outaouais`

**Regional aggregation:**
- group rows by `region-key|slug` before aggregating: preserve every value-distinct municipal fragment sharing that identity, but remove byte/value-identical duplicate rows so an exact copy contributes only once;
- population, owner households and area: sum;
- density: total population / total area;
- inferred households for a row: owner households / (owner percent / 100), only when both positive;
- owner percent: total owners / total inferred households × 100;
- detached %, pre-1981 %, median dwelling value: inferred-household-weighted mean;
- median household income and external commute %: population-weighted mean;
- round counts to integers, density/percentages to one decimal, currency to nearest dollar;
- never average medians without the stated weights; document that regional medians are weighted indicators, not official regional medians.

**TDD requirements:**
1. RED test loads a BOM CSV fixture and validates the six city slugs.
2. RED test verifies the exact Montréal city values from the canonical CSV: population `1762949`, density `4833.5`, owner households `297340`, owner percent `36.4`.
3. RED unit fixture verifies every regional formula, null handling and deduplication. A canonical-like Hemmingford regression must preserve its two value-distinct township/village fragments while removing an exact duplicate copy.
4. RED test verifies exact 11-profile output and explicit Montréal city/region alias separation.
5. RED test proves writing prompt receives the matching profile for city/region/local jobs and labels all values as 2021.
6. RED test proves service-only pages receive no municipal profile.
7. RED prompt test proves region/city Perplexity research explicitly excludes population, income, ownership, dwelling value, housing age/type already supplied by CSV.
8. RED test proves `npm run content:municipal-data` writes atomically and does not modify the canonical CSV.
9. RED production-integration test reads the real 1,259-row canonical CSV, verifies Montréal's exact values, executes the real CLI path with a temporary injected output, and proves the canonical source SHA-256 is unchanged.

**Implementation constraints:**
- Do not copy or commit the full 1,259-row CSV into Maiselio.
- Commit only the normalized 11-profile JSON plus the importer.
- The importer resolves the Empire-PSEO root safely and refuses sources outside that root.
- No API/network call.
- GPT receives the profile as a separate `municipalProfile` object in its input prompt; do not turn numbers into prose before GPT.
- A local page uses its territory profile. A city/region page uses its own profile. A service page receives `undefined`.
- Keep existing writer interfaces backward-compatible where tests inject writers; add an optional municipal profile argument or a context object with a compatibility adapter.
- Keep factual dossier sources separate from CSV provenance. The CSV provenance must render later as Statistics Canada Census 2021, but it must not be invented as a URL until an exact canonical source URL is configured.

**Verification:**
- `npm.cmd test -- tests/pipeline-municipal-data.test.ts tests/pipeline-writing.test.ts tests/pipeline-research.test.ts`
- `npm.cmd test`
- `npx.cmd tsc --noEmit`
- `npm.cmd run content:municipal-data`
- rerun the targeted tests after generating the committed 11-profile JSON.
- Commit all Task 6A code and normalized data; report RED/GREEN evidence and exact aggregate counts.
