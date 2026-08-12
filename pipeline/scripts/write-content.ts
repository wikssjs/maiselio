import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import generationConfig from '../config/generation.json';
import { OpenAIWriter, OpenAIWriterError, type OpenAIWriterOptions } from '../clients/openai';
import { writeJsonAtomic } from '../domain/files';
import { buildWritingJobs } from '../domain/jobs';
import { getLocalPageInventory } from '../domain/local-inventory';
import { ManifestStore } from '../domain/manifest';
import { getMunicipalProfile } from '../domain/municipal-data';
import { runPool } from '../domain/pool';
import {
  dossierSchema,
  type Dossier,
  type GeneratedPage,
  type MunicipalProfile,
  type WritingContext,
  type WritingJob,
} from '../domain/schema';
import {
  claimGeneratedPageSignature,
  generatedPageSignature,
  validateGeneratedPage,
  type PageValidationLimits,
} from '../domain/validate-page';

export type WritingRoots = {
  research: string;
  generated: string;
  manifest: string;
};

export type RunSummary = {
  completed: number;
  skipped: number;
  failed: number;
};

export type WritingClient = {
  write(job: WritingJob, context: WritingContext, signal?: AbortSignal): Promise<unknown>;
};

type ErrorLogger = {
  error(message: string): void;
};

type RunWritingOptions = {
  jobs: readonly WritingJob[];
  writer: WritingClient;
  concurrency: number;
  force: boolean;
  roots?: WritingRoots;
  logger?: ErrorLogger;
};

const projectRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const defaultWritingRoots: WritingRoots = {
  research: join(projectRoot, 'pipeline', 'research'),
  generated: join(projectRoot, 'pipeline', 'generated'),
  manifest: join(projectRoot, 'pipeline', 'logs', 'writing-manifest.json'),
};

export function municipalProfileForWritingJob(job: WritingJob): MunicipalProfile | undefined {
  if (job.kind === 'service') return undefined;
  const profile = getMunicipalProfile(job.territory);
  if (!profile) throw new Error(`Missing municipal profile "${job.territory}" for writing job "${job.id}".`);
  return profile;
}

function generatedOutputPath(roots: WritingRoots, job: WritingJob): string {
  if (job.kind === 'service') return join(roots.generated, 'services', `${job.service}.json`);
  if (job.kind === 'region') return join(roots.generated, 'regions', `${job.territory}.json`);
  if (job.kind === 'city') return join(roots.generated, 'cities', `${job.territory}.json`);
  return join(roots.generated, 'local-pages', `${job.service}--${job.territory}.json`);
}

type DossierReference = Pick<Dossier, 'id' | 'kind' | 'slug'> & { path: string };

function dossierReference(roots: WritingRoots, kind: Dossier['kind'], slug: string): DossierReference {
  const directory = kind === 'service' ? 'services' : kind === 'region' ? 'regions' : 'cities';
  return { id: `${kind}:${slug}`, kind, slug, path: join(roots.research, directory, `${slug}.json`) };
}

function requiredDossierReferences(roots: WritingRoots, job: WritingJob): DossierReference[] {
  if (job.kind === 'service') return [dossierReference(roots, 'service', job.service)];
  if (job.kind === 'region' || job.kind === 'city') return [];
  return [dossierReference(roots, 'service', job.service)];
}

async function loadRequiredDossiers(roots: WritingRoots, job: WritingJob): Promise<Dossier[]> {
  const references = requiredDossierReferences(roots, job);
  const dossiers: Dossier[] = [];

  for (const reference of references) {
    let candidate: unknown;
    try {
      candidate = JSON.parse(await readFile(reference.path, 'utf8'));
    } catch {
      throw new Error(`Missing dossier "${reference.id}" for writing job "${job.id}".`);
    }

    const parsed = dossierSchema.safeParse(candidate);
    if (
      !parsed.success ||
      parsed.data.id !== reference.id ||
      parsed.data.kind !== reference.kind ||
      parsed.data.slug !== reference.slug
    ) {
      throw new Error(`Invalid dossier "${reference.id}" for writing job "${job.id}".`);
    }
    dossiers.push(parsed.data);
  }

  return dossiers;
}

async function completedValidPage(
  store: ManifestStore,
  roots: WritingRoots,
  job: WritingJob,
  limits: PageValidationLimits,
): Promise<GeneratedPage | undefined> {
  if (store.get(job.id)?.status !== 'completed') return undefined;
  try {
    const dossiers = await loadRequiredDossiers(roots, job);
    const municipalProfile = municipalProfileForWritingJob(job);
    return validateWriterOutput(
      JSON.parse(await readFile(generatedOutputPath(roots, job), 'utf8')),
      job,
      limits,
      { dossiers, ...(municipalProfile ? { municipalProfile } : {}) },
    );
  } catch {
    return undefined;
  }
}

function safeErrorMessage(job: WritingJob, error: unknown): string {
  if (error instanceof OpenAIWriterError) return error.message;
  if (error instanceof Error && /^(Missing|Invalid) (?:dossier|municipal profile)\b/.test(error.message)) return error.message;
  return `Writing failed for job "${job.id}".`;
}

