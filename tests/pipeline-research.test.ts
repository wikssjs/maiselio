import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerplexityClient } from '../pipeline/clients/perplexity';
import { ManifestStore } from '../pipeline/domain/manifest';
import { dossierSchema, type Dossier, type ResearchJob } from '../pipeline/domain/schema';
import { writeJsonAtomic } from '../pipeline/domain/files';
import { buildResearchPrompt, RESEARCH_SYSTEM_PROMPT } from '../pipeline/prompts/research';
import { runResearch, runResearchCli, type ResearchRoots } from '../pipeline/scripts/research';

const temporaryDirectories: string[] = [];

const job: ResearchJob = { id: 'service:toiture', kind: 'service', slug: 'toiture' };
const montrealRegionJob: ResearchJob = {
  id: 'region:montreal-region',
  kind: 'region',
  slug: 'montreal-region',
};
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

function dossierWithScopes(researchJob: ResearchJob, scopes: readonly string[]): Dossier {
  return {
    id: researchJob.id,
    kind: researchJob.kind,
    slug: researchJob.slug,
    facts: scopes.map((scope, index) => ({
      ...validDossier.facts[index % validDossier.facts.length]!,
      statement: `Fait territorial documenté numéro ${index + 1} pour le dossier de recherche.`,
      sourceUrl: `https://example.com/territory/source-${index + 1}`,
      scope,
    })),
  };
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

  it('regenerates a completed schema-valid dossier whose territorial scopes are stale', async () => {
    const roots = await createRoots();
    const output = join(roots.research, 'regions', 'montreal-region.json');
    const staleDossier = dossierWithScopes(montrealRegionJob, [
      'Province de Québec',
      'Québec rural',
      'Programme RénoRégion',
      'Canada',
    ]);
    await writeJsonAtomic(output, staleDossier);
    const store = await ManifestStore.open(roots.manifest);
    await store.set(montrealRegionJob.id, { status: 'completed', updatedAt: new Date().toISOString() });
    const refreshedDossier = dossierWithScopes(montrealRegionJob, [
      'Région administrative de Montréal',
      'Agglomération de Montréal',
      'Île de Montréal',
      'Montréal (06)',
    ]);
    const client = { research: vi.fn().mockResolvedValue(refreshedDossier) };

    const summary = await runResearch({
      jobs: [montrealRegionJob],
      client,
      concurrency: 1,
      force: false,
      roots,
    });

    expect(summary).toEqual({ completed: 1, skipped: 0, failed: 0 });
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
    const secondJob: ResearchJob = { id: 'city:montreal', kind: 'city', slug: 'montreal' };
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

  it('rejects a regional dossier whose facts are entirely provincial or rural', async () => {
    const dossier = dossierWithScopes(montrealRegionJob, [
      'Province de Québec',
      'Québec rural',
      'Programme RénoRégion',
      'Canada',
    ]);
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier)));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(montrealRegionJob)).rejects.toThrow(
      /territorial_scope:(?:excluded_geography|insufficient_accepted_geography)/i,
    );
  });

  it('rejects a Montreal administrative-region dossier with any non-06 scope', async () => {
    const dossier = dossierWithScopes(montrealRegionJob, [
      'agglomeration de montreal',
      'ILE DE MONTRÉAL',
      'Province de Québec',
      'Canada',
    ]);
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier)));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(montrealRegionJob)).rejects.toThrow(
      /territorial_scope:insufficient_accepted_geography:2\/4/i,
    );
  });

  it('accepts a Montreal administrative-region dossier when every scope anchors region 06', async () => {
    const dossier = dossierWithScopes(montrealRegionJob, [
      'Région administrative de Montréal',
      'MONTRÉAL (06)',
      'Île de Montréal',
      'Agglomération de Montréal',
    ]);
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier)));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(montrealRegionJob)).resolves.toEqual(dossier);
  });

  it('rejects one excluded geography even when all other scopes are accepted', async () => {
    const dossier = dossierWithScopes(montrealRegionJob, [
      'Région administrative de Montréal',
      'Agglomération de Montréal',
      'Île de Montréal',
      'Communauté métropolitaine de Montréal',
    ]);
    const rawExcludedScope = dossier.facts[3]!.scope;
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(dossier)));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    let received: unknown;
    try {
      await client.research(montrealRegionJob);
    } catch (error) {
      received = error;
    }

    expect(received).toBeInstanceOf(Error);
    expect((received as Error).message).toContain('territorial_scope:excluded_geography');
    expect((received as Error).message).not.toContain(rawExcludedScope);
  });
});

