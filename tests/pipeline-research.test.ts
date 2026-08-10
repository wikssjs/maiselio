import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerplexityClient } from '../pipeline/clients/perplexity';
import { ManifestStore } from '../pipeline/domain/manifest';
import { dossierSchema, type Dossier, type ResearchJob } from '../pipeline/domain/schema';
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

function perplexityResponse(content: string, status = 200): Response {
  return new Response(
    JSON.stringify({
      id: 'answer-1',
      model: 'sonar-pro',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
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
    const secondJob: ResearchJob = { id: 'city:montreal', kind: 'city', slug: 'montreal' };
    const client = {
      research: vi.fn(async (currentJob: ResearchJob) => {
        if (currentJob.id === job.id) throw new Error('request unavailable');
        return { ...validDossier, id: secondJob.id, kind: secondJob.kind, slug: secondJob.slug };
      }),
    };

    const summary = await runResearch({ jobs: [job, secondJob], client, concurrency: 2, force: false, roots });

    expect(summary).toEqual({ completed: 1, skipped: 0, failed: 1 });
    expect((await ManifestStore.open(roots.manifest)).get(job.id)?.status).toBe('failed');
    expect((await ManifestStore.open(roots.manifest)).get(secondJob.id)?.status).toBe('completed');
  });
});

describe('Perplexity HTTP client', () => {
  it('parses and validates JSON returned by the configured model', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(JSON.stringify(validDossier)));
    const client = new PerplexityClient({ apiKey: 'test-key', model: 'sonar-pro', fetchImpl });

    await expect(client.research(job)).resolves.toEqual(validDossier);

    const request = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body));
    expect(body.model).toBe('sonar-pro');
    const prompt = body.messages.map((message: { content: string }) => message.content).join('\n');
    expect(prompt).toMatch(/JSON only/i);
    expect(prompt).toMatch(/Québec|Canada|municipal/i);
    expect(prompt).toContain('"publishedAt": null');
  });

  it('rejects invalid JSON returned by the API', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse('not-json'));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(job)).rejects.toThrow(/invalid JSON.*service:toiture/i);
  });

  it('rejects API JSON containing fewer than four facts', async () => {
    const content = JSON.stringify({ ...validDossier, facts: validDossier.facts.slice(0, 3) });
    const fetchImpl = vi.fn().mockResolvedValue(perplexityResponse(content));
    const client = new PerplexityClient({ apiKey: 'test-key', fetchImpl });

    await expect(client.research(job)).rejects.toThrow();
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
