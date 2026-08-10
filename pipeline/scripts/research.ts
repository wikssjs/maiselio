import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import generationConfig from '../config/generation.json';
import { PerplexityClient, PerplexityClientError, type PerplexityClientOptions } from '../clients/perplexity';
import { writeJsonAtomic } from '../domain/files';
import { buildResearchJobs } from '../domain/jobs';
import { ManifestStore } from '../domain/manifest';
import { runPool } from '../domain/pool';
import { dossierSchema, type Dossier, type ResearchJob } from '../domain/schema';
import { territorialScopeReason } from '../domain/territories';

export type ResearchRoots = {
  research: string;
  manifest: string;
};

export type RunSummary = {
  completed: number;
  skipped: number;
  failed: number;
};

export type ResearchClient = {
  research(job: ResearchJob, signal?: AbortSignal): Promise<unknown>;
};

type ErrorLogger = {
  error(message: string): void;
};

type RunResearchOptions = {
  jobs: readonly ResearchJob[];
  client: ResearchClient;
  concurrency: number;
  force: boolean;
  roots?: ResearchRoots;
  logger?: ErrorLogger;
};

const projectRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const defaultResearchRoots: ResearchRoots = {
  research: join(projectRoot, 'pipeline', 'research'),
  manifest: join(projectRoot, 'pipeline', 'logs', 'manifest.json'),
};

function outputPath(roots: ResearchRoots, job: ResearchJob): string {
  const directory = job.kind === 'service' ? 'services' : job.kind === 'region' ? 'regions' : 'cities';
  return join(roots.research, directory, `${job.slug}.json`);
}

function isDossierForJob(candidate: unknown, job: ResearchJob): candidate is Dossier {
  const result = dossierSchema.safeParse(candidate);
  return (
    result.success &&
    result.data.id === job.id &&
    result.data.kind === job.kind &&
    result.data.slug === job.slug &&
    territorialScopeReason(result.data, job) === undefined
  );
}

async function hasCompletedValidDossier(store: ManifestStore, roots: ResearchRoots, job: ResearchJob): Promise<boolean> {
  if (store.get(job.id)?.status !== 'completed') return false;

  try {
    return isDossierForJob(JSON.parse(await readFile(outputPath(roots, job), 'utf8')), job);
  } catch {
    return false;
  }
}

function safeErrorMessage(job: ResearchJob, error: unknown): string {
  if (error instanceof PerplexityClientError) return error.message;
  return `Research failed for job "${job.id}".`;
}

export async function runResearch({
  jobs,
  client,
  concurrency,
  force,
  roots = defaultResearchRoots,
  logger = console,
}: RunResearchOptions): Promise<RunSummary> {
  const store = await ManifestStore.open(roots.manifest);
  const pendingJobs: ResearchJob[] = [];
  let skipped = 0;

  for (const job of jobs) {
    if (!force && (await hasCompletedValidDossier(store, roots, job))) {
      skipped += 1;
    } else {
      pendingJobs.push(job);
    }
  }

  const settled = await runPool(pendingJobs, concurrency, async (job) => {
    try {
      await store.set(job.id, { status: 'pending', updatedAt: new Date().toISOString() });
      const candidate = await client.research(job);
      const dossier = dossierSchema.parse(candidate);
      if (!isDossierForJob(dossier, job)) throw new Error('Dossier does not match its research job.');
      const scopeReason = territorialScopeReason(dossier, job);
      if (scopeReason) {
        throw new PerplexityClientError(
          `Perplexity returned an invalid territorial scope for research "${job.id}" (${scopeReason}).`,
        );
      }

      await writeJsonAtomic(outputPath(roots, job), dossier);
      await store.set(job.id, { status: 'completed', updatedAt: new Date().toISOString() });
    } catch (error) {
      const message = safeErrorMessage(job, error);
      await store.set(job.id, { status: 'failed', updatedAt: new Date().toISOString(), error: message });
      logger.error(message);
      throw error;
    }
  });

  const completed = settled.filter(({ status }) => status === 'completed').length;
  return { completed, skipped, failed: settled.length - completed };
}

type CliLogger = ErrorLogger & { info?(message: string): void };

type RunResearchCliOptions = {
  argv?: readonly string[];
  env?: NodeJS.ProcessEnv;
  jobs?: readonly ResearchJob[];
  roots?: ResearchRoots;
  logger?: CliLogger;
  clientFactory?: (options: PerplexityClientOptions) => ResearchClient;
};

export function resolvePerplexityTimeoutMs(env: NodeJS.ProcessEnv): number {
  const rawTimeout = env.PERPLEXITY_TIMEOUT_MS;
  if (rawTimeout === undefined) return generationConfig.perplexityTimeoutMs;

  const normalized = rawTimeout.trim();
  if (!/^\d+$/u.test(normalized)) throw new Error('PERPLEXITY_TIMEOUT_MS must be a positive integer.');
  const timeoutMs = Number(normalized);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error('PERPLEXITY_TIMEOUT_MS must be a positive integer.');
  }
  return timeoutMs;
}

function parseArguments(argv: readonly string[]): { id?: string; force: boolean } {
  let id: string | undefined;
  let force = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--force') {
      force = true;
    } else if (argument === '--id') {
      id = argv[index + 1];
      if (!id || id.startsWith('--')) throw new Error('--id requires a research job ID.');
      index += 1;
    } else {
      throw new Error(`Unknown argument "${argument}".`);
    }
  }

  return { id, force };
}

export async function runResearchCli({
  argv = process.argv.slice(2),
  env = process.env,
  jobs = buildResearchJobs(generationConfig),
  roots = defaultResearchRoots,
  logger = console,
  clientFactory = (options) => new PerplexityClient(options),
}: RunResearchCliOptions = {}): Promise<number> {
  let parsed: { id?: string; force: boolean };
  try {
    parsed = parseArguments(argv);
  } catch (error) {
    logger.error(error instanceof Error ? error.message : 'Invalid research arguments.');
    return 1;
  }

  const selectedJobs = parsed.id ? jobs.filter(({ id }) => id === parsed.id) : [...jobs];
  if (parsed.id && selectedJobs.length === 0) {
    logger.error(`Unknown research job ID "${parsed.id}".`);
    return 1;
  }

  const apiKey = env.PERPLEXITY_API_KEY?.trim();
  if (!apiKey) {
    logger.error('PERPLEXITY_API_KEY is required. Set it in your environment and run content:research again.');
    return 1;
  }

  const modelEnvironment = generationConfig.models.perplexity.environment;
  const model = env[modelEnvironment]?.trim() || generationConfig.models.perplexity.default;
  let timeoutMs: number;
  try {
    timeoutMs = resolvePerplexityTimeoutMs(env);
  } catch (error) {
    logger.error(error instanceof Error ? error.message : 'Invalid Perplexity timeout.');
    return 1;
  }
  const client = clientFactory({ apiKey, model, timeoutMs });
  const summary = await runResearch({
    jobs: selectedJobs,
    client,
    concurrency: generationConfig.perplexityConcurrency,
    force: parsed.force,
    roots,
    logger,
  });

  logger.info?.(
    `Research complete: ${summary.completed} completed, ${summary.skipped} skipped, ${summary.failed} failed.`,
  );
  return summary.failed === 0 ? 0 : 1;
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  process.exitCode = await runResearchCli();
}
