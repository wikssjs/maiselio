# Maiselio Phase 2 Content Pilot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a resumable Perplexity → GPT pipeline that produces sourced, structured content for the 31 existing Maiselio pages without making API calls during the Astro build.

**Architecture (Task 6B amendment):** Perplexity creates exactly 4 reusable service dossiers. The 5 regions and 6 cities use deterministic Census 2021 CSV profiles. GPT receives service dossier only for service pages, profile only for region/city pages, and service dossier + matching profile for local pages, producing 31 validated documents. This amendment supersedes every earlier 15-dossier or territorial-Perplexity instruction in this plan. JSON files are written atomically, tracked by a three-state manifest, and loaded by Astro through a small content repository that preserves the current MVP content as a fallback.

**Tech Stack:** Node.js 22, TypeScript, native `fetch`, Zod, Vitest, Astro, JSON files, Perplexity API, OpenAI Responses API.

## Global Constraints

- Pilot scope is exactly 4 services, 5 regions, 6 cities and 16 service × territory pages.
- Produce exactly 4 reusable Perplexity service dossiers and 31 distinct GPT documents from 11 versioned CSV profiles.
- Perplexity concurrency defaults to 8; GPT concurrency defaults to 300; both are configurable. OpenAI writing defaults to `gpt-5.6-luna`, with `OPENAI_MODEL` taking precedence when set.
- Region pages keep a hard validation range of 900–1,400 words. The 1,400 upper bound is intentional editorial tolerance, not an SEO threshold or drafting target.
- Local pages keep a hard validation range of 1,100–1,750 words. The 1,750 upper bound is intentional editorial tolerance, not an SEO threshold or drafting target.
- No API request may occur during `astro check`, `astro build` or page rendering.
- API keys come only from `PERPLEXITY_API_KEY` and `OPENAI_API_KEY`; they are never written to Git, JSON output or logs.
- A missing fact must be omitted or phrased generally, never invented.
- Sources must retain exact URL, label, publication date when available and consultation date.
- Validation is limited to schema, required fields, minimum useful length, source presence, correct page identity and visible-artifact rejection.
- No automatic critique or rewrite loop.
- Existing completed outputs are skipped unless `--force` targets them.
- All writes use temporary files followed by atomic rename.

---

## File Structure

New files are grouped by responsibility:

- `pipeline/config/*.json`: pilot inventory and concurrency/model settings without secrets.
- `pipeline/prompts/*.ts`: versioned research and writing instructions.
- `pipeline/domain/*.ts`: schemas, job construction, manifest and bounded concurrency.
- `pipeline/clients/*.ts`: thin Perplexity and OpenAI HTTP adapters.
- `pipeline/scripts/*.ts`: CLI entrypoints for research, writing and the complete run.
- `pipeline/research/**`: ignored factual outputs.
- `pipeline/generated/**`: generated page documents consumed by Astro and committed only after human approval.
- `src/domain/generated-content.ts`: read-only merge between generated documents and current content.
- `tests/pipeline-*.test.ts`: deterministic tests using injected fake clients; no live API requests.

---

### Task 1: Define pilot contracts, inventory and deterministic jobs

**Files:**
- Create: `pipeline/domain/schema.ts`
- Create: `pipeline/domain/jobs.ts`
- Create: `pipeline/config/generation.json`
- Create: `pipeline/config/services.json`
- Create: `pipeline/config/territories.json`
- Create: `tests/pipeline-jobs.test.ts`
- Modify: `.gitignore`

**Interfaces:**
- Produces: `Fact`, `Dossier`, `GeneratedPage`, `Manifest`, `ResearchJob`, `WritingJob` Zod schemas and inferred types.
- Produces: `buildResearchJobs(config): ResearchJob[]` and `buildWritingJobs(config, localPages): WritingJob[]`.
- Consumes: the exact four service slugs and eleven territory slugs already present in `src/content/*.json`.

- [ ] **Step 1: Write failing inventory and job tests**

