import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

interface ScanResult {
  htmlPages: number;
  servicePages: number;
  errors: string[];
}

type ScanDist = (root: string, options?: { generatedRoot?: string }) => Promise<ScanResult>;
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

async function loadScanDist(): Promise<ScanDist> {
  const moduleUrl = new URL('../scripts/scan-dist.mjs', import.meta.url).href;
  const scanner = await import(moduleUrl).catch(() => ({ scanDist: undefined }));

  expect(scanner.scanDist).toBeTypeOf('function');
  const scanDist = scanner.scanDist as ScanDist;
  return (root, options = {}) =>
    scanDist(root, { generatedRoot: options.generatedRoot ?? join(root, '.generated-fixtures') });
}

async function fixtureDist(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'maiselio-scan-'));
  temporaryDirectories.push(root);

  await Promise.all(
    Object.entries(files).map(async ([path, html]) => {
      const target = join(root, path);
      await mkdir(join(target, '..'), { recursive: true });
      await writeFile(target, html, 'utf8');
    }),
  );

  return root;
}

function canonical(path = ''): string {
  return `<link rel="canonical" href="https://maiselio.ca/${path}">`;
}

describe('generated output scanner', () => {
  it('accepts canonical pages and local service CTAs without making external requests', async () => {
    const root = await fixtureDist({
      'index.html': `<!doctype html><head>${canonical()}</head><body><p>Guide utile.</p></body>`,
      'services/toiture/index.html': `<!doctype html><head>${canonical('services/toiture/')}</head><body><a href="/soumission/toiture/">Soumission</a></body>`,
    });

    const scanDist = await loadScanDist();
    await expect(scanDist(root)).resolves.toEqual({ htmlPages: 2, servicePages: 1, errors: [] });
  });

  it.each([
    'source_ids:[statscan]',
    'checklist:[ ]',
    '[soumissionrenovation-6e3daa7c]',
    '[]',
  ])('rejects the visible technical fragment %s', async (fragment) => {
    const root = await fixtureDist({
      'index.html': `<!doctype html><head>${canonical()}</head><body><p>${fragment}</p></body>`,
    });

    const scanDist = await loadScanDist();
    const result = await scanDist(root);

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('index.html');
  });

  it('ignores technical-looking text inside scripts and styles', async () => {
    const root = await fixtureDist({
      'index.html': `<!doctype html><head>${canonical()}<style>.x::after{content:"[]"}</style></head><body><script>const source_ids = [];</script><p>Guide utile.</p></body>`,
    });

    const scanDist = await loadScanDist();
    await expect(scanDist(root)).resolves.toMatchObject({ errors: [] });
  });

  it('rejects missing canonical links and missing local service CTAs', async () => {
    const root = await fixtureDist({
      'index.html': '<!doctype html><body><p>Accueil</p></body>',
      'services/toiture/index.html': `<!doctype html><head>${canonical('services/toiture/')}</head><body><p>Guide</p></body>`,
    });

    const scanDist = await loadScanDist();
    const result = await scanDist(root);

    expect(result.errors).toEqual([
      expect.stringContaining('index.html: canonical'),
      expect.stringContaining('services/toiture/index.html: CTA'),
    ]);
  });

  it.each([
    [
      'comments',
      '<head><!-- <link rel="canonical" href="https://maiselio.ca/services/toiture/"> --></head><body><!-- <a href="/soumission/toiture/">Soumission</a> --></body>',
    ],
    [
      'scripts',
      '<head><script>const canonical = `<link rel="canonical" href="https://maiselio.ca/services/toiture/">`;</script></head><body><script>const cta = `<a href="/soumission/toiture/">Soumission</a>`;</script></body>',
    ],
  ])('does not accept canonical or CTA markup hidden in %s', async (_kind, markup) => {
    const root = await fixtureDist({
      'services/toiture/index.html': `<!doctype html>${markup}`,
    });

    const scanDist = await loadScanDist();
    const result = await scanDist(root);

    expect(result.errors).toEqual([
      expect.stringContaining('canonical'),
      expect.stringContaining('CTA'),
    ]);
  });

  it('rejects a real canonical that does not self-reference the generated route', async () => {
    const root = await fixtureDist({
      'services/toiture/index.html': `<!doctype html><head>${canonical()}</head><body><a href="/soumission/toiture/">Soumission</a></body>`,
    });

    const scanDist = await loadScanDist();
    const result = await scanDist(root);

    expect(result.errors).toEqual([
      expect.stringContaining('expected https://maiselio.ca/services/toiture/'),
    ]);
  });

  it('enforces word and source minimums only for pages backed by generated JSON', async () => {
    const root = await fixtureDist({
      'services/toiture/index.html': `<!doctype html><head>${canonical('services/toiture/')}</head><body><a href="/soumission/toiture/">Soumission</a><section data-service-section="sources"><a href="https://source.example/one">Source</a></section><p>${Array.from({ length: 100 }, () => 'mot').join(' ')}</p></body>`,
      'services/fondations/index.html': `<!doctype html><head>${canonical('services/fondations/')}</head><body><a href="/soumission/fondations/">Soumission</a><p>Guide MVP bref.</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'services'), { recursive: true });
    await writeFile(join(generatedRoot, 'services', 'toiture.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('services/toiture/index.html: visible word count'),
      expect.stringContaining('services/toiture/index.html: at least two distinct HTTPS source links'),
    ]);
    expect(result.errors.join('\n')).not.toContain('services/fondations/index.html: visible word count');
  });

  it('accepts two distinct institutional HTTPS source links for generated content', async () => {
    const root = await fixtureDist({
      'services/toiture/index.html': `<!doctype html><head>${canonical('services/toiture/')}</head><body><a href="/soumission/toiture/">Soumission</a><section data-service-section="sources"><a href="https://www.quebec.ca/habitation-territoire">Quebec.ca</a><a href="https://www.rbq.gouv.qc.ca/">RBQ</a></section><p>${Array.from({ length: 1500 }, () => 'mot').join(' ')}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'services'), { recursive: true });
    await writeFile(join(generatedRoot, 'services', 'toiture.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    await expect(scanDist(root, { generatedRoot })).resolves.toMatchObject({ errors: [] });
  });

  it('rejects RFC 2606 placeholder domains as generated sources', async () => {
    const root = await fixtureDist({
      'services/toiture/index.html': `<!doctype html><head>${canonical('services/toiture/')}</head><body><a href="/soumission/toiture/">Soumission</a><section data-service-section="sources"><a href="https://example.com/source-one">Placeholder com</a><a href="https://example.org/source-two">Placeholder org</a><a href="https://sources.example.net/source-three">Placeholder net</a><a href="https://sources.example/source-four">Placeholder TLD</a></section><p>${Array.from({ length: 1500 }, () => 'mot').join(' ')}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'services'), { recursive: true });
    await writeFile(join(generatedRoot, 'services', 'toiture.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('services/toiture/index.html: at least two distinct HTTPS source links'),
    ]);
  });
});
