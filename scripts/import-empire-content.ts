import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeImportedContent } from '../src/domain/sanitize.ts';

export interface ImportOptions {
  source: string;
  service: string;
  out: string;
}

export interface ImportRoots {
  projectRoot: string;
  empireRoot: string;
}

interface ResolvedImportPaths {
  source: string;
  output: string;
}

export function canonicalizePath(path: string): string {
  let existingPath = resolve(path);
  const missingSegments: string[] = [];

  while (!existsSync(existingPath)) {
    const parent = dirname(existingPath);
    if (parent === existingPath) {
      throw new Error(`Could not resolve a real path for ${path}.`);
    }

    missingSegments.unshift(basename(existingPath));
    existingPath = parent;
  }

  return resolve(realpathSync(existingPath), ...missingSegments);
}

export function isPathInside(root: string, candidate: string): boolean {
  const pathFromRoot = relative(root, candidate);
  return (
    pathFromRoot.length > 0 &&
    pathFromRoot !== '..' &&
    !pathFromRoot.startsWith(`..${sep}`) &&
    !isAbsolute(pathFromRoot)
  );
}

function assertPathInside(root: string, candidate: string, label: string): void {
  if (!isPathInside(root, candidate)) {
    throw new Error(`${label} path is outside its allowed directory.`);
  }
}

function findEmpireRoot(start: string): string {
  let candidate = resolve(start);

  while (dirname(candidate) !== candidate) {
    if (existsSync(resolve(candidate, 'engine_qc'))) {
      return candidate;
    }

    candidate = dirname(candidate);
  }

  throw new Error('Could not find the Empire-PSEO checkout containing engine_qc.');
}

function defaultRoots(): ImportRoots {
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

  return {
    projectRoot,
    empireRoot: findEmpireRoot(projectRoot),
  };
}

export function resolveImportPaths(options: ImportOptions, roots: ImportRoots = defaultRoots()): ResolvedImportPaths {
  if (!/^[a-z0-9-]+$/.test(options.service)) {
    throw new Error('Service must be a lowercase slug.');
  }

  const source = canonicalizePath(options.source);
  const sourceRoot = canonicalizePath(resolve(roots.empireRoot, 'engine_qc'));
  const importedRoot = canonicalizePath(resolve(roots.projectRoot, 'src', 'content', 'imported'));
  const output = canonicalizePath(resolve(roots.projectRoot, options.out));

  assertPathInside(sourceRoot, source, 'Source');
  assertPathInside(importedRoot, output, 'Output');

  if (extname(output).toLowerCase() !== '.json') {
    throw new Error('Output must be a JSON file inside src/content/imported/.');
  }

  return { source, output };
}

function decodeUtf8(buffer: Buffer): string {
  const decoded = buffer.toString('utf8');
  return decoded.startsWith('\uFEFF') ? decoded.slice(1) : decoded;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (character !== '\r') {
      field += character;
    }
  }

  if (quoted) {
    throw new Error('CSV contains an unterminated quoted field.');
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

/** Parses comma-separated UTF-8 or UTF-8-SIG content without external dependencies. */
export function parseCsv(buffer: Buffer): Record<string, string>[] {
  const rows = parseCsvRows(decodeUtf8(buffer));
  const [headers, ...records] = rows;

  if (!headers || headers.length === 0 || headers.every((header) => header === '')) {
    throw new Error('CSV must contain a header row.');
  }

  return records
    .filter((record) => record.some((field) => field !== ''))
    .map((record) =>
      Object.fromEntries(headers.map((header, index) => [header, record[index] ?? ''])),
    );
}

async function parseSource(source: string): Promise<unknown> {
  const input = await readFile(source);
  const extension = extname(source).toLowerCase();

  if (extension === '.json') {
    return JSON.parse(decodeUtf8(input));
  }

  if (extension === '.csv') {
    return parseCsv(input);
  }

  throw new Error('Source must be a .json or .csv file.');
}

export async function importEmpireContent(options: ImportOptions, roots: ImportRoots = defaultRoots()): Promise<string> {
  const { source, output } = resolveImportPaths(options, roots);
  const content = sanitizeImportedContent(await parseSource(source));
  const document = `${JSON.stringify({ service: options.service, content }, null, 2)}\n`;

  await writeAtomically(output, document);

  return output;
}

export async function writeAtomically(output: string, document: string): Promise<void> {
  const parent = dirname(output);
  const temporaryOutput = join(parent, `.${basename(output)}.${randomUUID()}.tmp`);

  await mkdir(parent, { recursive: true });

  try {
    await writeFile(temporaryOutput, document, 'utf8');
    await rename(temporaryOutput, output);
  } finally {
    await rm(temporaryOutput, { force: true }).catch(() => undefined);
  }
}

export function parseImportArguments(argumentsList: string[]): ImportOptions {
  const values: Partial<ImportOptions> = {};

  for (let index = 0; index < argumentsList.length; index += 2) {
    const flag = argumentsList[index];
    const value = argumentsList[index + 1];

    if (!value || !['--source', '--service', '--out'].includes(flag)) {
      throw new Error('Usage: --source <Empire JSON|CSV> --service <slug> --out <src/content/imported/file.json>');
    }

    values[flag.slice(2) as keyof ImportOptions] = value;
  }

  if (!values.source || !values.service || !values.out) {
    throw new Error('Usage: --source <Empire JSON|CSV> --service <slug> --out <src/content/imported/file.json>');
  }

  return values as ImportOptions;
}

async function main(): Promise<void> {
  const output = await importEmpireContent(parseImportArguments(process.argv.slice(2)));
  console.log(`Imported sanitized content to ${output}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
