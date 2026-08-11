import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import generationConfig from '../pipeline/config/generation.json';
import { buildResearchJobs } from '../pipeline/domain/jobs';
import type { Dossier, ResearchJob } from '../pipeline/domain/schema';
import {
  APPROVED_RESEARCH_CONSULTED_AT,
  APPROVED_RESEARCH_OUTPUT_ROOT,
  approvedResearchOutputPath,
  compileApprovedResearchDossier,
} from '../pipeline/domain/approved-research-compiler';
import { runApprovedResearchCompilerCli } from '../pipeline/scripts/compile-approved-research';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const jobs = buildResearchJobs(generationConfig);
const compilableJobs = jobs.filter(({ researchPolicy }) => (researchPolicy?.approvedSources.length ?? 0) > 0);
const expectedFactCounts = {
  beton: 7,
  electricite: 24,
  excavation: 18,
  maconnerie: 20,
  'revetement-exterieur': 18,
  terrasse: 18,
} as const;

function cloneJob(job: ResearchJob): ResearchJob {
  return structuredClone(job);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('approved research compiler', () => {
  it('compiles every approved claim exactly once in registry order for the six policy services', () => {
    expect(compilableJobs.map(({ slug }) => slug)).toEqual(Object.keys(expectedFactCounts));

    for (const job of compilableJobs) {
      const dossier = compileApprovedResearchDossier(job, APPROVED_RESEARCH_CONSULTED_AT);
      const expectedFacts = job.researchPolicy!.approvedSources.flatMap((source) =>
        source.allowedClaims.map((statement) => ({
          statement,
          sourceLabel: source.label,
          sourceUrl: source.url,
          publishedAt: source.publishedAt,
          consultedAt: '2026-08-11',
          scope: source.scope,
        })),
      );

      expect(dossier).toEqual({ id: job.id, kind: 'service', slug: job.slug, facts: expectedFacts });
      expect(dossier.facts).toHaveLength(expectedFactCounts[job.slug as keyof typeof expectedFactCounts]);
      expect(dossier.facts.map(({ statement }) => statement)).toEqual(
        job.researchPolicy!.approvedSources.flatMap(({ allowedClaims }) => allowedClaims),
      );
      const statements = dossier.facts.map(({ statement }) => statement);
      for (const limit of job.researchPolicy!.approvedSources.flatMap(({ limits }) => limits)) {
        expect(statements).not.toContain(limit);
      }
    }
  });

  it('produces byte-identical JSON for the stable configured consultation date', () => {
    const job = compilableJobs.find(({ slug }) => slug === 'electricite')!;

    const first = `${JSON.stringify(compileApprovedResearchDossier(job, APPROVED_RESEARCH_CONSULTED_AT), null, 2)}\n`;
    const second = `${JSON.stringify(compileApprovedResearchDossier(job, APPROVED_RESEARCH_CONSULTED_AT), null, 2)}\n`;

    expect(APPROVED_RESEARCH_CONSULTED_AT).toBe('2026-08-11');
    expect(first).toBe(second);
  });

  it('rejects a policy source without an allowed claim', () => {
    const job = cloneJob(compilableJobs[0]!);
    job.researchPolicy!.approvedSources[0]!.allowedClaims = [];

    expect(() => compileApprovedResearchDossier(job, APPROVED_RESEARCH_CONSULTED_AT)).toThrow(
      /invalid approved research job/i,
    );
  });

  it('rejects duplicate allowed claims instead of silently suppressing them', () => {
    const job = cloneJob(compilableJobs[0]!);
    job.researchPolicy!.approvedSources[1]!.allowedClaims = [
      job.researchPolicy!.approvedSources[0]!.allowedClaims[0]!,
    ];

    expect(() => compileApprovedResearchDossier(job, APPROVED_RESEARCH_CONSULTED_AT)).toThrow(
      /duplicate allowed claim/i,
    );
  });

  it('rejects an allowed claim that overlaps an excluded topic', () => {
    const job = cloneJob(compilableJobs[0]!);
    job.researchPolicy!.excludedTopics = [job.researchPolicy!.approvedSources[0]!.allowedClaims[0]!];

    expect(() => compileApprovedResearchDossier(job, APPROVED_RESEARCH_CONSULTED_AT)).toThrow(
      /excluded topic overlap/i,
    );
  });

  it('rejects schema-invalid sources before dossier compilation', () => {
    const job = cloneJob(compilableJobs[0]!);
    job.researchPolicy!.approvedSources[0]!.url = 'not-a-url';

    expect(() => compileApprovedResearchDossier(job, APPROVED_RESEARCH_CONSULTED_AT)).toThrow(
      /invalid approved research job/i,
    );
  });

  it('rejects invalid consultation dates', () => {
    expect(() => compileApprovedResearchDossier(compilableJobs[0]!, '2026-8-11')).toThrow(
      /invalid consultation date/i,
    );
  });

  it('does not compile any of the 29 services without approved sources', () => {
    const otherJobs = jobs.filter(({ researchPolicy }) => researchPolicy === undefined);

    expect(otherJobs).toHaveLength(29);
    for (const job of otherJobs) {
      expect(() => compileApprovedResearchDossier(job, APPROVED_RESEARCH_CONSULTED_AT)).toThrow(
        /does not have approved sources/i,
      );
    }
  });
});

describe('approved research compiler CLI', () => {
  it('compiles all six policy jobs offline without an API key or network access', async () => {
    vi.stubEnv('PERPLEXITY_API_KEY', '');
    const fetchImpl = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('network must not be called');
    });
    const writes: Array<{ job: ResearchJob; dossier: Dossier }> = [];

    const exitCode = await runApprovedResearchCompilerCli({
      argv: [],
      jobs,
      writeDossier: async (job, dossier) => writes.push({ job, dossier }),
      logger: { info: vi.fn(), error: vi.fn() },
    });

    expect(exitCode).toBe(0);
    expect(writes.map(({ job }) => job.id)).toEqual(compilableJobs.map(({ id }) => id));
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('targets exactly one approved service ID', async () => {
    const writes: Array<{ job: ResearchJob; dossier: Dossier }> = [];

    const exitCode = await runApprovedResearchCompilerCli({
      argv: ['--id', 'service:beton'],
      jobs,
      writeDossier: async (job, dossier) => writes.push({ job, dossier }),
      logger: { info: vi.fn(), error: vi.fn() },
    });

    expect(exitCode).toBe(0);
    expect(writes.map(({ job }) => job.id)).toEqual(['service:beton']);
  });

  it('rejects a targeted non-policy service without writing anything', async () => {
    const writeDossier = vi.fn();
    const logger = { info: vi.fn(), error: vi.fn() };

    const exitCode = await runApprovedResearchCompilerCli({
      argv: ['--id', 'service:agrandissement'],
      jobs,
      writeDossier,
      logger,
    });

    expect(exitCode).toBe(1);
    expect(writeDossier).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith('Research job "service:agrandissement" does not have approved sources.');
  });

  it('compiles the full batch before writing so an invalid job cannot leave partial output', async () => {
    const invalidJobs = compilableJobs.map(cloneJob);
    invalidJobs.at(-1)!.researchPolicy!.approvedSources[0]!.allowedClaims = [];
    const writeDossier = vi.fn();

    const exitCode = await runApprovedResearchCompilerCli({
      argv: [],
      jobs: invalidJobs,
      writeDossier,
      logger: { info: vi.fn(), error: vi.fn() },
    });

    expect(exitCode).toBe(1);
    expect(writeDossier).not.toHaveBeenCalled();
  });

  it('resolves production output only inside pipeline research services', () => {
    expect(APPROVED_RESEARCH_OUTPUT_ROOT).toBe(join(projectRoot, 'pipeline', 'research', 'services'));
    for (const job of compilableJobs) {
      expect(approvedResearchOutputPath(job)).toBe(join(APPROVED_RESEARCH_OUTPUT_ROOT, `${job.slug}.json`));
    }
  });
});
