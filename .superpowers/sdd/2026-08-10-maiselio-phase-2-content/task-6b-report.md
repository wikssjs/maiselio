# Task 6B report — deterministic CSV territory profiles

Date: 2026-08-10

## Outcome

The active pilot now creates exactly four Perplexity research jobs, one for each service, while preserving all 31 writing jobs. Region and city pages receive only their canonical Census 2021 profile. Local pages receive one matching service dossier plus the territory profile. Service pages receive one service dossier and no profile.

No network or paid API call was made. Ignored `pipeline/research/**` and `pipeline/logs/**` production outputs were not edited or deleted.

## RED evidence

The first focused run was:

```text
npm.cmd test -- tests/pipeline-jobs.test.ts tests/pipeline-writing.test.ts tests/pipeline-all.test.ts tests/generated-content.test.ts tests/scan-dist.test.ts
```

It exited 1 with 23 expected failures across five files. The failures demonstrated the missing behavior:

- research inventory still returned 15 instead of the literal four service IDs;
- territory config still carried Perplexity geography/guidance fields;
- region/city validation still required two linked sources and rejected `dataProvenance`;
- `OpenAIWriter` still expected positional dossier/profile arguments;
- the writing runner still loaded region/city dossiers and two dossiers for local pages;
- dry-run/orchestration still reported 15/31;
- Astro's generated-page schema rejected the provenance object;
- the scanner required links on region/city pages and did not require plain Census provenance.

## GREEN implementation

### Research and configuration

- `buildResearchJobs()` returns the four exact `service:*` jobs only.
- Territory config is now strict display identity (`slug`, `name`) and contains no active research guidance, accepted/excluded geography or territorial scope rule.
- Research prompt/client/runner no longer resolve or validate territory-specific Perplexity guidance.
- Existing dossier source grounding, deep URL, primary-source and identity protections remain active for service research.

### Writing context and validation

- Replaced ambiguous positional arguments with `WritingContext { dossiers, municipalProfile? }`.
- Dependency resolution is now service = one service dossier; region/city = zero dossiers; local = one service dossier.
- Missing local service dossier fails before the writer call.
- Region/city/local jobs receive the matching committed municipal profile; service jobs do not.
- Added strict `dataProvenance { label, censusYear: 2021 }` to the generated contract. It is absent for service pages and required on territorial generated pages.
- Region/city accept zero linked sources. Service/local require at least two distinct sources, and `OpenAIWriter` still requires each returned URL to occur exactly in the supplied service dossier.
- Writer prompts explicitly state that no territorial Perplexity dossier exists and distinguish CSV provenance from linked dossier sources.

### Rendering, orchestration and scanner

- `SourceList.astro` renders `Statistics Canada Census 2021` as plain, discreet provenance text with no anchor while preserving linked official sources.
- Generated-content fallback remains unchanged when JSON is absent.
- Dry-run fixtures now emit zero links + provenance for region/city and links + provenance for local pages.
- `runAll` and writer wrappers use the explicit context and only four research manifest jobs are active; stale manifest keys are inert.
- Scanner requires plain Census provenance for generated region/city pages and two distinct real HTTPS links for generated service/local pages. Canonical, CTA, word-band and artifact checks remain unchanged.

### Windows deterministic CLI execution

The exact `npm.cmd run content:dry-run` command initially failed before application code in `node:os.userInfo()` with `uv_os_get_passwd ... ENOMEM`. The repository's existing `tsx-windows-user-shim.cjs` bypassed that failing OS lookup and produced 4/31. The same established shim is now used by every pipeline `tsx` package script, so the documented command itself is deterministic on this Windows environment.

## Decisions

- CSV provenance is a first-class non-URL object; no generic Statistics Canada homepage is fabricated.
- Local generated pages also carry CSV provenance because their prompt consumes a municipal profile, while their publication gate remains the stricter two-dossier-link rule.
- Obsolete territorial research tests were removed rather than retaining a dead active-path contract. Service research quality tests remain.
- Real ignored research and manifest files were deliberately left untouched.
- The implementation plan and design spec explicitly supersede all earlier 15-dossier instructions with the approved 4-service-dossier / 11-profile matrix.

## Verification evidence

```text
npm.cmd run content:dry-run
Research: 4 completed, 0 skipped, 0 failed
Writing: 31 completed, 0 skipped, 0 failed

npm.cmd test
Test Files  16 passed (16)
Tests       188 passed (188)

npx.cmd tsc --noEmit
exit 0

$env:XDG_CONFIG_HOME=(Join-Path (Get-Location) '.wrangler'); npm.cmd run qa
Test Files  16 passed (16)
Tests       188 passed (188)
Astro       0 errors, 0 warnings, 1 hint
Scanner     38 HTML pages, 0 errors
```

The remaining Zod `.datetime()` deprecation hint predates Task 6B and is already recorded in the SDD ledger. Final fresh verification and review results are recorded below before task completion.

## Auto-review

The independent review of `4387acb..f1b65fc` found one Critical, one Important and two Minor issues:

- Critical: a single strict OpenAI schema exposed optional `dataProvenance`, which violates the provider requirement that every strict object property be required.
- Important: dossier URL grounding lived only in `OpenAIWriter`, so injected clients, dry-run and completed-page resume did not share the invariant.
- Minor: the scanner accepted the Census phrase outside the provenance marker, and a synthetic CLI failure summary still totalled 15 research jobs.

All four findings were reproduced with six focused RED failures. Commit `951e3e1` fixes them by building a complete strict schema per page kind, centralizing dossier URL grounding before persistence and during resume, correcting the committed fixture, validating the marker's own text and using a 3+1 research failure summary. The focused review suite passed 54/54 before full verification.

The follow-up review of `f1b65fc..951e3e1` found no Critical or Important issue and one Minor issue: the scanner's provenance marker search could match a class name instead of the exact attribute. A focused RED test reproduced the false positive; commit `dc474dc` now parses the opening tag and requires the exact `data-content-provenance` attribute. The scanner suite passed 17/17, then the final independent reviewer reported no Critical, Important or Minor issue and marked the branch ready to merge.
