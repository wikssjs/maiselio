import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerplexityClient } from '../pipeline/clients/perplexity';
import { ManifestStore } from '../pipeline/domain/manifest';
import { dossierSchema, type Dossier, type ResearchJob } from '../pipeline/domain/schema';
import { buildResearchPrompt, RESEARCH_SYSTEM_PROMPT } from '../pipeline/prompts/research';
import { buildResearchJobs } from '../pipeline/domain/jobs';
import config from '../pipeline/config/generation.json';
import { expectedApprovedSourceUrls, expectedResearchPolicies } from './fixtures/research-policies';
import { runResearch, runResearchCli, type ResearchRoots } from '../pipeline/scripts/research';

const temporaryDirectories: string[] = [];

const job: ResearchJob = { id: 'service:toiture', kind: 'service', slug: 'toiture' };
const validDossier: Dossier = {
  id: job.id,
  kind: job.kind,
  slug: job.slug,
  facts: Array.from({ length: 4 }, (_, index) => ({
    statement: `Fait documenté numéro ${index + 1} concernant les services de toiture au Québec.`,
    sourceLabel: `Source publique ${index + 1}`,
    sourceUrl: `https://example.com/source-${index + 1}`,
    publishedAt: '2026-08-01',
    consultedAt: '2026-08-10',
    scope: 'Québec',
  })),
};

async function createRoots(): Promise<ResearchRoots> {
  const directory = await mkdtemp(join(tmpdir(), 'maiselio-research-'));
  temporaryDirectories.push(directory);
  return {
    research: join(directory, 'research'),
    manifest: join(directory, 'logs', 'manifest.json'),
  };
}

function dossierOutput(roots: ResearchRoots): string {
  return join(roots.research, 'services', 'toiture.json');
}