function validateWriterOutput(
  candidate: unknown,
  job: WritingJob,
  limits: PageValidationLimits,
  context: WritingContext,
): GeneratedPage {
  const validationLimits = { ...limits, signatures: undefined };
  let page: GeneratedPage;
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate) || !('wordCount' in candidate)) {
    page = validateGeneratedPage(candidate, job, validationLimits);
  } else {
    const { wordCount, ...input } = candidate as Record<string, unknown>;
    page = validateGeneratedPage(input, job, validationLimits);
    if (wordCount !== page.wordCount) {
      throw new Error(`Generated page has an inconsistent derived word count for job "${job.id}".`);
    }
  }

  const allowedSourceUrls = new Set(context.dossiers.flatMap(({ facts }) => facts.map(({ sourceUrl }) => sourceUrl)));
  if (page.sources.some(({ url }) => !allowedSourceUrls.has(url))) {
    throw new Error(`Invalid generated source for writing job "${job.id}".`);
  }
  if (
    job.kind !== 'service' &&
    (!context.municipalProfile ||
      !page.dataProvenance ||
      page.dataProvenance.label !== context.municipalProfile.provenanceLabel ||
      page.dataProvenance.censusYear !== context.municipalProfile.censusYear)
  ) {
    throw new Error(`Invalid data provenance for writing job "${job.id}".`);
  }

  if (limits.signatures) claimGeneratedPageSignature(page, limits.signatures, job.id);
  return page;
}

export async function runWriting({
  jobs,
  writer,
  concurrency,
  force,
  roots = defaultWritingRoots,
  logger = console,
}: RunWritingOptions): Promise<RunSummary> {
  const store = await ManifestStore.open(roots.manifest);
  const signatures = new Set<string>();
  const pendingJobs: WritingJob[] = [];
  let skipped = 0;

  for (const job of jobs) {
    if (!force && (await completedValidPage(store, roots, job, { ...job.wordRange, signatures }))) {
      skipped += 1;
    } else {
      pendingJobs.push(job);
    }
  }

  const settled = await runPool(pendingJobs, concurrency, async (job) => {
    let claimedSignature: string | undefined;
    try {
      await store.set(job.id, { status: 'pending', updatedAt: new Date().toISOString() });
      const dossiers = await loadRequiredDossiers(roots, job);
      const municipalProfile = municipalProfileForWritingJob(job);
      const context: WritingContext = {
        dossiers,
        ...(municipalProfile ? { municipalProfile } : {}),
      };
      const candidate = await writer.write(job, context);
      const page = validateWriterOutput(candidate, job, { ...job.wordRange, signatures }, context);
      claimedSignature = generatedPageSignature(page);
      await writeJsonAtomic(generatedOutputPath(roots, job), page);
      await store.set(job.id, { status: 'completed', updatedAt: new Date().toISOString() });
    } catch (error) {
      if (claimedSignature) signatures.delete(claimedSignature);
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

type RunWritingCliOptions = {
  argv?: readonly string[];
  env?: NodeJS.ProcessEnv;
  jobs?: readonly WritingJob[];
  roots?: WritingRoots;
  logger?: CliLogger;
  clientFactory?: (options: OpenAIWriterOptions) => WritingClient;
};

function parseArguments(argv: readonly string[]): { id?: string; force: boolean } {
  let id: string | undefined;
  let force = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--force') {
      force = true;
    } else if (argument === '--id') {
      id = argv[index + 1];
      if (!id || id.startsWith('--')) throw new Error('--id requires a writing job ID.');
      index += 1;
    } else {
      throw new Error(`Unknown argument "${argument}".`);
    }
  }
  return { id, force };
}

export async function runWritingCli({
  argv = process.argv.slice(2),
  env = process.env,
  jobs = buildWritingJobs(generationConfig, getLocalPageInventory()),
  roots = defaultWritingRoots,
  logger = console,
  clientFactory = (options) => new OpenAIWriter(options),
}: RunWritingCliOptions = {}): Promise<number> {
  let parsed: { id?: string; force: boolean };
  try {
    parsed = parseArguments(argv);
  } catch (error) {
    logger.error(error instanceof Error ? error.message : 'Invalid writing arguments.');
    return 1;
  }

  const selectedJobs = parsed.id ? jobs.filter(({ id }) => id === parsed.id) : [...jobs];
  if (parsed.id && selectedJobs.length === 0) {
    logger.error(`Unknown writing job ID "${parsed.id}".`);
    return 1;
  }

  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    logger.error('OPENAI_API_KEY is required. Set it in your environment and run content:write again.');
    return 1;
  }

  const modelEnvironment = generationConfig.models.openai.environment;
  const model = env[modelEnvironment]?.trim() || generationConfig.models.openai.default;
  const writer = clientFactory({ apiKey, model });
  const summary = await runWriting({
    jobs: selectedJobs,
    writer,
    concurrency: generationConfig.openaiConcurrency,
    force: parsed.force,
    roots,
    logger,
  });
  logger.info?.(`Writing complete: ${summary.completed} completed, ${summary.skipped} skipped, ${summary.failed} failed.`);
  return summary.failed === 0 ? 0 : 1;
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  process.exitCode = await runWritingCli();
}
