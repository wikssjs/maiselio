import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeJsonAtomic } from '../domain/files';
import { normalizeSiteAges } from '../domain/site-age';

function assertNoDuplicateDomainKeys(source: string): void {
  const domains = new Set<string>();
  for (const match of source.matchAll(/"([^"\r\n]+\.[^"\r\n]+)"\s*:\s*\{/g)) {
    const domain = match[1]!;
    if (domains.has(domain)) throw new Error(`Duplicate site domain: ${domain}.`);
    domains.add(domain);
  }
}

export async function importSiteAges(sourcePath: string, outputPath: string): Promise<void> {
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
