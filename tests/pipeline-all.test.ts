import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import generationConfig from '../pipeline/config/generation.json';
import localPages from '../src/content/local-pages.json';
import { buildResearchJobs, buildWritingJobs } from '../pipeline/domain/jobs';
import type {
  Dossier,
  GeneratedPageInput,
  ResearchJob,
  WritingContext,
  WritingJob,
} from '../pipeline/domain/schema';
import { getMunicipalProfile } from '../pipeline/domain/municipal-data';
import { runAll, runAllCli, type RunAllRoots } from '../pipeline/scripts/generate-all';

const temporaryDirectories: string[] = [];

const missingServiceIds = [
  'service:agrandissement',
  'service:beton',
  'service:calfeutrage',
  'service:ceramique',
  'service:chauffage',
  'service:cloture',
  'service:cuisine',
  'service:decontamination',
  'service:drain-francais',
  'service:electricite',
  'service:emondage',
  'service:excavation',
  'service:extermination',
  'service:fosse-septique',
  'service:foyer',
  'service:gouttieres',
  'service:isolation',
  'service:maconnerie',
  'service:nettoyage-conduits',
  'service:pavage',
  'service:paysagement',
  'service:peinture',
  'service:piscine',
  'service:plancher',
  'service:plomberie',
  'service:porte-garage',
  'service:portes-fenetres',
  'service:revetement-exterieur',
  'service:salle-de-bain',
  'service:sous-sol',
  'service:terrasse',
] as const;

const approvedServiceIds = [
  'service:fondations',
  'service:inspection-batiment',
  'service:thermopompe',
  'service:toiture',
] as const;

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

async function createRoots(): Promise<RunAllRoots> {
  const directory = await mkdtemp(join(tmpdir(), 'maiselio-all-'));
  temporaryDirectories.push(directory);
  return {
    research: join(directory, 'research'),
    generated: join(directory, 'generated'),
    researchManifest: join(directory, 'logs', 'research-manifest.json'),
    writingManifest: join(directory, 'logs', 'writing-manifest.json'),
  };
}

function dossierFor(job: ResearchJob): Dossier {
  return {
    ...job,
    facts: Array.from({ length: 4 }, (_, index) => ({
      statement: `Fait public documente ${index + 1} pour le travail ${job.id}.`,
      sourceLabel: `Source publique ${index + 1}`,
      sourceUrl: `https://fixture.example/${job.kind}/${job.slug}/${index + 1}`,
      publishedAt: null,
      consultedAt: '2026-08-10',
      scope: 'Quebec',
    })),
  };
}

function pageFor(job: WritingJob): GeneratedPageInput {
  const profile = job.kind === 'service' ? undefined : getMunicipalProfile(job.territory);
  return {
    id: job.id,
    kind: job.kind,
    service: job.service,
    territory: job.territory,
    title: `Guide complet et documente pour ${job.id}`,
    description: `Description pratique et documentee de la page ${job.id} pour les proprietaires du Quebec.`,
    intro: `Introduction propre au travail ${job.id}. ${Array.from({ length: job.wordRange.min }, () => 'contenu').join(' ')}`,
    sections: Array.from({ length: 4 }, (_, index) => ({
      heading: `Etape documentee ${index + 1} pour ${job.id}`,
      body: 'Cette section explique les verifications utiles et les questions a poser avant de choisir un professionnel qualifie.',
    })),
    faqs: Array.from({ length: 3 }, (_, index) => ({
      question: `Quelle verification effectuer en priorite ${index + 1}?`,
      answer: 'Il faut confirmer la portee du mandat, les documents requis et les limites du devis avant les travaux.',
    })),
    sources:
      job.kind === 'region' || job.kind === 'city'
        ? []
        : [
            {
              label: 'Source publique A',
              url: `https://fixture.example/service/${job.service}/1`,
              consultedAt: '2026-08-10',
            },
            {
              label: 'Source publique B',
              url: `https://fixture.example/service/${job.service}/2`,
              consultedAt: '2026-08-10',
            },
          ],
    ...(profile ? { dataProvenance: { label: profile.provenanceLabel, censusYear: profile.censusYear } } : {}),
  } as GeneratedPageInput;
}

