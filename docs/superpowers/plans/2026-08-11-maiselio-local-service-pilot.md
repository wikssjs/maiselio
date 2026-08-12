# Maiselio Local Service Pilot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate and validate one local Luna page for each of Maiselio's 35 services across five representative Québec cities.

**Architecture:** Keep the existing local writing and Astro rendering pipeline. Add a deterministic 35-pair pilot inventory, import Saint-Lin–Laurentides from the canonical municipal CSV, expose the pilot pairs to the existing writing job builder, then run the existing writer and QA once.

**Tech Stack:** Astro, TypeScript, Zod, Vitest, OpenAI GPT-5.6 Luna, canonical municipal CSV.

## Global Constraints

- Exactly 35 pilot pairs, one per approved service and seven per city.
- Cities: Montréal, Québec, Laval, Saint-Jérôme, Saint-Lin–Laurentides.
- No Perplexity call and no automatic regeneration loop.
- Preserve current uncommitted GSC changes.
- Use only canonical municipal values; Luna must not invent statistics.

---

### Task 1: Pilot inventory and municipal profile

**Files:**
- Create: `pipeline/config/local-pilot.json`
- Modify: `pipeline/domain/municipal-data.ts`
- Modify: `pipeline/config/territories.json`
- Modify: `src/content/territories.json`
- Test: `tests/pipeline-local-pilot.test.ts`

- [ ] Write failing tests for 35 unique services, seven pairs per city, valid territories, and Saint-Lin's canonical profile.
- [ ] Run the targeted test and observe the expected failure.
- [ ] Add the inventory and Saint-Lin profile support.
- [ ] Run the targeted test and confirm it passes.

### Task 2: Existing writer and route integration

**Files:**
- Modify: `pipeline/domain/jobs.ts`
- Modify: `src/domain/content.ts`
- Modify: `src/domain/local-routes.ts`
- Test: `tests/pipeline-local-pilot.test.ts`

- [ ] Add failing assertions for exact local job IDs and route paths.
- [ ] Run the targeted test and observe the expected failure.
- [ ] Feed the pilot inventory to the existing job and route layers without creating another writer.
- [ ] Run the targeted tests and confirm they pass.

### Task 3: Generate and validate the pilot

**Files:**
- Create: `pipeline/generated/local-pages/*.json` for the 35 approved pilot IDs

- [ ] Run the 35 explicit local writing jobs once with GPT-5.6 Luna.
- [ ] Run the existing content validators and isolate failures without retry.
- [ ] Build Astro and scan the rendered routes.
- [ ] Report accepted and rejected counts before any further batch.
