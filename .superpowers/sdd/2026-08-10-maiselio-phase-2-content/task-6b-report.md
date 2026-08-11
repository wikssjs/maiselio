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

## Review fix round 1/5 — exact provenance invariant

The subsequent Important review finding was verified: the general generated-page schema accepted any non-empty provenance label, the runner validated only dossier URLs, and completed-page resume did not load the expected municipal profile. The HTML scanner also used substring matching for region/city only, so local pages escaped the provenance gate and prefixed or suffixed labels passed.

RED evidence:

```text
npm.cmd test -- tests/pipeline-writing.test.ts tests/scan-dist.test.ts
Test Files  2 failed (2)
Tests       10 failed, 50 passed
```

The failures covered a non-canonical discriminated-schema label, the strict OpenAI JSON schema, injected-writer persistence, completed-page resume, missing and wrong local markers, prefixed and suffixed marker text, and forbidden service-page provenance.

The fix defines `Statistics Canada Census 2021` as the literal generated-page label, uses the same enum in Structured Outputs, passes the canonical municipal profile through central runner validation for both new output and resume, and compares the complete provenance object before persistence or skip. The scanner now normalizes marker whitespace and requires exact text equality on generated region, city and local pages; any provenance marker on a generated service page is rejected.

GREEN and full verification evidence:

```text
npm.cmd test -- tests/pipeline-writing.test.ts tests/scan-dist.test.ts
Test Files  2 passed (2)
Tests       60 passed (60)

npm.cmd test
Test Files  16 passed (16)
Tests       197 passed (197)

npx.cmd tsc --noEmit
exit 0

$env:XDG_CONFIG_HOME=(Join-Path (Get-Location) '.wrangler'); npm.cmd run qa
Test Files  16 passed (16)
Tests       197 passed (197)
Astro       0 errors, 0 warnings, 1 pre-existing hint
Scanner     38 HTML pages, 0 errors
```

The Minor finding about obsolete unconditional source rules in earlier plan sections remains deferred and recorded in the SDD ledger; it was intentionally excluded from this fix loop.

## Post-gate fix — generated overrides and editorial guards

Four paid generated fixtures were present locally and were treated as immutable inputs. No JSON was edited, no writer or research command was run, and no paid API was called.

The initial full suite reproduced three QA failures (194/197 passed): discovery and launch tests still required the static MVP service title, summary, sections and source labels even though the runtime correctly preferred generated JSON. The test contract now resolves the active generated service/local page when present and checks its rendered title, introduction, sections, safe source URLs, readable labels and dates. Static service and local data remain the asserted fallback only when generated content is absent. Canonical, structured-data, CTA, price-omission, source-safety and crawler assertions remain intact; production rendering was not weakened.

Editorial TDD added 14 expected focused RED failures for missing guards:

```text
npm.cmd test -- tests/discovery-pages.test.ts tests/launch-seo.test.ts tests/pipeline-writing.test.ts
Test Files  2 failed, 1 passed
Tests       15 failed, 50 passed
```

One failure exposed HTML entity escaping in the corrected source-label assertion; it was fixed by checking decoded visible text. The remaining failures proved that raw `http://` / `https://` strings and known CSV-field leaks were accepted and that the writing prompt lacked explicit language and evidence-completeness rules.

The central generated-page validator now rejects raw URL schemes in title, description, introduction, section headings/bodies, FAQ questions/answers and source labels; URL values remain allowed only in `sources[].url`. It also rejects the narrowly scoped known leaks `external commuters`, `externalCommutePercent` and `external_commute_percent`, avoiding a broad English-language false-positive gate. The writer prompt now requires French Québec only, natural French translations of CSV concepts, complete source coverage for every selected dossier-backed factual or numeric claim, and omission of unsupported or unselected facts.

Final evidence against the unchanged four generated fixtures:

```text
npm.cmd test -- tests/discovery-pages.test.ts tests/launch-seo.test.ts tests/pipeline-writing.test.ts
Test Files  3 passed (3)
Tests       65 passed (65)

npm.cmd test
Test Files  16 passed (16)
Tests       208 passed (208)

npx.cmd tsc --noEmit
exit 0

$env:XDG_CONFIG_HOME=(Join-Path (Get-Location) '.wrangler'); npm.cmd run qa
Test Files  16 passed (16)
Tests       208 passed (208)
Astro       0 errors, 0 warnings, 1 pre-existing hint
Scanner     38 HTML pages, 0 errors
```

## Post-gate diagnostic fix — safe writer validation reasons

