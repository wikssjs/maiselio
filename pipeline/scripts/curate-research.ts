import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import {
  compileCuratedResearchDossier,
  curatedResearchOutputPath,
  curationManifest,
  curationManifestSchema,
  type CurationManifest,
  type CurationService,
} from '../domain/research-curation';
import { writeJsonAtomic } from '../domain/files';
import type { Dossier } from '../domain/schema';

type CurationLogger = {
  info(message: string): void;
  error(message: string): void;
};

type SourceReader = (service: CurationService) => Promise<Uint8Array>;
type DossierWriter = (service: CurationService, dossier: Dossier) => Promise<unknown>;

type RunResearchCurationCliOptions = {
  argv?: readonly string[];
  manifest?: CurationManifest;
  readSource?: SourceReader;
  writeDossier?: DossierWriter;
  logger?: CurationLogger;
};

function parseArguments(argv: readonly string[]): { id?: string } {
  if (argv.length === 0) return {};
  if (argv.length === 2 && argv[0] === '--id' && argv[1] && !argv[1].startsWith('--')) return { id: argv[1] };
  throw new Error('Usage: content:curate-research [--id service:<slug>].');
}

async function readProductionSource(service: CurationService): Promise<Uint8Array> {
  return readFile(curatedResearchOutputPath(service));
}

async function writeProductionDossier(service: CurationService, dossier: Dossier): Promise<void> {
  await writeJsonAtomic(curatedResearchOutputPath(service), dossier);
}

export async function runResearchCurationCli({
  argv = process.argv.slice(2),
  manifest = curationManifest,
  readSource = readProductionSource,
  writeDossier = writeProductionDossier,
  logger = console,
}: RunResearchCurationCliOptions = {}): Promise<number> {
  try {
    const validatedManifest = curationManifestSchema.parse(manifest);
    const { id } = parseArguments(argv);
    const selected = id
      ? validatedManifest.services.filter(({ slug }) => `service:${slug}` === id)
      : validatedManifest.services;
    if (id && selected.length === 0) throw new Error(`Research job "${id}" is not in the curation manifest.`);

    const sources = await Promise.all(selected.map(async (service) => ({ service, bytes: await readSource(service) })));
    const compiled = sources.map(({ service, bytes }) => ({
      service,
      dossier: compileCuratedResearchDossier(bytes, service),
    }));
    for (const { service, dossier } of compiled) await writeDossier(service, dossier);

    logger.info(`Research curation complete: ${compiled.length} completed.`);
    return 0;
  } catch (error) {
    logger.error(error instanceof Error ? error.message : 'Research curation failed.');
    return 1;
  }
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) process.exitCode = await runResearchCurationCli();
