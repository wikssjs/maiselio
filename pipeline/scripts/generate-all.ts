import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import generationConfig from '../config/generation.json';
import { OpenAIWriter } from '../clients/openai';
import { PerplexityClient } from '../clients/perplexity';
import { buildResearchJobs, buildWritingJobs } from '../domain/jobs';
import { getLocalPageInventory } from '../domain/local-inventory';
import {
  dossierSchema,
  generatedPageSchema,
  manifestSchema,
  type ResearchJob,
  type WritingJob,
} from '../domain/schema';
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

export type DryRunPlan = {
  offline: true;
  networkCalls: 0;
  researchMissing: string[];
  researchSkipped: string[];
  serviceWritingMissing: string[];
  serviceWritingSkipped: string[];
  localWritingMissing: string[];
  localWritingSkipped: string[];
  models: { research: string; writing: string };
  workers: { research: number; writing: number };
  approvals: {
    research: 'required';
    serviceWriting: 'required-separately';
    localWriting: 'not-approved';
  };
  commands: {
    research: string[];
    serviceWriting: string[];
    localWriting: string[];
  };
};

async function hasResearchOutput(root: string, job: ResearchJob): Promise<boolean> {
  try {
    const parsed = dossierSchema.safeParse(
      JSON.parse(await readFile(join(root, 'services', `${job.slug}.json`), 'utf8')),
    );
    return (
      parsed.success &&
      parsed.data.id === job.id &&
      parsed.data.kind === job.kind &&
      parsed.data.slug === job.slug
    );
  } catch {
    return false;
  }
}

async function hasWritingOutput(root: string, job: WritingJob): Promise<boolean> {
  const path =
    job.kind === 'service'
      ? join(root, 'services', `${job.service}.json`)
      : join(root, 'local-pages', `${job.service}--${job.territory}.json`);
  try {
    const candidate = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
    const { wordCount, ...input } = candidate;
    const parsed = generatedPageSchema.safeParse(input);
    return (
      parsed.success &&
      parsed.data.wordCount === wordCount &&
      parsed.data.id === job.id &&
      parsed.data.kind === job.kind &&
      parsed.data.service === job.service &&
      parsed.data.territory === job.territory
    );
  } catch {
    return false;
  }
}

async function partitionJobIds<T>(
  jobs: readonly T[],
  hasOutput: (job: T) => Promise<boolean>,
  getId: (job: T) => string,
): Promise<{ missing: string[]; skipped: string[] }> {
  const outputStates = await Promise.all(jobs.map(hasOutput));
  return jobs.reduce<{ missing: string[]; skipped: string[] }>(
    (result, job, index) => {
      result[outputStates[index] ? 'skipped' : 'missing'].push(getId(job));
      return result;
    },
    { missing: [], skipped: [] },
  );
}

export async function buildDryRunPlan({
  roots = defaultRunAllRoots,
  jobs = {
    research: buildResearchJobs(generationConfig),
    writing: buildWritingJobs(generationConfig, getLocalPageInventory()),
  },
}: {
  roots?: RunAllRoots;
  jobs?: { research: readonly ResearchJob[]; writing: readonly WritingJob[] };
} = {}): Promise<DryRunPlan> {
  const serviceWritingJobs = jobs.writing.filter((job) => job.kind === 'service');
  const localWritingJobs = jobs.writing.filter((job) => job.kind === 'local');
  const [research, serviceWriting, localWriting] = await Promise.all([
    partitionJobIds(jobs.research, (job) => hasResearchOutput(roots.research, job), (job) => job.id),
    partitionJobIds(serviceWritingJobs, (job) => hasWritingOutput(roots.generated, job), (job) => job.id),
    partitionJobIds(localWritingJobs, (job) => hasWritingOutput(roots.generated, job), (job) => job.id),
  ]);

  return {
    offline: true,
    networkCalls: 0,
    researchMissing: research.missing,
    researchSkipped: research.skipped,
    serviceWritingMissing: serviceWriting.missing,
    serviceWritingSkipped: serviceWriting.skipped,
    localWritingMissing: localWriting.missing,
    localWritingSkipped: localWriting.skipped,
    models: {
      research: generationConfig.models.perplexity.default,
      writing: generationConfig.models.openai.default,
    },
    workers: {
      research: generationConfig.perplexityConcurrency,
      writing: generationConfig.openaiConcurrency,
    },
    approvals: {
      research: 'required',
      serviceWriting: 'required-separately',
      localWriting: 'not-approved',
    },
    commands: {
      research: research.missing.map((id) => `npm.cmd run content:research -- --id ${id}`),
      serviceWriting: serviceWriting.missing.map((id) => `npm.cmd run content:write -- --id ${id}`),
      localWriting: localWriting.missing.map((id) => `npm.cmd run content:write -- --id ${id}`),
    },
  };
}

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
    writing: buildWritingJobs(generationConfig, getLocalPageInventory()),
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

  if (parsed.dryRun) {
    logger.info(JSON.stringify(await buildDryRunPlan({ roots }), null, 2));
    return 0;
  }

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
  const clients: RunAllClients = {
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

  const failedIds = new Set<string>();
  const result = await execute({
    clients,
    roots,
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
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  process.exitCode = await runAllCli();
}
