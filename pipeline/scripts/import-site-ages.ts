import { existsSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeJsonAtomic } from '../domain/files';
import { normalizeSiteAges } from '../domain/site-age';

function assertNoDuplicateDomainKeys(source: string): void {
  const domains = new Set<string>();
  for (const match of source.matchAll(/"([^"\r\n]+)"\s*:\s*\{/g)) {
    const domain = match[1]!;
    if (domains.has(domain)) throw new Error(`Duplicate site domain: ${domain}.`);
    domains.add(domain);
  }
}

async function canonicalPath(path: string): Promise<string> {
  let candidate = resolve(path);
  const missingSegments: string[] = [];

  while (true) {
    try {
      return resolve(await realpath(candidate), ...missingSegments);
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
      const parent = dirname(candidate);
      if (parent === candidate) throw error;
      missingSegments.unshift(basename(candidate));
      candidate = parent;
    }
  }
}

function pathsEqual(left: string, right: string): boolean {
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

export async function importSiteAges(sourcePath: string, outputPath: string): Promise<void> {
  if (pathsEqual(await canonicalPath(sourcePath), await canonicalPath(outputPath))) {
    throw new Error('Site age output path must not resolve to the source path.');
  }
  const sourceText = await readFile(sourcePath, 'utf8');
  assertNoDuplicateDomainKeys(sourceText);
  const source = JSON.parse(sourceText) as unknown;
  await writeJsonAtomic(outputPath, normalizeSiteAges(source));
}

function findEmpireRoot(start: string): string {
  let candidate = resolve(start);
  while (dirname(candidate) !== candidate) {
    if (existsSync(resolve(candidate, 'sites_age.json'))) return candidate;
    candidate = dirname(candidate);
  }
  throw new Error('Could not find the Empire-PSEO root containing sites_age.json.');
}

async function runCli(): Promise<void> {
  const projectRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
  await importSiteAges(
    resolve(findEmpireRoot(projectRoot), 'sites_age.json'),
    resolve(projectRoot, 'pipeline', 'data', 'site-ages.json'),
  );
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) await runCli();