```ts
import { describe, expect, it } from 'vitest';
import { buildResearchJobs, buildWritingJobs } from '../pipeline/domain/jobs';
import config from '../pipeline/config/generation.json';
import localPages from '../src/content/local-pages.json';

describe('pilot jobs', () => {
  it('builds 4 reusable service research jobs', () => {
    const jobs = buildResearchJobs(config);
    expect(jobs).toHaveLength(4);
    expect(new Set(jobs.map((job) => job.id)).size).toBe(4);
  });

  it('builds exactly 31 writing jobs', () => {
    const jobs = buildWritingJobs(config, localPages);
    expect(jobs.filter((job) => job.kind === 'service')).toHaveLength(4);
    expect(jobs.filter((job) => job.kind === 'region')).toHaveLength(5);
    expect(jobs.filter((job) => job.kind === 'city')).toHaveLength(6);
    expect(jobs.filter((job) => job.kind === 'local')).toHaveLength(16);
    expect(new Set(jobs.map((job) => job.id)).size).toBe(31);
  });
});
```

- [ ] **Step 2: Run the test and verify RED**

Run: `npm.cmd test -- tests/pipeline-jobs.test.ts`

Expected: FAIL because `pipeline/domain/jobs.ts` does not exist.

- [ ] **Step 3: Add strict contracts and inventory**

Define these stable shapes in `pipeline/domain/schema.ts`:

```ts
export const factSchema = z.object({
  statement: z.string().min(20),
  sourceLabel: z.string().min(2),
  sourceUrl: z.url(),
  publishedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  consultedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scope: z.string().min(2),
}).strict();

export const dossierSchema = z.object({
  id: z.string().min(2),
  kind: z.enum(['service', 'region', 'city']),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  facts: z.array(factSchema).min(4),
}).strict();

export const manifestEntrySchema = z.object({
  status: z.enum(['pending', 'completed', 'failed']),
  updatedAt: z.string().datetime(),
  error: z.string().optional(),
}).strict();
```

Define `GeneratedPage` with `id`, `kind`, `service`, nullable `territory`, `title`, `description`, `intro`, at least four `{ heading, body }` sections, at least three FAQ entries and at least two sources. Add `wordCount` as a computed validation input, not model-authored prose.

Set `generation.json` to `perplexityConcurrency: 8`, `openaiConcurrency: 300`, `gpt-5.6-luna` as the OpenAI default, model names read from environment overrides with non-secret config defaults, and exact word ranges from the spec. Put only the approved slugs into the two inventory JSON files.

- [ ] **Step 4: Ignore transient pipeline state**

Add:

```gitignore
pipeline/research/
pipeline/logs/
pipeline/generated/.tmp/
```

Do not ignore `pipeline/generated/**/*.json`; approved generated content must be deployable.

- [ ] **Step 5: Run tests and commit**

Run: `npm.cmd test -- tests/pipeline-jobs.test.ts tests/content-schema.test.ts`

Expected: PASS with 4 service research and 31 writing jobs.

```bash
git add .gitignore pipeline tests/pipeline-jobs.test.ts
git commit -m "feat(maiselio): define phase 2 content jobs"
```

---

### Task 2: Implement atomic manifest and bounded execution

**Files:**
- Create: `pipeline/domain/files.ts`
- Create: `pipeline/domain/manifest.ts`
- Create: `pipeline/domain/pool.ts`
- Create: `tests/pipeline-runtime.test.ts`

**Interfaces:**
- Produces: `writeJsonAtomic(path, value): Promise<void>`.
- Produces: `ManifestStore.open(path)`, `get(id)`, `set(id, entry)`.
- Produces: `runPool<T>(items, concurrency, worker): Promise<SettledJob<T>[]>`.
- Consumes: manifest types from Task 1.

- [ ] **Step 1: Write failing runtime tests**

