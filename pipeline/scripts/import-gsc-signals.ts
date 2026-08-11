import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeJsonAtomic } from '../domain/files';
import { normalizeGscExport, type GscExport } from '../domain/gsc-signals';

export async function importGscSignals(sourcePath: string, outputPath?: string): Promise<GscExport> {
  const normalized = normalizeGscExport(JSON.parse(await readFile(sourcePath, 'utf8')) as unknown);
  if (outputPath) await writeJsonAtomic(outputPath, normalized);
  return normalized;
}

export async function runGscImportCli(args = process.argv.slice(2)): Promise<number> {
  try {
    const projectRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
    const sourcePath = resolve(args[0] ?? resolve(projectRoot, 'pipeline', 'fixtures', 'gsc', 'local-export.json'));
    const outputPath = args[1] ? resolve(args[1]) : undefined;
    const imported = await importGscSignals(sourcePath, outputPath);
    const rowCount = imported.sites.reduce((total, site) => total + site.rows.length, 0);
    console.info(
      `Validated offline GSC export (${imported.sites.length} sites, ${rowCount} rows)${
        outputPath ? ` and wrote ${outputPath}` : ''
      }.`,
    );
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) process.exitCode = await runGscImportCli();