function perplexityResponse(
  content: string,
  status = 200,
  searchResults?: Array<{ url: string; date?: string; last_updated?: string }>,
): Response {
  let groundedSearchResults = searchResults;
  if (groundedSearchResults === undefined) {
    try {
      const candidate = JSON.parse(content) as { facts?: Array<{ sourceUrl?: unknown }> };
      groundedSearchResults = (candidate.facts ?? [])
        .map(({ sourceUrl }) => sourceUrl)
        .filter((sourceUrl): sourceUrl is string => typeof sourceUrl === 'string' && URL.canParse(sourceUrl))
        .map((url) => ({ url }));
    } catch {
      groundedSearchResults = [];
    }
  }
  return new Response(
    JSON.stringify({
      id: 'answer-1',
      model: 'sonar-deep-research',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      search_results: groundedSearchResults,
    }),
    { status, headers: { 'content-type': 'application/json', 'x-secret-header': 'do-not-log' } },
  );
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('research runner', () => {
  it('writes a validated dossier and marks it completed', async () => {
    const roots = await createRoots();
    const client = { research: vi.fn().mockResolvedValue(validDossier) };

    const summary = await runResearch({ jobs: [job], client, concurrency: 1, force: false, roots });

    expect(summary).toEqual({ completed: 1, skipped: 0, failed: 0 });
    expect(dossierSchema.parse(JSON.parse(await readFile(dossierOutput(roots), 'utf8')))).toEqual(validDossier);
    expect((await ManifestStore.open(roots.manifest)).get(job.id)?.status).toBe('completed');
  });

  it('skips a completed valid dossier without calling the API', async () => {
    const roots = await createRoots();
    const firstClient = { research: vi.fn().mockResolvedValue(validDossier) };
    await runResearch({ jobs: [job], client: firstClient, concurrency: 1, force: false, roots });
    const client = { research: vi.fn() };

    const summary = await runResearch({ jobs: [job], client, concurrency: 1, force: false, roots });

    expect(summary).toEqual({ completed: 0, skipped: 1, failed: 0 });
    expect(client.research).not.toHaveBeenCalled();
  });

  it('regenerates a completed dossier when the persisted JSON is invalid', async () => {
    const roots = await createRoots();
    const firstClient = { research: vi.fn().mockResolvedValue(validDossier) };
    await runResearch({ jobs: [job], client: firstClient, concurrency: 1, force: false, roots });
    await writeFile(dossierOutput(roots), '{broken JSON', 'utf8');
    const client = { research: vi.fn().mockResolvedValue(validDossier) };

    const summary = await runResearch({ jobs: [job], client, concurrency: 1, force: false, roots });

    expect(summary.completed).toBe(1);
    expect(client.research).toHaveBeenCalledOnce();
  });

  it('rejects and does not persist a dossier with fewer than four facts', async () => {
    const roots = await createRoots();
    const invalidDossier = { ...validDossier, facts: validDossier.facts.slice(0, 3) };
    const client = { research: vi.fn().mockResolvedValue(invalidDossier) };

    const summary = await runResearch({ jobs: [job], client, concurrency: 1, force: false, roots });

    expect(summary).toEqual({ completed: 0, skipped: 0, failed: 1 });
    await expect(readFile(dossierOutput(roots), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await ManifestStore.open(roots.manifest)).get(job.id)?.status).toBe('failed');
  });

  it('marks a failed request and continues the batch', async () => {
    const roots = await createRoots();
    const secondJob: ResearchJob = { id: 'service:thermopompe', kind: 'service', slug: 'thermopompe' };
    const client = {
      research: vi.fn(async (currentJob: ResearchJob) => {
        if (currentJob.id === job.id) throw new Error('request unavailable');
        return {
          ...validDossier,
          id: secondJob.id,
          kind: secondJob.kind,
          slug: secondJob.slug,
          facts: validDossier.facts.map((fact) => ({ ...fact, scope: 'Ville de Montréal' })),
        };
      }),
    };

    const summary = await runResearch({ jobs: [job, secondJob], client, concurrency: 2, force: false, roots });

    expect(summary).toEqual({ completed: 1, skipped: 0, failed: 1 });
    expect((await ManifestStore.open(roots.manifest)).get(job.id)?.status).toBe('failed');
    expect((await ManifestStore.open(roots.manifest)).get(secondJob.id)?.status).toBe('completed');
  });
});

describe('Perplexity HTTP client', () => {
  it('uses deep research by default and validates its JSON response', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(new AbortController().signal);
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(validDossier)));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(job)).resolves.toEqual(validDossier);

    const request = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body));
    expect(body.model).toBe('sonar-deep-research');
    expect(body.response_format).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'maiseliodossier',
        schema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            kind: { type: 'string', enum: ['service', 'region', 'city'] },
            slug: { type: 'string' },
            facts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  statement: { type: 'string' },
                  sourceLabel: { type: 'string' },
                  sourceUrl: { type: 'string' },
                  publishedAt: { type: ['string', 'null'] },
                  consultedAt: { type: 'string' },
                  scope: { type: 'string' },
                },
                required: ['statement', 'sourceLabel', 'sourceUrl', 'publishedAt', 'consultedAt', 'scope'],
                additionalProperties: false,
              },
            },
          },
          required: ['id', 'kind', 'slug', 'facts'],
          additionalProperties: false,
        },
      },
    });
    expect(timeoutSpy).toHaveBeenCalledWith(600_000);
    const prompt = body.messages.map((message: { content: string }) => message.content).join('\n');
    expect(prompt).toMatch(/JSON only/i);
    expect(prompt).toMatch(/Québec|Canada|municipal/i);
    expect(prompt).toContain('"publishedAt": null');
    expect(prompt).not.toMatch(/\bjob\b/i);
  });

  it('adds the job fact budget to the structured response schema', async () => {
    const policyJob = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!;
    const source = policyJob.researchPolicy!.approvedSources[0]!;
    const dossier = {
      ...validDossier,
      id: policyJob.id,
      slug: policyJob.slug,
      facts: Array.from({ length: 4 }, (_, index) => ({
        ...validDossier.facts[index % validDossier.facts.length]!,
        statement: `Fait béton résidentiel strictement pertinent numéro ${index + 1}.`,
        sourceLabel: source.label,
        sourceUrl: source.url,
        publishedAt: source.publishedAt,
        scope: source.scope,
      })),
    };
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier)));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(policyJob)).resolves.toEqual(dossier);

    const request = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body));
    expect(body.response_format.json_schema.schema.properties.facts).toMatchObject({
      type: 'array',
      minItems: 4,
      maxItems: 7,
    });
  });

  it.each([8])('rejects rather than edits a policy dossier containing %i facts', async (factCount) => {
    const policyJob = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!;
    const dossier = {
      ...validDossier,
      id: policyJob.id,
      slug: policyJob.slug,
      facts: Array.from({ length: factCount }, (_, index) => ({
        ...validDossier.facts[index % validDossier.facts.length]!,
        statement: `Fait béton résidentiel strictement pertinent numéro ${index + 1}.`,
        sourceUrl: `https://example.com/beton-${index + 1}`,
      })),
    };
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier)));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(policyJob)).rejects.toThrow(/fact_budget:expected_4_to_7/i);
  });

  it('accepts an exact approved source absent from provider search results without mutating the dossier', async () => {
    const policyJob = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!;
    const source = policyJob.researchPolicy!.approvedSources[0]!;
    const dossier = {
      ...validDossier,
      id: policyJob.id,
      slug: policyJob.slug,
      facts: Array.from({ length: 4 }, (_, index) => ({
        ...validDossier.facts[index % validDossier.facts.length]!,
        statement: `Fait autorisé numéro ${index + 1} sur le béton résidentiel.`,
        sourceLabel: source.label,
        sourceUrl: source.url,
        publishedAt: source.publishedAt,
        scope: source.scope,
      })),
    };
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, []));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(policyJob)).resolves.toEqual(dossier);
  });

  it('preserves an approved null publication date instead of enriching or editing it', async () => {
    const policyJob = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!;
    const source = policyJob.researchPolicy!.approvedSources.find(({ publishedAt }) => publishedAt === null)!;
    const dossier = {
      ...validDossier,
      id: policyJob.id,
      slug: policyJob.slug,
      facts: Array.from({ length: 4 }, (_, index) => ({
        ...validDossier.facts[index % validDossier.facts.length]!,
        statement: `Fait autorisé sans date numéro ${index + 1} sur le béton résidentiel.`,
        sourceLabel: source.label,
        sourceUrl: source.url,
        publishedAt: source.publishedAt,
        scope: source.scope,
      })),
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, [{ url: source.url, last_updated: '2026-08-11' }]));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(policyJob)).resolves.toEqual(dossier);
  });

  it('uses null for the RBQ masonry print date in both prompt and client validation', async () => {
    const policyJob = buildResearchJobs(config).find(({ slug }) => slug === 'maconnerie')!;
    const rbqUrl =
      'https://www.rbq.gouv.qc.ca/services-en-ligne/licence/determiner-la-licence-requise/liste-des-sous-categories/?cHash=8800c968d8fa2b4c4a6a41739d715e70&tx_gdlr_pi1%5Bexternal%5D=1&tx_gdlr_pi1%5Bsubcat%5D=22';
    const source = policyJob.researchPolicy!.approvedSources.find(({ url }) => url === rbqUrl)!;
    const dossier = {
      ...validDossier,
      id: policyJob.id,
      slug: policyJob.slug,
      facts: Array.from({ length: 8 }, (_, index) => ({
        ...validDossier.facts[index % validDossier.facts.length]!,
        statement: `Fait RBQ autorisé numéro ${index + 1} sur la maçonnerie résidentielle.`,
        sourceLabel: source.label,
        sourceUrl: source.url,
        publishedAt: null,
        scope: source.scope,
      })),
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, [{ url: source.url, date: '2026-08-11' }]));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    expect(source.publishedAt).toBeNull();
    expect(buildResearchPrompt(policyJob)).toMatch(
      new RegExp(`${rbqUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^{}]*"publishedAt":null`),
    );
    await expect(client.research(policyJob)).resolves.toEqual(dossier);
  });

  it('rejects a grounded foreign URL outside the approved source allowlist', async () => {
    const policyJob = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!;
    const source = policyJob.researchPolicy!.approvedSources[0]!;
    const dossier = {
      ...validDossier,
      id: policyJob.id,
      slug: policyJob.slug,
      facts: Array.from({ length: 4 }, (_, index) => ({
        ...validDossier.facts[index % validDossier.facts.length]!,
        statement: `Fait étranger numéro ${index + 1} sur le béton résidentiel.`,
        sourceLabel: source.label,
        sourceUrl: 'https://example.com/foreign-source',
        publishedAt: source.publishedAt,
        scope: source.scope,
      })),
    };
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier)));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(policyJob)).rejects.toThrow(/approved_source:not_allowlisted/i);
  });

  it('rejects a foreign URL absent from provider search results before applying grounding', async () => {
    const policyJob = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!;
    const source = policyJob.researchPolicy!.approvedSources[0]!;
    const dossier = {
      ...validDossier,
      id: policyJob.id,
      slug: policyJob.slug,
      facts: Array.from({ length: 4 }, (_, index) => ({
        ...validDossier.facts[index % validDossier.facts.length]!,
        statement: `Fait étranger non sourcé numéro ${index + 1} sur le béton résidentiel.`,
        sourceLabel: source.label,
        sourceUrl: 'https://example.com/unapproved-source',
        publishedAt: source.publishedAt,
        scope: source.scope,
      })),
    };
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, []));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(policyJob)).rejects.toThrow(/approved_source:not_allowlisted/i);
  });

  it.each([
    ['trailing slash', (url: string) => `${url}/`],
    ['fragment', (url: string) => `${url}#details`],
  ])('rejects an approved source URL changed by a %s', async (_case, alterUrl) => {
    const policyJob = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!;
    const source = policyJob.researchPolicy!.approvedSources[0]!;
    const changedUrl = alterUrl(source.url);
    const dossier = {
      ...validDossier,
      id: policyJob.id,
      slug: policyJob.slug,
      facts: Array.from({ length: 4 }, (_, index) => ({
        ...validDossier.facts[index % validDossier.facts.length]!,
        statement: `Fait URL modifiée numéro ${index + 1} sur le béton résidentiel.`,
        sourceLabel: source.label,
        sourceUrl: changedUrl,
        publishedAt: source.publishedAt,
        scope: source.scope,
      })),
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, [{ url: changedUrl }]));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(policyJob)).rejects.toThrow(/approved_source:not_allowlisted/i);
  });

  it.each([
    ['scope', { scope: 'Québec (scope élargi)' }, /approved_source:scope_mismatch/i],
    ['publishedAt', { publishedAt: null }, /approved_source:date_mismatch/i],
  ])('rejects an approved source with incompatible %s', async (_field, override, expectedError) => {
    const policyJob = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!;
    const source = policyJob.researchPolicy!.approvedSources[0]!;
    const dossier = {
      ...validDossier,
      id: policyJob.id,
      slug: policyJob.slug,
      facts: Array.from({ length: 4 }, (_, index) => ({
        ...validDossier.facts[index % validDossier.facts.length]!,
        statement: `Fait incompatible numéro ${index + 1} sur le béton résidentiel.`,
        sourceLabel: source.label,
        sourceUrl: source.url,
        publishedAt: source.publishedAt,
        scope: source.scope,
        ...override,
      })),
    };
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier)));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(policyJob)).rejects.toThrow(expectedError);
  });

  it('rejects invalid JSON returned by the API', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse('not-json'));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(job)).rejects.toThrow(/invalid JSON.*service:toiture/i);
  });

  it('fills a null publication date from an exact canonical search-result URL', async () => {
    const dossier = {
      ...validDossier,
      facts: validDossier.facts.map((fact, index) =>
        index === 0 ? { ...fact, sourceUrl: 'https://example.com/report', publishedAt: null } : fact,
      ),
    };
    const searchResults: Array<{ url: string; date?: string; last_updated?: string }> = dossier.facts.map(
      ({ sourceUrl: url }) => ({ url }),
    );
    searchResults[0] = { url: 'https://example.com/report/#details', date: '2025-04-03T15:20:00Z' };
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, searchResults));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    const result = await client.research(job);

    expect(result.facts[0]?.publishedAt).toBe('2025-04-03');
  });

  it('prefers parseable last_updated metadata over date', async () => {
    const dossier = {
      ...validDossier,
      facts: validDossier.facts.map((fact, index) => (index === 0 ? { ...fact, publishedAt: null } : fact)),
    };
    const searchResults: Array<{ url: string; date?: string; last_updated?: string }> = dossier.facts.map(
      ({ sourceUrl: url }) => ({ url }),
    );
    searchResults[0] = {
      url: validDossier.facts[0]!.sourceUrl,
      date: '2024-01-02',
      last_updated: '2025-06-07T08:09:10Z',
    };
    const fetchImpl = vi.fn().mockResolvedValue(
      perplexityResponse(JSON.stringify(dossier), 200, searchResults),
    );
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    expect((await client.research(job)).facts[0]?.publishedAt).toBe('2025-06-07');
  });

  it('never replaces a publication date already supplied by the model', async () => {
    const searchResults: Array<{ url: string; date?: string; last_updated?: string }> = validDossier.facts.map(
      ({ sourceUrl: url }) => ({ url }),
    );
    searchResults[0] = { url: validDossier.facts[0]!.sourceUrl, last_updated: '2025-06-07' };
    const fetchImpl = vi.fn().mockResolvedValue(
      perplexityResponse(JSON.stringify(validDossier), 200, searchResults),
    );
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    expect((await client.research(job)).facts[0]?.publishedAt).toBe('2026-08-01');
  });

  it('rejects an invented same-domain deep URL absent from search results', async () => {
    const inventedUrl = 'https://statistique.quebec.ca/depenses-construction-residentielle-2025';
    const dossier = {
      ...validDossier,
      facts: validDossier.facts.map((fact, index) =>
        index === 0 ? { ...fact, sourceUrl: inventedUrl } : fact,
      ),
    };
    const searchResults = validDossier.facts.map(({ sourceUrl: url }) => ({ url }));
    searchResults[0] = { url: 'https://statistique.quebec.ca/depenses-construction-residentielle' };
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, searchResults));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(job)).rejects.toThrow(/source_grounding:unmatched_url/i);
  });

  it('keeps strict provider grounding for a job without approved sources', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(validDossier), 200, []));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(job)).rejects.toThrow(/source_grounding:unmatched_url/i);
  });

  it.each([
    ['exact', 'https://example.com/source-1', 'https://example.com/source-1'],
    ['trailing slash', 'https://example.com/source-1', 'https://example.com/source-1/'],
    ['fragment', 'https://example.com/source-1', 'https://example.com/source-1#section'],
    ['trailing path slash before query', 'https://example.com/source-1?v=1', 'https://example.com/source-1/?v=1'],
  ])('accepts %s search-result URL grounding', async (_case, sourceUrl, resultUrl) => {
    const dossier = {
      ...validDossier,
      facts: validDossier.facts.map((fact, index) => (index === 0 ? { ...fact, sourceUrl } : fact)),
    };
    const searchResults: Array<{ url: string; date?: string; last_updated?: string }> = dossier.facts.map(
      ({ sourceUrl: url }) => ({ url }),
    );
    searchResults[0] = { url: resultUrl };
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, searchResults));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(job)).resolves.toEqual(dossier);
  });

  it('rejects a query mismatch without exposing the URL, API key, or response body', async () => {
    const secret = 'pplx-grounding-secret';
    const sourceUrl = `https://example.com/report?version=${secret}`;
    const dossier = {
      ...validDossier,
      facts: validDossier.facts.map((fact, index) => (index === 0 ? { ...fact, sourceUrl } : fact)),
    };
    const searchResults = dossier.facts.map(({ sourceUrl: url }) => ({ url }));
    searchResults[0] = { url: 'https://example.com/report?version=public' };
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, searchResults));
    const client = new PerplexityClient({ apiKey: secret, fetchImpl });

    let received: unknown;
    try {
      await client.research(job);
    } catch (error) {
      received = error;
    }

    expect(received).toBeInstanceOf(Error);
    const message = (received as Error).message;
    expect(message).toContain('source_grounding:unmatched_url');
    expect(message).not.toContain(secret);
    expect(message).not.toContain(sourceUrl);
    expect(message).not.toContain('version=public');
  });

  it('does not remove a slash that belongs to a query value', async () => {
    const sourceUrl = 'https://example.com/report?next=';
    const dossier = {
      ...validDossier,
      facts: validDossier.facts.map((fact, index) => (index === 0 ? { ...fact, sourceUrl } : fact)),
    };
    const searchResults = dossier.facts.map(({ sourceUrl: url }) => ({ url }));
    searchResults[0] = { url: 'https://example.com/report?next=/' };
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, searchResults));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(job)).rejects.toThrow(/source_grounding:unmatched_url/i);
  });

  it('leaves null when grounded search metadata has no parseable date', async () => {
    const dossier = {
      ...validDossier,
      facts: validDossier.facts.map((fact, index) => (index === 0 ? { ...fact, publishedAt: null } : fact)),
    };
    const searchResults: Array<{ url: string; date?: string; last_updated?: string }> = dossier.facts.map(
      ({ sourceUrl: url }) => ({ url }),
    );
    searchResults[0] = {
      url: validDossier.facts[0]!.sourceUrl,
      date: 'not-a-date',
      last_updated: 'also-not-a-date',
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(perplexityResponse(JSON.stringify(dossier), 200, searchResults));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    expect((await client.research(job)).facts[0]?.publishedAt).toBeNull();
  });

  it.each([
    'https://wikipedia.org/wiki/Montreal',
    'https://fr.wikipedia.org/wiki/Montreal',
    'https://fr.wikipedia.org./wiki/Montreal',
    'https://www.wikidata.org/wiki/Q340',
  ])(
    'rejects forbidden encyclopedia source host %s',
    async (sourceUrl) => {
      const dossier = {
        ...validDossier,
        facts: validDossier.facts.map((fact, index) => (index === 0 ? { ...fact, sourceUrl } : fact)),
      };
      const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier)));
      const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

      await expect(client.research(job)).rejects.toThrow(/source_policy:forbidden_host/i);
    },
  );

  it('rejects API JSON containing fewer than four facts', async () => {
    const content = JSON.stringify({ ...validDossier, facts: validDossier.facts.slice(0, 3) });
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(content));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(job)).rejects.toThrow();
  });

  it('reports only sanitized Zod paths and codes for an invalid dossier', async () => {
    const secret = 'pplx-never-expose-this';
    const invalidDossier = {
      ...validDossier,
      facts: validDossier.facts.slice(0, 3).map((fact, index) =>
        index === 0 ? { ...fact, sourceUrl: `not-a-url-${secret}` } : fact,
      ),
      rawResponse: `Authorization: Bearer ${secret}`,
    };
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(invalidDossier)));
    const client = new PerplexityClient({ apiKey: secret, fetchImpl });

    let received: unknown;
    try {
      await client.research(job);
    } catch (error) {
      received = error;
    }

    expect(received).toBeInstanceOf(Error);
    const message = (received as Error).message;
    expect(message).toContain('facts.0.sourceUrl:invalid_format');
    expect(message).toContain('facts:too_small');
    expect(message).toContain('<root>:unrecognized_keys');
    expect(message).not.toContain(secret);
    expect(message).not.toContain('Authorization');
    expect(message).not.toContain('not-a-url');
  });

  it('does not expose the API key or response headers in logged HTTP errors', async () => {
    const apiKey = 'pplx-secret-value';
    const response = new Response(`Unauthorized ${apiKey}`, {
      status: 401,
      headers: { authorization: `Bearer ${apiKey}`, 'x-secret-header': apiKey },
    });
    const fetchImpl = vi.fn().mockResolvedValue(response);
    const client = new PerplexityClient({ apiKey, fetchImpl });
    const roots = await createRoots();
    const logger = { error: vi.fn() };

    const summary = await runResearch({ jobs: [job], client, concurrency: 1, force: false, roots, logger });

    expect(summary.failed).toBe(1);
    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).toContain('401');
    expect(logged).toContain(job.id);
    expect(logged).not.toContain(apiKey);
    expect(logged).not.toContain('x-secret-header');
  });

  it('aborts a stalled request after the configured timeout', async () => {
    const fetchImpl = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
        }),
    );
    const client = new PerplexityClient({ apiKey: 'test-key', timeoutMs: 5, fetchImpl });

    await expect(client.research(job)).rejects.toThrow(`Perplexity request timed out for job "${job.id}".`);
  });

});