```ts
it('never exceeds configured concurrency', async () => {
  let active = 0;
  let peak = 0;
  await runPool([1, 2, 3, 4], 2, async (value) => {
    active += 1;
    peak = Math.max(peak, active);
    await Promise.resolve();
    active -= 1;
    return value;
  });
  expect(peak).toBe(2);
});

it('preserves completed jobs when reopened', async () => {
  const store = await ManifestStore.open(manifestPath);
  await store.set('service:toiture', { status: 'completed', updatedAt: new Date().toISOString() });
  expect((await ManifestStore.open(manifestPath)).get('service:toiture')?.status).toBe('completed');
});
```

Also assert that one rejected worker produces `failed` without cancelling sibling jobs and that no `.tmp` file remains after a successful write.

- [ ] **Step 2: Run the test and verify RED**

Run: `npm.cmd test -- tests/pipeline-runtime.test.ts`

Expected: FAIL on missing modules.

- [ ] **Step 3: Implement the smallest runtime**

Use `mkdir`, a UUID-suffixed temporary filename, `writeFile` and `rename` in `writeJsonAtomic`. Implement a simple shared-index worker pool. Reject concurrency values below 1. `ManifestStore.set()` writes the complete manifest atomically after each state change.

- [ ] **Step 4: Run tests and commit**

Run: `npm.cmd test -- tests/pipeline-runtime.test.ts`

Expected: PASS.

```bash
git add pipeline/domain tests/pipeline-runtime.test.ts
git commit -m "feat(maiselio): add resumable content runtime"
```

---

### Task 3: Build sourced Perplexity research stage

**Files:**
- Create: `pipeline/prompts/research.ts`
- Create: `pipeline/clients/perplexity.ts`
- Create: `pipeline/scripts/research.ts`
- Create: `tests/pipeline-research.test.ts`

**Interfaces:**
- Produces: `PerplexityClient.research(job, signal?): Promise<Dossier>`.
- Produces: `runResearch({ jobs, client, concurrency, force }): Promise<RunSummary>`.
- Consumes: `ResearchJob`, `dossierSchema`, `ManifestStore`, `runPool` and `writeJsonAtomic`.

- [ ] **Step 1: Write failing injected-client tests**

```ts
it('writes a validated dossier and marks it completed', async () => {
  const client = { research: vi.fn().mockResolvedValue(validDossier) };
  const summary = await runResearch({ jobs: [job], client, concurrency: 1, force: false, roots });
  expect(summary).toEqual({ completed: 1, skipped: 0, failed: 0 });
  expect(dossierSchema.parse(JSON.parse(await readFile(output, 'utf8')))).toEqual(validDossier);
});

it('skips a completed valid dossier without calling the API', async () => {
  const client = { research: vi.fn() };
  const summary = await runResearch({ jobs: [job], client, concurrency: 1, force: false, roots });
  expect(summary.skipped).toBe(1);
  expect(client.research).not.toHaveBeenCalled();
});
```

Add tests for invalid JSON, a dossier with fewer than four facts, a failed request, and absence of the API key from logged errors.

- [ ] **Step 2: Run the test and verify RED**

Run: `npm.cmd test -- tests/pipeline-research.test.ts`

Expected: FAIL on missing research modules.

- [ ] **Step 3: Implement prompt and HTTP adapter**

The prompt must demand JSON only, prioritize Québec/Canada/municipal primary sources, forbid unsupported claims, and require one source object per fact. The client uses injected `fetch`, sends the configured model, parses the returned JSON and validates it with `dossierSchema` before returning.

Never persist raw headers or request objects. Error text may include HTTP status and job ID, never credentials or full response headers.

- [ ] **Step 4: Implement CLI and resume behavior**

Support:

```text
npm run content:research
npm run content:research -- --id service:toiture
npm run content:research -- --id service:toiture --force
```

An unknown ID exits non-zero before any API request. A missing `PERPLEXITY_API_KEY` exits with one direct setup message.

- [ ] **Step 5: Run tests and commit**

Run: `npm.cmd test -- tests/pipeline-research.test.ts tests/pipeline-runtime.test.ts`

