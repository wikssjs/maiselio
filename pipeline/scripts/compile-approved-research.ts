import { pathToFileURL } from 'node:url';
import generationConfig from '../config/generation.json';
import {
  APPROVED_RESEARCH_CONSULTED_AT,
  approvedResearchOutputPath,
  compileApprovedResearchDossier,
} from '../domain/approved-research-compiler';
import { writeJsonAtomic } from '../domain/files';
import { buildResearchJobs } from '../domain/jobs';
import type { Dossier, ResearchJob } from '../domain/schema';

type CompilerLogger = {
  info(message: string): void;
  error(message: string): void;
};

type DossierWriter = (job: ResearchJob, dossier: Dossier) => Promise<unknown>;

type RunApprovedResearchCompilerCliOptions = {
  argv?: readonly string[];
  jobs?: readonly ResearchJob[];
  writeDossier?: DossierWriter;
  logger?: CompilerLogger;
};

function parseArguments(argv: readonly string[]): { id?: string } {
  if (argv.length === 0) return {};
  if (argv.length === 2 && argv[0] === '--id' && argv[1] && !argv[1].startsWith('--')) return { id: argv[1] };
  throw new Error('Usage: content:compile-approved-research [--id service:<slug>].');
}

async function writeProductionDossier(job: ResearchJob, dossier: Dossier): Promise<void> {
  await writeJsonAtomic(approvedResearchOutputPath(job), dossier);
}

export async function runApprovedResearchCompilerCli({
  argv = process.argv.slice(2),
  jobs = buildResearchJobs(generationConfig),
  writeDossier = writeProductionDossier,
  logger = console,
}: RunApprovedResearchCompilerCliOptions = {}): Promise<number> {
  try {
    const { id } = parseArguments(argv);
    const selected = id
      ? jobs.filter((job) => job.id === id)
      : jobs.filter(({ researchPolicy }) => (researchPolicy?.approvedSources.length ?? 0) > 0);

    if (id && selected.length === 0) throw new Error(`Unknown research job ID "${id}".`);
    if (id && !selected[0]!.researchPolicy?.approvedSources.length) {
      throw new Error(`Research job "${id}" does not have approved sources.`);
    }

    const compiled = selected.map((job) => ({
      job,
      dossier: compileApprovedResearchDossier(job, APPROVED_RESEARCH_CONSULTED_AT),
    }));
    for (const { job, dossier } of compiled) await writeDossier(job, dossier);

    logger.info(`Approved research compilation complete: ${compiled.length} completed.`);
    return 0;
  } catch (error) {
    logger.error(error instanceof Error ? error.message : 'Approved research compilation failed.');
    return 1;
  }
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) process.exitCode = await runApprovedResearchCompilerCli();
