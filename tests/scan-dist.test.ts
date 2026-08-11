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

  it('accepts the intentional local tolerance through 1750 words and rejects 1751', async () => {
    const prose = Array.from({ length: 1100 }, () => 'mot').join(' ');
    const marker = '<p data-content-provenance>Statistics Canada Census 2021</p>';
    const sources = '<section data-service-section="sources"><a href="https://www.quebec.ca/habitation-territoire">Quebec.ca</a><a href="https://www.rbq.gouv.qc.ca/entrepreneur/">RBQ</a></section>';
    const root = await fixtureDist({
      'services/toiture/montreal/index.html': `<!doctype html><head>${canonical('services/toiture/montreal/')}</head><body><a href="/soumission/toiture/">Soumission</a>${marker}${sources}<p>${prose}</p></body>`,
      'services/toiture/quebec/index.html': `<!doctype html><head>${canonical('services/toiture/quebec/')}</head><body><a href="/soumission/toiture/">Soumission</a>${marker}${sources}<p>${prose}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'local-pages'), { recursive: true });
    await writeFile(join(generatedRoot, 'local-pages', 'toiture--montreal.json'), JSON.stringify({ wordCount: 1750 }), 'utf8');
    await writeFile(join(generatedRoot, 'local-pages', 'toiture--quebec.json'), JSON.stringify({ wordCount: 1751 }), 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('services/toiture/quebec/index.html: generated local word count 1751 exceeds maximum 1750'),
    ]);
  });

  it('accepts the intentional region tolerance through 1400 words and rejects 1401', async () => {
    const prose = Array.from({ length: 900 }, () => 'mot').join(' ');
    const marker = '<p data-content-provenance>Statistics Canada Census 2021</p>';
    const root = await fixtureDist({
      'regions/monteregie/index.html': `<!doctype html><head>${canonical('regions/monteregie/')}</head><body>${marker}<p>${prose}</p></body>`,
      'regions/outaouais/index.html': `<!doctype html><head>${canonical('regions/outaouais/')}</head><body>${marker}<p>${prose}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'regions'), { recursive: true });
    await writeFile(join(generatedRoot, 'regions', 'monteregie.json'), JSON.stringify({ wordCount: 1400 }), 'utf8');
    await writeFile(join(generatedRoot, 'regions', 'outaouais.json'), JSON.stringify({ wordCount: 1401 }), 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('regions/outaouais/index.html: generated region word count 1401 exceeds maximum 1400'),
    ]);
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

  it('requires plain CSV provenance on generated city and region pages without requiring linked sources', async () => {
    const prose = Array.from({ length: 1500 }, () => 'mot').join(' ');
    const root = await fixtureDist({
      'regions/monteregie/index.html': `<!doctype html><head>${canonical('regions/monteregie/')}</head><body><p data-content-provenance>Statistics Canada Census 2021</p><p>${prose}</p></body>`,
      'villes/montreal/index.html': `<!doctype html><head>${canonical('villes/montreal/')}</head><body><p>${prose}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'regions'), { recursive: true });
    await mkdir(join(generatedRoot, 'cities'), { recursive: true });
    await writeFile(join(generatedRoot, 'regions', 'monteregie.json'), '{}', 'utf8');
    await writeFile(join(generatedRoot, 'cities', 'montreal.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('villes/montreal/index.html: Statistics Canada Census 2021 provenance'),
    ]);
    expect(result.errors.join('\n')).not.toContain('regions/monteregie/index.html: at least two');
  });

  it('requires the Census label inside the provenance marker itself', async () => {
    const prose = Array.from({ length: 1500 }, () => 'mot').join(' ');
    const root = await fixtureDist({
      'villes/montreal/index.html': `<!doctype html><head>${canonical('villes/montreal/')}</head><body><p data-content-provenance>Source inconnue</p><p>Statistics Canada Census 2021</p><p>${prose}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'cities'), { recursive: true });
    await writeFile(join(generatedRoot, 'cities', 'montreal.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('villes/montreal/index.html: Statistics Canada Census 2021 provenance'),
    ]);
  });

  it('does not mistake a provenance-like class name for the exact marker attribute', async () => {
    const prose = Array.from({ length: 1500 }, () => 'mot').join(' ');
    const root = await fixtureDist({
      'villes/montreal/index.html': `<!doctype html><head>${canonical('villes/montreal/')}</head><body><p class="data-content-provenance">Statistics Canada Census 2021</p><p>${prose}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'cities'), { recursive: true });
    await writeFile(join(generatedRoot, 'cities', 'montreal.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('villes/montreal/index.html: Statistics Canada Census 2021 provenance'),
    ]);
  });

  it.each([
    ['missing', ''],
    ['wrong', '<p data-content-provenance>Recensement municipal non vérifié</p>'],
  ])('rejects %s CSV provenance on generated local pages', async (_case, marker) => {
    const prose = Array.from({ length: 1800 }, () => 'mot').join(' ');
    const sources = '<section data-service-section="sources"><a href="https://www.quebec.ca/habitation-territoire">Quebec.ca</a><a href="https://www.rbq.gouv.qc.ca/entrepreneur/">RBQ</a></section>';
    const root = await fixtureDist({
      'services/toiture/montreal/index.html': `<!doctype html><head>${canonical('services/toiture/montreal/')}</head><body><a href="/soumission/toiture/">Soumission</a>${marker}${sources}<p>${prose}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'local-pages'), { recursive: true });
    await writeFile(join(generatedRoot, 'local-pages', 'toiture--montreal.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('services/toiture/montreal/index.html: Statistics Canada Census 2021 provenance'),
    ]);
  });

  it.each([
    'Statistics Canada Census 2021 — official',
    'Official Statistics Canada Census 2021',
  ])('rejects provenance marker text with extra prefix or suffix: %s', async (label) => {
    const prose = Array.from({ length: 1500 }, () => 'mot').join(' ');
    const root = await fixtureDist({
      'villes/montreal/index.html': `<!doctype html><head>${canonical('villes/montreal/')}</head><body><p data-content-provenance>${label}</p><p>${prose}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'cities'), { recursive: true });
    await writeFile(join(generatedRoot, 'cities', 'montreal.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('villes/montreal/index.html: Statistics Canada Census 2021 provenance'),
    ]);
  });

  it('accepts exact normalized provenance on generated region, city and local pages', async () => {
    const regionProse = Array.from({ length: 1500 }, () => 'mot').join(' ');
    const localProse = Array.from({ length: 1800 }, () => 'mot').join(' ');
    const marker = '<p data-content-provenance>  Statistics   Canada\n Census 2021  </p>';
    const sources = '<section data-service-section="sources"><a href="https://www.quebec.ca/habitation-territoire">Quebec.ca</a><a href="https://www.rbq.gouv.qc.ca/entrepreneur/">RBQ</a></section>';
    const root = await fixtureDist({
      'regions/monteregie/index.html': `<!doctype html><head>${canonical('regions/monteregie/')}</head><body>${marker}<p>${regionProse}</p></body>`,
      'villes/montreal/index.html': `<!doctype html><head>${canonical('villes/montreal/')}</head><body>${marker}<p>${regionProse}</p></body>`,
      'services/toiture/montreal/index.html': `<!doctype html><head>${canonical('services/toiture/montreal/')}</head><body><a href="/soumission/toiture/">Soumission</a>${marker}${sources}<p>${localProse}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'regions'), { recursive: true });
    await mkdir(join(generatedRoot, 'cities'), { recursive: true });
    await mkdir(join(generatedRoot, 'local-pages'), { recursive: true });
    await writeFile(join(generatedRoot, 'regions', 'monteregie.json'), '{}', 'utf8');
    await writeFile(join(generatedRoot, 'cities', 'montreal.json'), '{}', 'utf8');
    await writeFile(join(generatedRoot, 'local-pages', 'toiture--montreal.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    await expect(scanDist(root, { generatedRoot })).resolves.toMatchObject({ errors: [] });
  });

  it('rejects a provenance marker on generated service pages', async () => {
    const prose = Array.from({ length: 1500 }, () => 'mot').join(' ');
    const sources = '<section data-service-section="sources"><a href="https://www.quebec.ca/habitation-territoire">Quebec.ca</a><a href="https://www.rbq.gouv.qc.ca/entrepreneur/">RBQ</a></section>';
    const root = await fixtureDist({
      'services/toiture/index.html': `<!doctype html><head>${canonical('services/toiture/')}</head><body><a href="/soumission/toiture/">Soumission</a><p data-content-provenance>Statistics Canada Census 2021</p>${sources}<p>${prose}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'services'), { recursive: true });
    await writeFile(join(generatedRoot, 'services', 'toiture.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('services/toiture/index.html: generated service page must not contain data provenance'),
    ]);
  });

  it('keeps the linked-source minimum on generated service and local pages', async () => {
    const prose = Array.from({ length: 1800 }, () => 'mot').join(' ');
    const root = await fixtureDist({
      'services/toiture/montreal/index.html': `<!doctype html><head>${canonical('services/toiture/montreal/')}</head><body><a href="/soumission/toiture/">Soumission</a><p data-content-provenance>Statistics Canada Census 2021</p><section data-service-section="sources"><a href="https://www.quebec.ca/habitation-territoire">Une source</a></section><p>${prose}</p></body>`,
    });
    const generatedRoot = join(root, '.generated-fixtures');
    await mkdir(join(generatedRoot, 'local-pages'), { recursive: true });
    await writeFile(join(generatedRoot, 'local-pages', 'toiture--montreal.json'), '{}', 'utf8');

    const scanDist = await loadScanDist();
    const result = await scanDist(root, { generatedRoot });

    expect(result.errors).toEqual([
      expect.stringContaining('services/toiture/montreal/index.html: at least two distinct HTTPS source links'),
    ]);
  });
});