describe('research prompts', () => {
  const cases: Array<{ job: ResearchJob; role: RegExp; required: RegExp[] }> = [
    {
      job: { id: 'service:toiture', kind: 'service', slug: 'toiture' },
      role: /dossier de service réutilisable/i,
      required: [/réglementation/i, /prix/i, /facteurs de coût/i, /climat/i, /matériaux/i, /aides/i, /conseils/i],
    },
  ];

  it.each(cases)('frames $job.kind research for Québec residential renovation', ({ job, role, required }) => {
    const prompt = buildResearchPrompt(job);

    expect(prompt).toMatch(/rénovation résidentielle/i);
    expect(prompt).toMatch(/services résidentiels|home services/i);
    expect(prompt).toMatch(/Québec/i);
    expect(prompt).toMatch(/propriétaires/i);
    expect(prompt).toMatch(role);
    expect(prompt).toMatch(/toiture/i);
    expect(prompt).toMatch(/ne traite jamais.*emploi.*carrières.*offres d['’]emploi/is);
    expect(prompt).not.toMatch(/\bjob\b/i);
    required.forEach((pattern) => expect(prompt).toMatch(pattern));
  });

  it('keeps service-specific regulation and homeowner guidance in service research', () => {
    const prompt = buildResearchPrompt({ id: 'service:toiture', kind: 'service', slug: 'toiture' });

    expect(prompt).toMatch(/réglementation applicable/i);
    expect(prompt).toMatch(/prix.*facteurs de coût/is);
    expect(prompt).toMatch(/programmes d['’]aides/i);
    expect(prompt).toMatch(/conseils pratiques/i);
    expect(prompt).not.toMatch(/prix de service.*interdit/is);
  });

  it('gives research the canonical service name, category, and synonyms', () => {
    const prompt = buildResearchPrompt({
      id: 'service:calfeutrage',
      kind: 'service',
      slug: 'calfeutrage',
    });

    expect(prompt).toContain('"name":"Calfeutrage"');
    expect(prompt).toContain('"category":"Enveloppe du bâtiment"');
    expect(prompt).toContain('"synonyms":["scellant fenêtres","joints extérieurs"]');
  });

  it('scopes a new service prompt to its canonical subject without pilot-service bias', () => {
    const prompt = buildResearchPrompt({
      id: 'service:agrandissement',
      kind: 'service',
      slug: 'agrandissement',
    });
    const normalizedPrompt = prompt.toLocaleLowerCase('fr-CA');

    expect(prompt).toContain('"name":"Agrandissement"');
    expect(prompt).toContain('"category":"Habitation"');
    expect(prompt).toContain('"synonyms":["extension de maison","ajout de pièce","agrandir maison"]');
    expect(normalizedPrompt).not.toContain('toiture');
    expect(normalizedPrompt).not.toContain('thermopompe');
    expect(normalizedPrompt).not.toContain('fondations');
    expect(normalizedPrompt).not.toContain('inspection de bâtiment');
  });

  it('requires exact visible publication dates and atomic facts', () => {
    const userPrompt = buildResearchPrompt(job);
    const prompt = `${RESEARCH_SYSTEM_PROMPT}\n${userPrompt}`;

    expect(prompt).toMatch(/publishedAt.*date exacte.*publication.*mise à jour/is);
    expect(prompt).toMatch(/null.*aucune date.*visible/is);
    expect(prompt).toMatch(/jamais.*date de référence.*invent/is);
    expect(userPrompt).toMatch(/date exacte.*visible.*sinon.*null/is);
    expect(prompt).toMatch(/faits atomiques/i);
  });

  it('forbids encyclopedia and secondary-summary sourcing', () => {
    const prompt = `${RESEARCH_SYSTEM_PROMPT}\n${buildResearchPrompt(job)}`;

    expect(prompt).toMatch(/interdit.*Wikipedia.*Wikidata.*encyclopédies.*agrégateurs.*résumés secondaires/is);
    expect(prompt).toMatch(/prioritize primary sources/i);
  });

  it.each(cases)('requires directly supported atomic facts for $job.kind research', ({ job }) => {
    const prompt = buildResearchPrompt(job);

    expect(prompt).toMatch(/URL.*page profonde.*contient directement le fait/is);
    expect(prompt).toMatch(/jamais.*page d['’]accueil.*page d['’]index.*page de résultats de recherche/is);
    expect(prompt).toMatch(/aucune extrapolation.*prix.*rénovation générale.*service/is);
    expect(prompt).toMatch(/aucune conclusion.*marché.*impact.*bâtiment.*explicitement.*source/is);
    expect(prompt).toMatch(/portée géographique exacte/is);
    expect(prompt).toMatch(/municipal.*ne.*provincial.*régional/is);
    expect(prompt).toMatch(/source exacte.*introuvable.*omet/i);
    expect(prompt).toMatch(/faits atomiques/i);
    expect(prompt).toMatch(/ne mêle.*donnée sourcée.*recommandation.*inférence/is);
  });

  it.each([
    'agrandissement',
    'beton',
    'decontamination',
    'excavation',
    'maconnerie',
    'terrasse',
  ])('blocks recurring residential-scope contamination for service:%s', (slug) => {
    const prompt = buildResearchPrompt({ id: `service:${slug}`, kind: 'service', slug });

    expect(prompt).toMatch(/n['’]ajoute aucun méta-fait.*interface.*page.*assistant.*permis.*formulaire.*outil/is);
    expect(prompt).toMatch(/exclus.*programmes.*tarifs.*commerciaux.*industriels.*institutionnels.*façades.*cinq.*étages/is);
    expect(prompt).toMatch(/exclus.*sources.*France.*internationales.*contexte.*Québec/is);
    expect(prompt).toMatch(/proposition.*projet de loi.*règle proposée.*obligation en vigueur/is);
    expect(prompt).toMatch(/chaque fait.*directement utile.*propriétaire résidentiel.*Québec.*service canonique/is);
    expect(prompt).toMatch(/marqueur.*citation visible.*\[1\].*\[2\].*\[n\].*statement/is);
    expect(prompt).toMatch(/fait.*strictement.*service canonique courant.*autre service résidentiel.*synonymes.*autre service.*catégorie générique/is);
    expect(prompt).toMatch(/programme d['’]aide.*admissibilité résidentielle.*travaux admissibles.*statut.*date.*directement.*source/is);
    expect(prompt).toMatch(/valeur de revente.*rendement.*source primaire.*service canonique/is);
    expect(prompt).toMatch(/règles différentes.*arrondissement.*statement.*scope.*arrondissement exact.*jamais.*Montréal/is);
  });

  it.each(Object.entries(expectedResearchPolicies))(
    'renders the exact validated research policy without leaking another service policy for service:%s',
    (slug, expectedPolicy) => {
      const job = buildResearchJobs(config).find((candidate) => candidate.slug === slug)!;
      const prompt = buildResearchPrompt(job);

      expect(job.researchPolicy).toMatchObject(expectedPolicy);
      expect(prompt).toContain('Politique de recherche propre à ce service');
      expect(prompt).toMatch(/politique.*prime.*synonymes.*consigne générale/is);
      expect(prompt).toContain(
        `entre ${expectedPolicy.factBudget.min} et ${expectedPolicy.factBudget.max} faits`,
      );
      expect(prompt).toContain(
        'Return fewer facts rather than fill with adjacent topics; every fact must match allowedTopics and none excludedTopics.',
      );
      for (const topic of expectedPolicy.allowedTopics) expect(prompt).toContain(topic);
      for (const topic of expectedPolicy.excludedTopics) expect(prompt).toContain(topic);
      expect(prompt).toContain(expectedPolicy.municipalScopePolicy);
      expect(prompt).toContain(expectedPolicy.aidPolicy);
      expect(prompt).toContain(expectedPolicy.currentCodePolicy);
      expect(prompt).toContain('Sources officielles approuvées exclusives');
      for (const source of job.researchPolicy!.approvedSources) {
        expect(prompt).toContain(source.url);
        expect(prompt).toContain(source.label);
        expect(prompt).toContain(source.scope);
        for (const claim of source.allowedClaims) expect(prompt).toContain(claim);
        for (const limit of source.limits) expect(prompt).toContain(limit);
      }

      for (const [otherSlug, otherPolicy] of Object.entries(expectedResearchPolicies)) {
        if (otherSlug === slug) continue;
        expect(prompt).not.toContain(otherPolicy.municipalScopePolicy);
        expect(prompt).not.toContain(otherPolicy.aidPolicy);
        expect(prompt).not.toContain(otherPolicy.currentCodePolicy);
      }
    },
  );

  it('does not add a job-specific policy block to unaffected service prompts', () => {
    const job = buildResearchJobs(config).find(({ slug }) => slug === 'agrandissement')!;
    const prompt = buildResearchPrompt(job);

    expect(job).not.toHaveProperty('researchPolicy');
    expect(prompt).not.toContain('Politique de recherche propre à ce service');
    expect(prompt).not.toContain('Return fewer facts rather than fill with adjacent topics');
    expect(prompt).not.toContain('Sources officielles approuvées exclusives');
    for (const policy of Object.values(expectedResearchPolicies)) {
      expect(prompt).not.toContain(policy.municipalScopePolicy);
      expect(prompt).not.toContain(policy.aidPolicy);
      expect(prompt).not.toContain(policy.currentCodePolicy);
    }
  });

  it.each(Object.entries(expectedApprovedSourceUrls))(
    'renders only the expected approved source URLs for service:%s',
    (slug, expectedUrls) => {
      const job = buildResearchJobs(config).find((candidate) => candidate.slug === slug)!;
      const prompt = buildResearchPrompt(job);

      expect(job.researchPolicy!.approvedSources.map(({ url }) => url)).toEqual(expectedUrls);
      for (const url of expectedUrls) expect(prompt).toContain(url);
      for (const [otherSlug, otherUrls] of Object.entries(expectedApprovedSourceUrls)) {
        if (otherSlug === slug) continue;
        for (const url of otherUrls) {
          if (!(expectedUrls as readonly string[]).includes(url)) expect(prompt).not.toContain(url);
        }
      }
    },
  );

  it('makes the post-canary concrete exclusions explicit for service:beton', () => {
    const job = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!;
    const prompt = buildResearchPrompt(job);

    expect(prompt).toMatch(/fondations.*murs de fondation.*isolation.*bris thermiques.*sous-sols.*pyrite/is);
    expect(prompt).toMatch(/sujets exclus/is);
  });

});

describe('research source URLs', () => {
  it('rejects manifest homepage URLs and accepts a real deep source page', () => {
    const homepageDossier = {
      ...validDossier,
      facts: validDossier.facts.map((fact, index) =>
        index === 0 ? { ...fact, sourceUrl: 'https://donnees.montreal.ca/' } : fact,
      ),
    };
    const deepPageDossier = {
      ...validDossier,
      facts: validDossier.facts.map((fact, index) =>
        index === 0
          ? { ...fact, sourceUrl: 'https://donnees.montreal.ca/dataset/permis-construction' }
          : fact,
      ),
    };

    expect(() => dossierSchema.parse(homepageDossier)).toThrow();
    expect(dossierSchema.parse(deepPageDossier).facts[0]?.sourceUrl).toBe(
      'https://donnees.montreal.ca/dataset/permis-construction',
    );
  });
});

describe('research CLI', () => {
  it('rejects an unknown ID before creating an API client', async () => {
    const roots = await createRoots();
    const logger = { error: vi.fn() };
    const clientFactory = vi.fn();

    const exitCode = await runResearchCli({
      argv: ['--id', 'service:inconnu'],
      env: { PERPLEXITY_API_KEY: 'test-key' },
      jobs: [job],
      roots,
      logger,
      clientFactory,
    });

    expect(exitCode).toBe(1);
    expect(clientFactory).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledWith('Unknown research job ID "service:inconnu".');
  });

  it('reports one direct setup message when the API key is missing', async () => {
    const roots = await createRoots();
    const logger = { error: vi.fn() };
    const clientFactory = vi.fn();

    const exitCode = await runResearchCli({
      argv: ['--id', job.id],
      env: {},
      jobs: [job],
      roots,
      logger,
      clientFactory,
    });

    expect(exitCode).toBe(1);
    expect(clientFactory).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledWith(
      'PERPLEXITY_API_KEY is required. Set it in your environment and run content:research again.',
    );
  });

  it('passes the configured deep-research model and ten-minute timeout to the client', async () => {
    const roots = await createRoots();
    const research = vi.fn().mockResolvedValue(validDossier);
    const clientFactory = vi.fn(() => ({ research }));

    const exitCode = await runResearchCli({
      argv: ['--id', job.id],
      env: { PERPLEXITY_API_KEY: 'test-key' },
      jobs: [job],
      roots,
      logger: { error: vi.fn() },
      clientFactory,
    });

    expect(exitCode).toBe(0);
    expect(clientFactory).toHaveBeenCalledWith({
      apiKey: 'test-key',
      model: 'sonar-deep-research',
      timeoutMs: 600_000,
    });
  });

  it('accepts positive model and timeout environment overrides', async () => {
    const roots = await createRoots();
    const research = vi.fn().mockResolvedValue(validDossier);
    const clientFactory = vi.fn(() => ({ research }));

    const exitCode = await runResearchCli({
      argv: ['--id', job.id],
      env: {
        PERPLEXITY_API_KEY: 'test-key',
        PERPLEXITY_MODEL: 'sonar-pro',
        PERPLEXITY_TIMEOUT_MS: '12345',
      },
      jobs: [job],
      roots,
      logger: { error: vi.fn() },
      clientFactory,
    });

    expect(exitCode).toBe(0);
    expect(clientFactory).toHaveBeenCalledWith({ apiKey: 'test-key', model: 'sonar-pro', timeoutMs: 12_345 });
  });

  it.each(['0', '-1', '1.5', 'not-a-number'])(
    'rejects invalid PERPLEXITY_TIMEOUT_MS %s before creating a client',
    async (timeout) => {
      const roots = await createRoots();
      const logger = { error: vi.fn() };
      const clientFactory = vi.fn();

      const exitCode = await runResearchCli({
        argv: ['--id', job.id],
        env: { PERPLEXITY_API_KEY: 'test-key', PERPLEXITY_TIMEOUT_MS: timeout },
        jobs: [job],
        roots,
        logger,
        clientFactory,
      });

      expect(exitCode).toBe(1);
      expect(clientFactory).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledWith('PERPLEXITY_TIMEOUT_MS must be a positive integer.');
    },
  );

  it('forces a targeted completed job through the injected client', async () => {
    const roots = await createRoots();
    await runResearch({
      jobs: [job],
      client: { research: vi.fn().mockResolvedValue(validDossier) },
      concurrency: 1,
      force: false,
      roots,
    });
    const research = vi.fn().mockResolvedValue(validDossier);
    const clientFactory = vi.fn(() => ({ research }));

    const exitCode = await runResearchCli({
      argv: ['--id', job.id, '--force'],
      env: { PERPLEXITY_API_KEY: 'test-key' },
      jobs: [job],
      roots,
      logger: { error: vi.fn() },
      clientFactory,
    });

    expect(exitCode).toBe(0);
    expect(research).toHaveBeenCalledOnce();
  });
});
