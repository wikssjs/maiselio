import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { canonicalizePath, isPathInside } from '../../scripts/import-empire-content';
import { writeJsonAtomic } from '../domain/files';
import { buildPilotMunicipalProfiles, loadCanonicalMunicipalCsv } from '../domain/municipal-data';

export type MunicipalImportRoots = {
  empireRoot: string;
  projectRoot: string;
};

export type RunMunicipalDataImportOptions = {
  roots?: MunicipalImportRoots;
  sourcePath?: string;
  outputPath?: string;
};

function findEmpireRoot(start: string): string {
  let candidate = resolve(start);
  while (dirname(candidate) !== candidate) {
    if (existsSync(resolve(candidate, 'MUN_2021_enrichi.csv'))) return candidate;
    candidate = dirname(candidate);
  }
  throw new Error('Could not find the Empire-PSEO root containing MUN_2021_enrichi.csv.');
}

function defaultRoots(): MunicipalImportRoots {
  const projectRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
  return { projectRoot, empireRoot: findEmpireRoot(projectRoot) };
}

function resolveImportPaths(options: RunMunicipalDataImportOptions): { sourcePath: string; outputPath: string } {
  const roots = options.roots ?? defaultRoots();
  const empireRoot = canonicalizePath(roots.empireRoot);
  const projectRoot = canonicalizePath(roots.projectRoot);
  const sourcePath = canonicalizePath(options.sourcePath ?? resolve(empireRoot, 'MUN_2021_enrichi.csv'));
  const outputPath = canonicalizePath(
    options.outputPath ?? resolve(projectRoot, 'pipeline', 'data', 'municipal-profiles.json'),
  );

  if (!isPathInside(empireRoot, sourcePath)) {
    throw new Error('Municipal CSV source is outside the Empire-PSEO root.');
  }
  const dataRoot = canonicalizePath(resolve(projectRoot, 'pipeline', 'data'));
  if (!isPathInside(dataRoot, outputPath)) {
    throw new Error('Municipal profile output is outside pipeline/data.');
  }
  return { sourcePath, outputPath };
}

export async function runMunicipalDataImport(options: RunMunicipalDataImportOptions = {}): Promise<string> {
  const { sourcePath, outputPath } = resolveImportPaths(options);
  const profiles = buildPilotMunicipalProfiles(await loadCanonicalMunicipalCsv(sourcePath));
  await writeJsonAtomic(outputPath, profiles);
  return outputPath;
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  runMunicipalDataImport()
    .then((outputPath) => console.log(`Municipal profiles written to ${outputPath}`))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
