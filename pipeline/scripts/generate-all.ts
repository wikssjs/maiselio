import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import generationConfig from '../config/generation.json';
import researchFixture from '../fixtures/research/dossier.json';
import generatedFixture from '../fixtures/generated/page.json';
import localPages from '../../src/content/local-pages.json';
import { OpenAIWriter } from '../clients/openai';
import { PerplexityClient } from '../clients/perplexity';
import { buildResearchJobs, buildWritingJobs } from '../domain/jobs';
import { manifestSchema, type ResearchJob, type WritingJob } from '../domain/schema';
import {
  defaultResearchRoots,
  resolvePerplexityTimeoutMs,
  runResearch,
  type ResearchClient,
  type RunSummary,
} from './research';
import {
  defaultWritingRoots,
  runWriting,
  type WritingClient,
} from './write-content';

export type RunAllRoots = {
  research: string;
  generated: string;
  researchManifest: string;
  writingManifest: string;
};

export type RunAllClients = {
  perplexity: ResearchClient;
  openai: WritingClient;
};

export type RunAllOptions = {
  clients: RunAllClients;
  roots?: RunAllRoots;
  concurrency: { perplexity: number; openai: number };
  jobs?: { research: readonly ResearchJob[]; writing: readonly WritingJob[] };
  force?: boolean;
  logger?: { error(message: string): void };
};

type CliLogger = {
  info(message: string): void;
  error(message: string): void;
};

type RunAllCliOptions = {
  argv?: readonly string[];
  env?: NodeJS.ProcessEnv;
  roots?: RunAllRoots;
  logger?: CliLogger;
  execute?: typeof runAll;
};

export const defaultRunAllRoots: RunAllRoots = {
  research: defaultResearchRoots.research,
  generated: defaultWritingRoots.generated,
  researchManifest: defaultResearchRoots.manifest,
  writingManifest: defaultWritingRoots.manifest,
};

async function failedResearchJobIds(path: string): Promise<Set<string>> {
  const manifest = manifestSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  return new Set(
    Object.entries(manifest)
      .filter(([, entry]) => entry.status === 'failed')
      .map(([id]) => id),
  );
}

export async function runAll({
  clients,
  roots = defaultRunAllRoots,
  concurrency,
  jobs = {
    research: buildResearchJobs(generationConfig),
    writing: buildWritingJobs(generationConfig, localPages),
  },
  force = false,
  logger = console,
}: RunAllOptions): Promise<{ research: RunSummary; writing: RunSummary }> {
  const research = await runResearch({
    jobs: jobs.research,
    client: clients.perplexity,
    concurrency: concurrency.perplexity,
    force,
    roots: { research: roots.research, manifest: roots.researchManifest },
    logger,
  });
  const failedDossiers = research.failed > 0 ? await failedResearchJobIds(roots.researchManifest) : new Set<string>();
  const writing = await runWriting({
    jobs: jobs.writing,
    writer: {
      async write(job, context, signal) {
        const failedDossier = context.dossiers.find(({ id }) => failedDossiers.has(id));
        if (failedDossier) {
          throw new Error(`Invalid dossier "${failedDossier.id}" for writing job "${job.id}".`);
        }
        return clients.openai.write(job, context, signal);
      },
    },
    concurrency: concurrency.openai,
    force,
    roots: { research: roots.research, generated: roots.generated, manifest: roots.writingManifest },
    logger,
  });

  return { research, writing };
}

function fixtureClients(): RunAllClients {
  return {
    perplexity: {
      async research(job) {
        return {
          id: job.id,
          kind: job.kind,
          slug: job.slug,
          facts: researchFixture.facts.map((fact) => ({
            ...fact,
            statement: `${fact.statement} Dossier ${job.id}.`,
            consultedAt: researchFixture.consultedAt,
          })),
        };
      },
    },
    openai: {
      async write(job, context) {
        return {
          id: job.id,
          kind: job.kind,
          service: job.service,
          territory: job.territory,
          title: `${generatedFixture.title} - ${job.id}`,
          description: `${generatedFixture.description} Page ${job.id}.`,
          intro: `${generatedFixture.intro} Page ${job.id}. ${Array.from(
            { length: job.wordRange.min },
            () => generatedFixture.paddingWord,
          ).join(' ')}`,
          sections: generatedFixture.sections.map((section, index) => ({
            heading: `${section.heading} ${index + 1} - ${job.id}`,
            body: section.body,
          })),
          faqs: generatedFixture.faqs,
          sources: job.kind === 'region' || job.kind === 'city' ? [] : generatedFixture.sources,
          ...(context.municipalProfile
            ? {
                dataProvenance: {
                  label: context.municipalProfile.provenanceLabel,
                  censusYear: context.municipalProfile.censusYear,
                },
              }
            : {}),
        };
      },
    },
  };
}

