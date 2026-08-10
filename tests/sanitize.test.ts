import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { importEmpireContent, parseCsv, resolveImportPaths } from '../scripts/import-empire-content';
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
});