describe('complete content pipeline', () => {
  it('runs research before writing and resumes completed work', async () => {
    const roots = await createRoots();
    const research = vi.fn(async (job: ResearchJob) => dossierFor(job));
    const write = vi.fn(
      async (
        job: WritingJob,
        _context: WritingContext,
        _signal?: AbortSignal,
      ) => pageFor(job),
    );

    const first = await runAll({
      clients: { perplexity: { research }, openai: { write } },
      roots,
      concurrency: { perplexity: 2, openai: 3 },
    });

    expect(first.research).toEqual({ completed: 35, skipped: 0, failed: 0 });
    expect(first.writing).toEqual({ completed: 62, skipped: 0, failed: 0 });
    expect(research).toHaveBeenCalledTimes(35);
    expect(write).toHaveBeenCalledTimes(62);
    expect(write.mock.calls.find(([job]) => job.id === 'service:toiture')?.[1]).toMatchObject({
      dossiers: [{ id: 'service:toiture' }],
    });
    expect(write.mock.calls.find(([job]) => job.id === 'city:montreal')?.[1]).toMatchObject({
      dossiers: [],
      municipalProfile: {
      slug: 'montreal',
      censusYear: 2021,
      },
    });
    expect(write.mock.calls.find(([job]) => job.id === 'region:montreal-region')?.[1]).toMatchObject({
      dossiers: [],
      municipalProfile: {
      slug: 'montreal-region',
      censusYear: 2021,
      },
    });
    expect(write.mock.calls.find(([job]) => job.id === 'local:toiture:montreal')?.[1]).toMatchObject({
      dossiers: [{ id: 'service:toiture' }],
      municipalProfile: {
      slug: 'montreal',
      censusYear: 2021,
      },
    });

    const failingIfCalledClients = {
      perplexity: { research: vi.fn(() => Promise.reject(new Error('research should have resumed'))) },
      openai: { write: vi.fn(() => Promise.reject(new Error('writing should have resumed'))) },
    };
    const second = await runAll({
      clients: failingIfCalledClients,
      roots,
      concurrency: { perplexity: 2, openai: 3 },
    });

    expect(second.research).toEqual({ completed: 0, skipped: 35, failed: 0 });
    expect(second.writing).toEqual({ completed: 0, skipped: 62, failed: 0 });
    expect(failingIfCalledClients.perplexity.research).not.toHaveBeenCalled();
    expect(failingIfCalledClients.openai.write).not.toHaveBeenCalled();
  });

  it('never calls the writer for pages whose required dossier failed', async () => {
    const roots = await createRoots();
    const researchJobs = buildResearchJobs(generationConfig).filter(({ id }) =>
      id === 'service:toiture',
    );
    const writingJobs = buildWritingJobs(generationConfig, localPages).filter(({ id }) =>
      ['service:toiture', 'city:montreal', 'local:toiture:montreal'].includes(id),
    );
    await mkdir(join(roots.research, 'services'), { recursive: true });
    await writeFile(
      join(roots.research, 'services', 'toiture.json'),
      JSON.stringify(dossierFor(researchJobs.find(({ id }) => id === 'service:toiture')!)),
      'utf8',
    );
    const write = vi.fn(async (job: WritingJob) => pageFor(job));

    const result = await runAll({
      clients: {
        perplexity: {
          research: vi.fn(async (job: ResearchJob) => {
            if (job.id === 'service:toiture') throw new Error('fixture research failure');
            return dossierFor(job);
          }),
        },
        openai: { write },
      },
      roots,
      jobs: { research: researchJobs, writing: writingJobs },
      concurrency: { perplexity: 2, openai: 3 },
      logger: { error: vi.fn() },
    });

    expect(result.research).toEqual({ completed: 0, skipped: 0, failed: 1 });
    expect(result.writing).toEqual({ completed: 1, skipped: 0, failed: 2 });
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]?.[0].id).toBe('city:montreal');
  });

  it('reports the exact paid gates from committed outputs without keys, clients, or writes', async () => {
    const logger = { info: vi.fn(), error: vi.fn() };
    const execute = vi.fn(async () => {
      throw new Error('dry-run must not execute the content pipeline');
    });
    const env = new Proxy({} as NodeJS.ProcessEnv, {
      get(_target, property) {
        if (property === 'PERPLEXITY_API_KEY' || property === 'OPENAI_API_KEY') {
          throw new Error(`dry-run read forbidden environment key ${String(property)}`);
        }
        return undefined;
      },
    });

    const exitCode = await runAllCli({ argv: ['--dry-run'], env, logger, execute });

    expect(exitCode).toBe(0);
    expect(execute).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledOnce();
    expect(JSON.parse(logger.info.mock.calls[0]![0])).toEqual({
      offline: true,
      networkCalls: 0,
      researchMissing: missingServiceIds,
      researchSkipped: approvedServiceIds,
      serviceWritingMissing: missingServiceIds,
      serviceWritingSkipped: approvedServiceIds,
      localWritingMissing: [],
      localWritingSkipped: [
        'local:toiture:montreal',
        'local:toiture:quebec',
        'local:toiture:laval',
        'local:toiture:monteregie',
        'local:toiture:capitale-nationale',
        'local:thermopompe:montreal',
        'local:thermopompe:quebec',
        'local:thermopompe:monteregie',
        'local:thermopompe:capitale-nationale',
        'local:fondations:montreal',
        'local:fondations:laval',
        'local:fondations:monteregie',
        'local:fondations:laurentides',
        'local:inspection-batiment:montreal',
        'local:inspection-batiment:quebec',
        'local:inspection-batiment:gatineau',
      ],
      models: { research: 'sonar-deep-research', writing: 'gpt-5.6-luna' },
      workers: { research: 8, writing: 300 },
      approvals: {
        research: 'required',
        serviceWriting: 'required-separately',
        localWriting: 'not-approved',
      },
      commands: {
        research: missingServiceIds.map((id) => `npm.cmd run content:research -- --id ${id}`),
        serviceWriting: missingServiceIds.map((id) => `npm.cmd run content:write -- --id ${id}`),
        localWriting: [],
      },
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('prints only stage totals and failed job IDs', async () => {
    const roots = await createRoots();
    const logger = { info: vi.fn(), error: vi.fn() };
    const execute = vi.fn(async (options: Parameters<typeof runAll>[0]) => {
      options.logger?.error('Research failed for job "service:toiture".');
      options.logger?.error('Missing dossier "service:toiture" for writing job "local:toiture:montreal".');
      return {
        research: { completed: 3, skipped: 0, failed: 1 },
        writing: { completed: 29, skipped: 0, failed: 2 },
      };
    });

    const exitCode = await runAllCli({
      argv: [],
      env: { PERPLEXITY_API_KEY: 'test-perplexity-key', OPENAI_API_KEY: 'test-openai-key' },
      roots,
      logger,
      execute,
    });

    expect(exitCode).toBe(1);
    expect(logger.info.mock.calls.map(([message]) => message)).toEqual([
      'Research: 3 completed, 0 skipped, 1 failed',
      'Writing: 29 completed, 0 skipped, 2 failed',
    ]);
    expect(logger.error.mock.calls.map(([message]) => message)).toEqual([
      'local:toiture:montreal',
      'service:toiture',
    ]);
  });
});