describe('research prompts', () => {
  const cases: Array<{ job: ResearchJob; role: RegExp; required: RegExp[] }> = [
    {
      job: { id: 'service:toiture', kind: 'service', slug: 'toiture' },
      role: /dossier de service réutilisable/i,
      required: [/réglementation/i, /prix/i, /facteurs de coût/i, /climat/i, /matériaux/i, /aides/i, /conseils/i],
    },
    {
      job: { id: 'region:montreal-region', kind: 'region', slug: 'montreal-region' },
      role: /dossier régional réutilisable/i,
      required: [/climat officiel/i, /géographie/i, /municipalités/i, /statistiques.*construction.*permis/is],
    },
    {
      job: { id: 'city:montreal', kind: 'city', slug: 'montreal' },
      role: /dossier municipal réutilisable/i,
      required: [/climat officiel/i, /géographie/i, /municipalités/i, /statistiques.*construction.*permis/is],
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
    expect(prompt).toMatch(/thermopompe/i);
    expect(prompt).toMatch(/fondations/i);
    expect(prompt).toMatch(/inspection de bâtiment/i);
    expect(prompt).toMatch(/ne traite jamais.*emploi.*carrières.*offres d['’]emploi/is);
    expect(prompt).not.toMatch(/\bjob\b/i);
    required.forEach((pattern) => expect(prompt).toMatch(pattern));
  });

  it.each(cases.filter(({ job }) => job.kind !== 'service'))(
    'limits $job.kind research to stable territorial facts',
    ({ job }) => {
      const prompt = buildResearchPrompt(job);

      expect(prompt).toMatch(/données territoriales stables/i);
      expect(prompt).toMatch(/interdit.*prix de service/is);
      expect(prompt).toMatch(/interdit.*programmes.*aides/is);
      expect(prompt).toMatch(/interdit.*exigences de permis.*règlements techniques/is);
      expect(prompt).toMatch(/interdit.*distances.*bruit.*emplacement.*appareils/is);
      expect(prompt).toMatch(/interdit.*règle.*arrondissement/is);
      expect(prompt).toMatch(/dossier de service.*ou.*omise/is);
    },
  );

  it('keeps service-specific regulation and homeowner guidance in service research', () => {
    const prompt = buildResearchPrompt({ id: 'service:toiture', kind: 'service', slug: 'toiture' });

    expect(prompt).toMatch(/réglementation applicable/i);
    expect(prompt).toMatch(/prix.*facteurs de coût/is);
    expect(prompt).toMatch(/programmes d['’]aides/i);
    expect(prompt).toMatch(/conseils pratiques/i);
    expect(prompt).not.toMatch(/prix de service.*interdit/is);
  });

  it('requires exact visible publication dates and atomic facts', () => {
    const userPrompt = buildResearchPrompt(montrealRegionJob);
    const prompt = `${RESEARCH_SYSTEM_PROMPT}\n${userPrompt}`;

    expect(prompt).toMatch(/publishedAt.*date exacte.*publication.*mise à jour/is);
    expect(prompt).toMatch(/null.*aucune date.*visible/is);
    expect(prompt).toMatch(/jamais.*date de référence.*invent/is);
    expect(userPrompt).toMatch(/date exacte.*visible.*sinon.*null/is);
    expect(prompt).toMatch(/faits atomiques/i);
  });

  it('forbids encyclopedia and secondary-summary sourcing', () => {
    const prompt = `${RESEARCH_SYSTEM_PROMPT}\n${buildResearchPrompt(montrealRegionJob)}`;

    expect(prompt).toMatch(/interdit.*Wikipedia.*Wikidata.*encyclopédies.*agrégateurs.*résumés secondaires/is);
    expect(prompt).toMatch(/sources primaires officielles/is);
    expect(prompt).toMatch(/statcan\.gc\.ca/i);
    expect(prompt).toMatch(/gouvernements.*municipalités.*organismes régionaux officiels.*organismes officiels/is);
    expect(prompt).toMatch(/absence totale.*justifi/is);
    expect(prompt).toMatch(/mieux.*omettre/is);
  });

  it.each([montrealRegionJob, { id: 'city:montreal', kind: 'city', slug: 'montreal' } as ResearchJob])(
    'forbids portal-interface meta-facts in $kind research',
    (territorialJob) => {
      expect(buildResearchPrompt(territorialJob)).toMatch(
        /interdit.*méta-faits.*navigation.*interface.*recherche.*portail.*caractéristiques du territoire/is,
      );
    },
  );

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

  it('anchors Montreal regional research to configured accepted and excluded geographies', () => {
    const prompt = buildResearchPrompt(montrealRegionJob);

    expect(prompt).toContain('Région de Montréal');
    expect(prompt).toContain('Région administrative de Montréal');
    expect(prompt).toContain('Montréal (06)');
    expect(prompt).toContain('Agglomération de Montréal');
    expect(prompt).toContain('Île de Montréal');
    expect(prompt).toContain('Région métropolitaine de Montréal');
    expect(prompt).toContain('RMR de Montréal');
    expect(prompt).toContain('Communauté métropolitaine de Montréal');
    expect(prompt).toContain('Grand Montréal');
    expect(prompt).toContain('Couronne Nord');
    expect(prompt).toContain('Couronne Sud');
    expect(prompt).toContain('Laval');
    expect(prompt).toContain('Longueuil');
    expect(prompt).toMatch(/chaque fact.*scope.*géograph.*acceptée/i);
  });

  it('distinguishes Montreal administrative region 06 from metropolitan geographies', () => {
    const prompt = buildResearchPrompt(montrealRegionJob);
    const otherPrompt = buildResearchPrompt({ id: 'region:monteregie', kind: 'region', slug: 'monteregie' });

    expect(prompt).toContain(
      "Ce dossier représente exclusivement la région administrative de Montréal (06), cohérente avec l'île et l'agglomération de Montréal lorsqu'elles correspondent à la regadm 06. Ne jamais l'interchanger avec la CMM, la RMR, la région métropolitaine, le Grand Montréal, les couronnes Nord/Sud ni inclure une municipalité hors de la région administrative 06.",
    );
    expect(prompt).toContain(
      "Pour tout fait climatique, le statement doit nommer une station d'Environnement et Changement climatique Canada (ECCC) située dans la région administrative de Montréal (06) — par exemple Montréal-Pierre Elliott Trudeau/Dorval ou Montréal McTavish lorsque la source l'appuie — et inclure une mesure locale concrète ainsi que sa période de référence. Une méthodologie ou définition nationale sans station, mesure et période locales est interdite comme fait territorial. Cette guidance ne fournit aucune valeur climatique; recopier uniquement la mesure sourcée.",
    );
    expect(prompt).toMatch(/région administrative de Montréal.*06.*regadm 06/is);
    expect(prompt).toMatch(/ne jamais.*interchanger.*CMM.*RMR.*région métropolitaine.*Grand Montréal/is);
    expect(prompt).toMatch(/couronnes Nord\/Sud.*municipalité hors.*région administrative 06/is);
    expect(prompt).not.toMatch(/cinq secteurs officiels|réduire à trois/i);
    expect(prompt).not.toMatch(/stations des Laurentides/i);
    expect(prompt).toMatch(/fait climatique.*statement.*station.*ECCC.*région administrative de Montréal.*06/is);
    expect(prompt).toMatch(/Montréal-Pierre Elliott Trudeau\/Dorval.*Montréal McTavish/is);
    expect(prompt).toMatch(/mesure locale concrète.*période de référence/is);
    expect(prompt).toMatch(/méthodologie.*définition nationale.*interdite.*fait territorial/is);
    expect(prompt).toMatch(/aucune valeur climatique.*mesure sourcée/is);
    expect(otherPrompt).not.toMatch(/regadm 06|CMM.*RMR|Mirabel/i);
  });

  it('renders only the Montreal city climate-station guidance verbatim', () => {
    const prompt = buildResearchPrompt({ id: 'city:montreal', kind: 'city', slug: 'montreal' });
    const otherPrompt = buildResearchPrompt({ id: 'city:laval', kind: 'city', slug: 'laval' });

    expect(prompt).toContain(
      "Pour le climat, utiliser uniquement des stations représentatives de la Ville, de l'île ou de l'agglomération de Montréal; exclure explicitement Mirabel et toute station des Laurentides; nommer le scope exact de la station et de sa localité.",
    );
    expect(prompt).toMatch(/climat.*stations.*Ville.*île.*agglomération de Montréal/is);
    expect(prompt).toMatch(/exclure explicitement Mirabel.*station.*Laurentides/is);
    expect(prompt).toMatch(/scope exact.*station.*localité/is);
    expect(prompt).not.toMatch(/regadm 06|CMM.*RMR/i);
    expect(otherPrompt).not.toMatch(/Mirabel|stations des Laurentides|regadm 06/i);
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