Expected: PASS without network access.

```bash
git add pipeline tests/pipeline-research.test.ts package.json
git commit -m "feat(maiselio): add sourced Perplexity research"
```

---

### Task 4: Build GPT structured writing stage

**Files:**
- Create: `pipeline/prompts/writing.ts`
- Create: `pipeline/clients/openai.ts`
- Create: `pipeline/domain/validate-page.ts`
- Create: `pipeline/scripts/write-content.ts`
- Create: `tests/pipeline-writing.test.ts`

**Interfaces:**
- Produces: `OpenAIWriter.write(job, { dossiers, municipalProfile }, signal?): Promise<GeneratedPage>`.
- Produces: `validateGeneratedPage(page, job, limits): GeneratedPage`.
- Produces: `runWriting({ jobs, writer, concurrency, force }): Promise<RunSummary>`.
- Consumes: the exact service dossier when required, the matching CSV profile when required, and writing jobs from Task 1.

- [ ] **Step 1: Write failing validation tests**

```ts
it('rejects content for the wrong territory', () => {
  expect(() => validateGeneratedPage({ ...validPage, territory: 'quebec' }, montrealJob, limits))
    .toThrow(/territory/i);
});

it('rejects visible pipeline artifacts', () => {
  expect(() => validateGeneratedPage({ ...validPage, intro: 'source_ids:[abc]' }, job, limits))
    .toThrow(/artifact/i);
});

it('rejects thin content', () => {
  expect(() => validateGeneratedPage({ ...validPage, sections: shortSections }, job, limits))
    .toThrow(/word count/i);
});
```

Also reject `checklist:[]`, bare source hashes, empty arrays rendered as prose, fewer than two sources, duplicate section headings and duplicate title+intro signatures across the batch.

- [ ] **Step 2: Run the test and verify RED**

Run: `npm.cmd test -- tests/pipeline-writing.test.ts`

Expected: FAIL on missing modules.

- [ ] **Step 3: Implement grounded prompt and Responses API adapter**

The system instructions must say: use only supplied dossiers and municipal data for factual claims; never invent prices, programs, rules or local statistics; output the exact JSON schema; write Québec French; do not expose internal source IDs; do not mention being an AI.

Use the OpenAI Responses API with structured JSON output. Keep the model configurable. Parse and validate the returned document before it reaches disk.

- [ ] **Step 4: Implement writing CLI and output layout**

Write documents to:

```text
pipeline/generated/services/<slug>.json
pipeline/generated/regions/<slug>.json
pipeline/generated/cities/<slug>.json
pipeline/generated/local-pages/<service>--<territory>.json
```

Support `--id` and `--force` exactly as the research CLI does. A missing dossier marks the writing job failed without calling OpenAI.

- [ ] **Step 5: Run tests and commit**

Run: `npm.cmd test -- tests/pipeline-writing.test.ts tests/pipeline-jobs.test.ts`

Expected: PASS without network access.

```bash
git add pipeline tests/pipeline-writing.test.ts package.json
git commit -m "feat(maiselio): add grounded GPT content writing"
```

---

### Task 5: Load generated content into the existing Astro pages

**Files:**
- Create: `src/domain/generated-content.ts`
- Create: `tests/generated-content.test.ts`
- Modify: `src/domain/content.ts`
- Modify: `src/domain/schema.ts`
- Modify: `src/pages/services/[service].astro`
- Modify: `src/pages/services/[service]/[territory].astro`
- Modify: `src/pages/regions/[region].astro`
- Modify: `src/pages/villes/[city].astro`
- Modify: `src/components/SourceList.astro`

**Interfaces:**
- Produces: `getGeneratedService(slug)`, `getGeneratedRegion(slug)`, `getGeneratedCity(slug)`, `getGeneratedLocalPage(service, territory)`.
- Consumes: validated JSON documents from `pipeline/generated/**`.
- Preserves: all current `getService`, `getTerritory` and `getLocalPages` behavior when no generated document exists.