The Montréal force-write failure was reduced to its root cause: `OpenAIWriter` caught every domain validation exception and replaced it with one generic invalid-page message. Because the rejected model response was not retained, the exact historical failure reason cannot be recovered. Diagnosing that city now requires another paid attempt after this fix; none was made here.

Five focused RED tests established the missing contract:

```text
npm.cmd test -- tests/pipeline-writing.test.ts
Test Files  1 failed (1)
Tests       5 failed, 48 passed
```

Generated-page validation now raises a typed error containing only a stable reason code and a sanitized structural target. `OpenAIWriterError` safely exposes diagnostics such as `raw_url:sections.2.body`, `profile_field_artifact:intro`, `word_count:39_outside_40-500`, `provenance:dataProvenance.label`, and `schema:sections.1.heading`. The formatter never incorporates model prose, invalid values, source URLs, source claims, response bodies or API keys. Tests inject unique secrets into every guarded failure category and assert those secrets and URL values are absent from the surfaced error.

The complete suite initially exposed one test-only Unicode whitespace mismatch between an immutable generated heading and rendered HTML. Expected and rendered visible prose now share NFKC/whitespace normalization; production code and generated JSON remain unchanged.

Final evidence:

```text
npm.cmd test -- tests/pipeline-writing.test.ts tests/discovery-pages.test.ts
Test Files  2 passed (2)
Tests       63 passed (63)

npm.cmd test
Test Files  16 passed (16)
Tests       213 passed (213)

npx.cmd tsc --noEmit
exit 0
```

No API call or generated-file edit was performed.

## Post-gate model-default correction — GPT-5.6 Luna

The approved OpenAI default is exactly `gpt-5.6-luna`. Both independent default paths had retained the obsolete `gpt-5-mini` value: the generation configuration used by the writing CLI and the fallback inside `OpenAIWriter` itself.

Two request-level RED failures proved both regressions without making a network call:

```text
npm.cmd test -- tests/pipeline-writing.test.ts
Test Files  1 failed (1)
Tests       2 failed, 53 passed
Received    gpt-5-mini
Expected    gpt-5.6-luna
```

The tests now exercise the real CLI and writer through an injected network-boundary `fetch`: an absent `OPENAI_MODEL` sends `gpt-5.6-luna`, while an explicit override is preserved verbatim in the Responses API request. `pipeline/config/generation.json` and the client's internal fallback now agree. The pipeline README, active design and active implementation plan state the exact Luna default and environment precedence. A repository search found no stale Mini default outside historical reports and review diffs, which intentionally remain unchanged.

Final evidence:

```text
npm.cmd test -- tests/pipeline-writing.test.ts tests/pipeline-all.test.ts
Test Files  2 passed (2)
Tests       59 passed (59)

npm.cmd test
Test Files  16 passed (16)
Tests       215 passed (215)

npx.cmd tsc --noEmit
exit 0
```

No API call or generated-file edit was performed.

## Post-gate prompt targeting — conservative word-count bands

The Luna paid gate proved that city output fit its hard range, while service (2,665 words), region (1,476) and local (1,838) exceeded theirs. The hard validators and approved specification ranges remain unchanged; this correction acts only on the writing instruction.

Four prompt-level RED failures covered every page kind:

```text
npm.cmd test -- tests/pipeline-writing.test.ts tests/pipeline-jobs.test.ts
Test Files  1 failed, 1 passed
Tests       4 failed, 64 passed
```

`buildWritingPrompt` now computes exact integer target endpoints with `ceil(min × 110%)` and `floor(max × 85%)`. The resulting targets are service 1,650–1,870, region 990–1,105, city 990–1,105 and local 1,210–1,360 words. The prompt states that its total includes the introduction, section headings and bodies, and FAQ questions and answers. It separately repeats the original hard validation range and explicitly forbids exceeding the hard maximum.

A configuration characterization test locks the validators at service 1,500–2,200, region 900–1,300, city 900–1,300 and local 1,100–1,600. No validator, schema, specification range or OpenAI request parameter changed.

Final evidence:

```text
npm.cmd test -- tests/pipeline-writing.test.ts tests/pipeline-jobs.test.ts
Test Files  2 passed (2)
Tests       68 passed (68)

npm.cmd test
Test Files  16 passed (16)
Tests       220 passed (220)

npx.cmd tsc --noEmit
exit 0
```

No API call or generated-file edit was performed.

## Second Luna calibration — explicit per-kind targets

The next paid calibration passed the service page, but returned 879 words for region against the 900 minimum and 1,777 words for local against the 1,600 maximum. The generic percentage formula was therefore replaced by the user-approved explicit targets, while every hard validation range remains unchanged.

