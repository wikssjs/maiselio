import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  canonicalizePath,
  importEmpireContent,
  isPathInside,
  parseCsv,
  resolveImportPaths,
  writeAtomically,
} from '../scripts/import-empire-content';
import { sanitizeVisibleContent } from '../src/domain/sanitize';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { force: true, recursive: true })));
});

async function makeFixtureRoots() {
  const root = await mkdtemp(join(tmpdir(), 'maiselio-import-'));
  temporaryDirectories.push(root);

  return {
    empireRoot: join(root, 'Empire-PSEO'),
    projectRoot: join(root, 'Empire-PSEO', 'maiselio'),
  };
}

describe('sanitizeVisibleContent', () => {
  it.each(['source_ids:[statscan]', 'checklist:[ ]', '[soumissionrenovation-6e3daa7c]'])(
    'removes %s',
    (fragment) => expect(JSON.stringify(sanitizeVisibleContent(fragment))).not.toContain(fragment),
  );

  it('removes numeric citation markers while preserving ordinary bracketed prose', () => {
    expect(sanitizeVisibleContent('Texte documenté. [1][ 12 ] Autre fait [2].')).toBe(
      'Texte documenté. Autre fait.',
    );
    expect(sanitizeVisibleContent('Consultez le [guide municipal].')).toBe('Consultez le [guide municipal].');
  });

  it('preserves normal prose, Markdown labels, and human-readable sources', () => {
    const value = 'Selon Statistique Canada, consultez aussi le [guide municipal] avant les travaux.';

    expect(sanitizeVisibleContent(value)).toBe(value);
  });

  it('preserves content that resembles, but is not, a known artifact', () => {
    const value = 'source_ids:[municipal] checklist:[x] [soumissionrenovation-abcdef12]';

    expect(sanitizeVisibleContent(value)).toBe(value);
    expect(
      sanitizeVisibleContent({ source_ids: ['municipal'], checklist: ['Comparer les prix'], source_hash: 'abcdef12' }),
    ).toEqual({ source_ids: ['municipal'], checklist: ['Comparer les prix'], source_hash: 'abcdef12' });
  });

  it('removes only empty technical fields from imported records', () => {
    expect(
      sanitizeVisibleContent({
        body: 'Une estimation locale reste utile pour comparer les soumissions.',
        sourceLabel: 'Statistique Canada',
        source_ids: [],
        checklist: '',
        source_hash: null,
      }),
    ).toEqual({
      body: 'Une estimation locale reste utile pour comparer les soumissions.',
      sourceLabel: 'Statistique Canada',
    });
  });

  it('returns the same result for repeated calls', () => {
    const value = {
      body: 'Conseils locaux [soumissionrenovation-6e3daa7c]',
      source_ids: [],
    };

    expect(sanitizeVisibleContent(value)).toEqual(sanitizeVisibleContent(value));
  });

  it('preserves nulls, records, numbers, and booleans in mixed arrays', () => {
    const value = [null, 42, true, { sourceLabel: 'Statistique Canada', facts: [false, null, 'Valeur locale'] }];

    expect(sanitizeVisibleContent(value)).toEqual(value);
  });
});