- [ ] **Step 1: Add fixture-based failing loader tests**

```ts
it('prefers generated local content when present', () => {
  const page = repository.getGeneratedLocalPage('toiture', 'montreal');
  expect(page?.id).toBe('local:toiture:montreal');
});

it('returns undefined when generated content is absent', () => {
  expect(repository.getGeneratedLocalPage('toiture', 'longueuil')).toBeUndefined();
});
```

Add one render assertion that source labels and URLs appear while `source_ids`, `checklist:[]` and JSON brackets do not.

- [ ] **Step 2: Run the test and verify RED**

Run: `npm.cmd test -- tests/generated-content.test.ts`

Expected: FAIL because the repository does not exist.

- [ ] **Step 3: Implement build-time JSON loading with fallback**

Use Vite `import.meta.glob('../../pipeline/generated/**/*.json', { eager: true })` in one repository module. Parse every discovered document with the generated schema. Page templates choose generated fields when available and otherwise retain the current MVP fields.

Do not place `fetch`, API clients, environment secrets or manifest logic in `src/`.

- [ ] **Step 4: Render structured sections and sources**

Reuse the current components and design. Render headings, bodies, FAQ and source links from the document; do not introduce a new template or redesign. Keep sources visually discreet and external links safe.

- [ ] **Step 5: Run site tests and commit**

Run: `npm.cmd test -- tests/generated-content.test.ts tests/content-schema.test.ts tests/launch-seo.test.ts`

Run: `npm.cmd run build`

Expected: tests PASS; Astro reports 0 errors, 0 warnings and 0 hints.

```bash
git add src tests/generated-content.test.ts
git commit -m "feat(maiselio): render generated sourced content"
```

---

### Task 6: Add one-command orchestration and dry-run pilot proof

**Files:**
- Create: `pipeline/scripts/generate-all.ts`
- Create: `pipeline/fixtures/research/*.json`
- Create: `pipeline/fixtures/generated/*.json`
- Create: `tests/pipeline-all.test.ts`
- Create: `pipeline/README.md`
- Modify: `package.json`
- Modify: `scripts/scan-dist.mjs`

**Interfaces:**
- Produces: `runAll(options): Promise<{ research: RunSummary; writing: RunSummary }>`.
- Adds scripts: `content:research`, `content:write`, `content:all`, `content:dry-run`.
- Consumes: stages from Tasks 3 and 4.

- [ ] **Step 1: Write failing orchestration test**

```ts
it('runs research before writing and resumes completed work', async () => {
  const first = await runAll({ clients: fakeClients, roots, concurrency: { perplexity: 2, openai: 3 } });
  expect(first.research.completed).toBe(4);
  expect(first.writing.completed).toBe(31);

  const second = await runAll({ clients: failingIfCalledClients, roots, concurrency: { perplexity: 2, openai: 3 } });
  expect(second.research.skipped).toBe(4);
  expect(second.writing.skipped).toBe(31);
});
```

Also verify that the writing stage does not begin for a page whose required dossier failed.

- [ ] **Step 2: Run the test and verify RED**

Run: `npm.cmd test -- tests/pipeline-all.test.ts`

Expected: FAIL on missing orchestrator.

- [ ] **Step 3: Implement orchestration and dry-run mode**

`content:all` runs research then writing. `content:dry-run` uses committed fixtures and never reads API keys. Print only totals and failed job IDs:

```text
Research: 4 completed, 0 skipped, 0 failed
Writing: 31 completed, 0 skipped, 0 failed
```

- [ ] **Step 4: Extend final scan for generated pages**

For generated service/local content, scan for minimum visible words and at least two real source links. For generated city/region content, scan for minimum visible words and plain `Statistics Canada Census 2021` provenance. Keep existing canonical, CTA and forbidden-artifact checks unchanged.

- [ ] **Step 5: Document exact operator commands**