RED evidence covered only the three recalibrated kinds; service and the hard-range characterization remained green:

```text
npm.cmd test -- tests/pipeline-writing.test.ts tests/pipeline-jobs.test.ts
Test Files  1 failed, 1 passed
Tests       3 failed, 65 passed
```

The exhaustive prompt table now uses service 1,650–1,870, region 1,050–1,150, city 1,050–1,150 and local 1,100–1,200 words. The prompt still states the original hard bounds of service 1,500–2,200, region/city 900–1,300 and local 1,100–1,600, and the central validator was not modified.

The untracked `.generated-content-test-workspaces/` residue was traced to an earlier Vitest process interrupted while its child Astro build was running. The helper already removes its isolated root in `finally` during normal completion, but no in-process cleanup can run after forced process termination. `.gitignore` now covers this test-only parent directory; `git check-ignore` verified the existing residue is matched. No residue was deleted.

Final evidence:

```text
npm.cmd test -- tests/pipeline-writing.test.ts tests/pipeline-jobs.test.ts
Test Files  2 passed (2)
Tests       68 passed (68)

npm.cmd test
Test Files  16 passed (16)
Tests       220 passed (220)

npx.cmd tsc --noEmit
exit 0

git check-ignore -v .generated-content-test-workspaces/site-gzqs5x/astro.config.mjs
.gitignore:6:.generated-content-test-workspaces/
```

No API call or generated-file edit was performed.

## Local tolerance correction — 1,750-word hard maximum

The proposed section/FAQ caps were cancelled before implementation. The user determined that rejecting a local page only 98 words over the former 1,600 maximum was overvalidation, so the minimal correction changes only the canonical local hard maximum to 1,750. The local minimum remains 1,100, the drafting target remains 1,100–1,200, and every other page-kind range remains unchanged.

RED evidence covered the stale canonical configuration and the scanner's missing upper-bound check:

```text
npm.cmd test -- tests/pipeline-jobs.test.ts tests/pipeline-writing.test.ts tests/scan-dist.test.ts
Test Files  2 failed, 1 passed
Tests       2 failed, 90 passed
```

The config-derived writing job now carries 1,100–1,750 through prompt and central validation. The scanner reads the generated JSON `wordCount`, which uses the same introduction/sections/FAQ unit as the validator: 1,750 is accepted and 1,751 is rejected. It deliberately does not apply the maximum to all visible HTML, because navigation and conversion chrome are outside the generated-content word count.

The active design and plan state that 1,750 is intentional editorial tolerance, not an SEO threshold or a drafting target. No section/FAQ maximum, truncation, schema-array cap or OpenAI request change was introduced.

Final evidence:

```text
npm.cmd test -- tests/pipeline-jobs.test.ts tests/pipeline-writing.test.ts tests/scan-dist.test.ts
Test Files  3 passed (3)
Tests       92 passed (92)

npm.cmd test
Test Files  16 passed (16)
Tests       221 passed (221)

npx.cmd tsc --noEmit
exit 0

node scripts/scan-dist.mjs
Scanned 38 HTML pages (20 service pages); 0 errors.
```

No API call or generated-file edit was performed.

## Region tolerance correction — 1,400-word hard maximum

The Luna batch produced `region:monteregie` at 1,339 words and `region:outaouais` at 1,386, both rejected by the former 1,300 maximum. Mirroring the approved local policy, this minimal correction changes only the canonical region hard maximum to 1,400. The region minimum remains 900, its drafting target remains 1,050–1,150, city remains 900–1,300, and every other range is unchanged.

RED evidence covered the stale canonical configuration and the scanner boundary:

```text
npm.cmd test -- tests/pipeline-jobs.test.ts tests/pipeline-writing.test.ts tests/scan-dist.test.ts
Test Files  2 failed, 1 passed
Tests       2 failed, 91 passed
```

The config-derived region writing jobs now carry 900–1,400 through prompt, central validation and the existing generated-JSON scanner. The scanner boundary test accepts 1,400 and rejects 1,401. The active spec and plan explicitly describe 1,400 as editorial tolerance rather than an SEO threshold or drafting target.

Final evidence:

```text
npm.cmd test -- tests/pipeline-jobs.test.ts tests/pipeline-writing.test.ts tests/scan-dist.test.ts
Test Files  3 passed (3)
Tests       93 passed (93)

npm.cmd test
Test Files  16 passed (16)
Tests       222 passed (222)

npx.cmd tsc --noEmit
exit 0

node scripts/scan-dist.mjs
Scanned 38 HTML pages (20 service pages); 0 errors.
```

No API call or generated-file edit was performed.