describe('Empire content importer', () => {
  it('decodes UTF-8-SIG CSV while preserving quoted commas', () => {
    const csv = Buffer.from('\uFEFFcity,body\r\nMontr\u00e9al,"Conseil, local"\r\n', 'utf8');

    expect(parseCsv(csv)).toEqual([{ city: 'Montr\u00e9al', body: 'Conseil, local' }]);
  });

  it('writes a sanitized JSON import without changing its Empire source', async () => {
    const roots = await makeFixtureRoots();
    const source = join(roots.empireRoot, 'engine_qc', 'city-content.json');
    const out = 'src/content/imported/toiture.json';
    const original = JSON.stringify({
      body: 'Comparaison locale [soumissionrenovation-6e3daa7c]',
      sourceLabel: 'Statistique Canada',
      source_ids: [],
    });

    await mkdir(join(roots.empireRoot, 'engine_qc'), { recursive: true });
    await writeFile(source, original, 'utf8');

    const output = await importEmpireContent({ source, service: 'toiture', out }, roots);

    expect(JSON.parse(await readFile(output, 'utf8'))).toEqual({
      service: 'toiture',
      content: {
        body: 'Comparaison locale',
        sourceLabel: 'Statistique Canada',
      },
    });
    await expect(readFile(source, 'utf8')).resolves.toBe(original);
  });

  it('keeps sanitized CSV records in the imported document', async () => {
    const roots = await makeFixtureRoots();
    const source = join(roots.empireRoot, 'engine_qc', 'city-content.csv');

    await mkdir(join(roots.empireRoot, 'engine_qc'), { recursive: true });
    await writeFile(source, '\uFEFFcity,body\r\nMontr\u00e9al,source_ids:[statscan]\r\n', 'utf8');

    const output = await importEmpireContent(
      { source, service: 'toiture', out: 'src/content/imported/toiture.csv.json' },
      roots,
    );

    expect(JSON.parse(await readFile(output, 'utf8'))).toEqual({
      service: 'toiture',
      content: [{ city: 'Montr\u00e9al', body: '' }],
    });
  });

  it('rejects an output path outside imported content even when it shares the prefix', async () => {
    const roots = await makeFixtureRoots();

    expect(() =>
      resolveImportPaths(
        { source: join(roots.empireRoot, 'engine_qc', 'content.json'), service: 'toiture', out: 'src/content/imported-sibling/toiture.json' },
        roots,
      ),
    ).toThrow(/outside/i);
  });

  it('rejects an input path outside the Empire checkout', async () => {
    const roots = await makeFixtureRoots();

    expect(() =>
      resolveImportPaths(
        { source: join(roots.projectRoot, 'private.json'), service: 'toiture', out: 'src/content/imported/toiture.json' },
        roots,
      ),
    ).toThrow(/outside/i);
  });

  it('rejects a Maiselio file even though it is nested inside the Empire checkout', async () => {
    const roots = await makeFixtureRoots();

    expect(() =>
      resolveImportPaths(
        {
          source: join(roots.projectRoot, 'src', 'content', 'services.json'),
          service: 'toiture',
          out: 'src/content/imported/toiture.json',
        },
        roots,
      ),
    ).toThrow(/outside/i);
  });

  it('uses canonical paths for containment checks', async () => {
    const roots = await makeFixtureRoots();
    const engineRoot = join(roots.empireRoot, 'engine_qc');

    await mkdir(engineRoot, { recursive: true });

    expect(isPathInside(canonicalizePath(engineRoot), canonicalizePath(join(engineRoot, 'content.json')))).toBe(true);
    expect(isPathInside(canonicalizePath(engineRoot), canonicalizePath(roots.projectRoot))).toBe(false);
  });

  it('rejects source and output links that resolve outside their canonical roots when links are permitted', async () => {
    const roots = await makeFixtureRoots();
    const engineRoot = join(roots.empireRoot, 'engine_qc');
    const importedRoot = join(roots.projectRoot, 'src', 'content', 'imported');
    const outsideRoot = join(roots.empireRoot, 'outside');
    const linkedSource = join(engineRoot, 'linked.json');
    const linkedOutputDirectory = join(importedRoot, 'linked-output');

    await Promise.all([mkdir(engineRoot, { recursive: true }), mkdir(importedRoot, { recursive: true }), mkdir(outsideRoot, { recursive: true })]);
    await writeFile(join(outsideRoot, 'content.json'), '{}', 'utf8');
    await writeFile(join(engineRoot, 'inside.json'), '{}', 'utf8');

    try {
      await symlink(join(outsideRoot, 'content.json'), linkedSource, 'file');
      await symlink(outsideRoot, linkedOutputDirectory, 'junction');
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM' || (error as NodeJS.ErrnoException).code === 'EACCES') {
        return;
      }

      throw error;
    }

    expect(() =>
      resolveImportPaths({ source: linkedSource, service: 'toiture', out: 'src/content/imported/linked-output/toiture.json' }, roots),
    ).toThrow(/outside/i);
    expect(() =>
      resolveImportPaths({ source: join(engineRoot, 'inside.json'), service: 'toiture', out: 'src/content/imported/linked-output/toiture.json' }, roots),
    ).toThrow(/outside/i);
  });

  it('writes an import document atomically without leaving a temporary file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'maiselio-atomic-'));
    temporaryDirectories.push(root);
    const output = join(root, 'import.json');

    await writeAtomically(output, '{"service":"toiture"}\n');

    await expect(readFile(output, 'utf8')).resolves.toBe('{"service":"toiture"}\n');
    expect(await readdir(root)).toEqual(['import.json']);
  });
});