function parseArguments(argv: readonly string[]): { dryRun: boolean; force: boolean } {
  let dryRun = false;
  let force = false;

  for (const argument of argv) {
    if (argument === '--dry-run') dryRun = true;
    else if (argument === '--force') force = true;
    else throw new Error(`Unknown argument "${argument}".`);
  }
  return { dryRun, force };
}

function failedJobId(message: string): string | undefined {
  return message.match(/(?:writing job|job) "([^"]+)"/i)?.[1];
}

function printSummary(logger: CliLogger, label: string, summary: RunSummary): void {
  logger.info(`${label}: ${summary.completed} completed, ${summary.skipped} skipped, ${summary.failed} failed`);
}

export async function runAllCli({
  argv = process.argv.slice(2),
  env = process.env,
  roots = defaultRunAllRoots,
  logger = console,
  execute = runAll,
}: RunAllCliOptions = {}): Promise<number> {
  let parsed: { dryRun: boolean; force: boolean };
  try {
    parsed = parseArguments(argv);
  } catch (error) {
    logger.error(error instanceof Error ? error.message : 'Invalid content pipeline arguments.');
    return 1;
  }

  let runRoots = roots;
  let dryRunDirectory: string | undefined;
  let clients: RunAllClients;

  if (parsed.dryRun) {
    dryRunDirectory = await mkdtemp(join(tmpdir(), 'maiselio-content-dry-run-'));
    runRoots = {
      research: join(dryRunDirectory, 'research'),
      generated: join(dryRunDirectory, 'generated'),
      researchManifest: join(dryRunDirectory, 'logs', 'research-manifest.json'),
      writingManifest: join(dryRunDirectory, 'logs', 'writing-manifest.json'),
    };
    clients = fixtureClients();
  } else {
    const perplexityApiKey = env.PERPLEXITY_API_KEY?.trim();
    const openAIApiKey = env.OPENAI_API_KEY?.trim();
    if (!perplexityApiKey || !openAIApiKey) {
      logger.error('PERPLEXITY_API_KEY and OPENAI_API_KEY are required for content:all.');
      return 1;
    }
    let perplexityTimeoutMs: number;
    try {
      perplexityTimeoutMs = resolvePerplexityTimeoutMs(env);
    } catch (error) {
      logger.error(error instanceof Error ? error.message : 'Invalid Perplexity timeout.');
      return 1;
    }
    clients = {
      perplexity: new PerplexityClient({
        apiKey: perplexityApiKey,
        model:
          env[generationConfig.models.perplexity.environment]?.trim() ||
          generationConfig.models.perplexity.default,
        timeoutMs: perplexityTimeoutMs,
      }),
      openai: new OpenAIWriter({
        apiKey: openAIApiKey,
        model: env[generationConfig.models.openai.environment]?.trim() || generationConfig.models.openai.default,
      }),
    };
  }

  const failedIds = new Set<string>();
  try {
    const result = await execute({
      clients,
      roots: runRoots,
      concurrency: {
        perplexity: generationConfig.perplexityConcurrency,
        openai: generationConfig.openaiConcurrency,
      },
      force: parsed.force,
      logger: {
        error(message) {
          const id = failedJobId(message);
          if (id) failedIds.add(id);
        },
      },
    });

    printSummary(logger, 'Research', result.research);
    printSummary(logger, 'Writing', result.writing);
    for (const id of [...failedIds].sort()) logger.error(id);
    return result.research.failed === 0 && result.writing.failed === 0 ? 0 : 1;
  } finally {
    if (dryRunDirectory) await rm(dryRunDirectory, { recursive: true, force: true });
  }
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  process.exitCode = await runAllCli();
}