Document environment variables, dry run, one-item pilot, deletion/regeneration and complete pilot commands. Explicitly state that `content:all` can spend API credits and that `npm run build` cannot.

- [ ] **Step 6: Verify the full non-paid pipeline**

Run: `npm.cmd run content:dry-run`

Run: `npm.cmd test`

Run: `npm.cmd run qa`

Expected: dry run reports 4/31 completed; all tests pass; Astro has 0 diagnostics; the distribution scan reports 0 errors.

- [ ] **Step 7: Commit**

```bash
git add pipeline package.json scripts/scan-dist.mjs tests/pipeline-all.test.ts
git commit -m "feat(maiselio): complete phase 2 content pipeline"
```

---

### Task 7: Execute the paid four-page sample gate

**Files:**
- Generate: `pipeline/research/services/toiture.json`
- Generate: `pipeline/generated/services/toiture.json`
- Generate: `pipeline/generated/regions/montreal-region.json`
- Generate: `pipeline/generated/cities/montreal.json`
- Generate: `pipeline/generated/local-pages/toiture--montreal.json`
- Modify: generated JSON only if regeneration is explicitly chosen; never hand-edit factual claims.

**Interfaces:**
- Consumes: configured API keys and all previous tasks.
- Produces: four real, reviewable pages: one service, one region, one city and one service × territory.

- [ ] **Step 1: Confirm keys without printing them**

Run a command that reports only whether `PERPLEXITY_API_KEY` and `OPENAI_API_KEY` are present. Do not echo values.

- [ ] **Step 2: Generate the factual sample**

Run `content:research` for `service:toiture`. The region and city samples use their committed CSV profiles; the local sample combines the toiture dossier with the Montréal profile.

Expected: every dossier validates and exposes traceable URLs.

- [ ] **Step 3: Human factual checkpoint**

Inspect the service dossier for source relevance and unsupported claims, then inspect the Montréal city and region CSV profiles. Stop before GPT if an input is unacceptable.

- [ ] **Step 4: Generate one page of each type**

Run `content:write` for `service:toiture`, `region:montreal-region`, `city:montreal` and `local:toiture:montreal`.

Expected: each document fits its type, length band, sources and identity.

- [ ] **Step 5: Build and inspect the four pages**

Run: `npm.cmd run qa`

Open the four local routes and check readability, no technical artifacts, useful locality and discreet source display.

- [ ] **Step 6: Commit approved sample documents**

```bash
git add pipeline/generated
git commit -m "content(maiselio): add approved phase 2 samples"
```

Do not run the remaining 27 paid GPT jobs until the user approves these four pages.

---

### Task 8: Generate and verify the remaining pilot content

**Files:**
- Generate: remaining `pipeline/research/services/*.json` transient dossiers
- Generate: remaining `pipeline/generated/**/*.json` documents
- Modify: no application code unless a concrete integration defect is discovered.

**Interfaces:**
- Consumes: approved four-page gate and resumable pipeline.
- Produces: all 4 service dossiers and all 31 generated page documents.

- [ ] **Step 1: Complete research**

Run: `npm.cmd run content:research`

Expected summary: 4 total completed/skipped, 0 failed.

- [ ] **Step 2: Complete writing**

Run: `npm.cmd run content:write`

Expected summary: 31 total completed/skipped, 0 failed.

- [ ] **Step 3: Verify counts and uniqueness**

Run the pipeline validation command and assert 4 service, 5 region, 6 city and 16 local documents; 31 unique titles; 31 unique introduction signatures; correct word bands and source minimums.

- [ ] **Step 4: Perform final site QA once**

Run: `npm.cmd run qa`

Expected: all tests pass, Astro has 0 diagnostics, 38 HTML pages build, and the scanner reports 0 errors.

- [ ] **Step 5: Commit the approved pilot**

```bash
git add pipeline/generated
git commit -m "content(maiselio): publish phase 2 pilot content"
```

Do not begin the 35–40-service expansion or image generation in this plan.
