import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { getGeneratedLocalPage, getLocalPages } from '../src/domain/content';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));

beforeAll(() => {
  execFileSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build'], {
    cwd: projectRoot,
    env: { ...process.env, XDG_CONFIG_HOME: `${projectRoot}/.wrangler` },
    stdio: 'pipe',
  });
}, 120_000);

function builtFile(path: string): string {
  const file = new URL(`../dist/${path}`, import.meta.url);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function visibleText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replace(/\s+/g, ' ');
}

function rootStructuredData(html: string): Record<string, unknown>[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .flatMap((match) => {
      const value = JSON.parse(match[1]) as Record<string, unknown> | Record<string, unknown>[];
      return Array.isArray(value) ? value : [value];
    });
}

describe('launch SEO output', () => {
  it('publishes self-referencing canonical links and only substantiated root schema types', () => {
    const homepage = builtFile('index.html');
    const servicePage = builtFile('services/toiture/index.html');
    const localPage = builtFile('services/toiture/montreal/index.html');

    expect(homepage).toContain('<link rel="canonical" href="https://maiselio.ca/">');
    expect(servicePage).toContain(
      '<link rel="canonical" href="https://maiselio.ca/services/toiture/">',
    );
    expect(localPage).toContain(
      '<link rel="canonical" href="https://maiselio.ca/services/toiture/montreal/">',
    );

    expect(rootStructuredData(homepage).map((entry) => entry['@type'])).toEqual(['WebSite']);
    expect(rootStructuredData(servicePage).map((entry) => entry['@type'])).toEqual([
      'BreadcrumbList',
      'Service',
    ]);
    expect(rootStructuredData(localPage).map((entry) => entry['@type'])).toEqual([
      'BreadcrumbList',
      'Service',
    ]);

    const serialized = JSON.stringify([
      ...rootStructuredData(homepage),
      ...rootStructuredData(servicePage),
      ...rootStructuredData(localPage),
    ]);
    expect(serialized).not.toMatch(/AggregateRating|LocalBusiness|Offer/);
  });

  it('renders readable local source labels and consultation dates', () => {
    const localPage = builtFile('services/toiture/montreal/index.html');
    const text = visibleText(localPage);
    const generated = getGeneratedLocalPage('toiture', 'montreal');
    const fallback = getLocalPages().find(
      ({ service, territory }) => service === 'toiture' && territory === 'montreal',
    );
    const expectedSources = generated?.sources ?? fallback?.sourceUrls ?? [];

    expect(expectedSources.length).toBeGreaterThanOrEqual(2);
    for (const source of expectedSources) {
      expect(localPage).toContain(`href="${source.url}"`);
      expect(text).toContain(source.label);
      expect(text).toContain('Consultée le 10 août 2026');
    }
    expect(text).not.toContain('sourceUrls');
    expect(text).not.toContain('consultedAt');
  });

  it('keeps the redirect endpoint out of both crawler discovery files', () => {
    const robots = builtFile('robots.txt');
    const sitemap = builtFile('sitemap-0.xml') + builtFile('sitemap-index.xml');

    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Disallow: /soumission/');
    expect(robots).toContain('Sitemap: https://maiselio.ca/sitemap-index.xml');
    expect(sitemap).toContain('https://maiselio.ca/services/toiture/');
    expect(sitemap).not.toContain('/soumission/');
    expect(sitemap).not.toContain('/404/');
  });

  it('publishes transparent about, privacy, and terms pages from the global footer', () => {
    const homepage = builtFile('index.html');
    const about = visibleText(builtFile('a-propos/index.html')).toLowerCase();
    const privacy = visibleText(builtFile('confidentialite/index.html')).toLowerCase();
    const terms = visibleText(builtFile('conditions/index.html')).toLowerCase();

    for (const href of ['/a-propos/', '/confidentialite/', '/conditions/']) {
      expect(homepage).toContain(`href="${href}"`);
    }
    expect(about).toContain('partenaire');
    expect(about).toContain('ne sélectionne pas');
    expect(about).toContain('ne certifie pas');
    expect(privacy).toContain('partenaire');
    expect(terms).toContain('prix');
    expect(terms).toContain('indicatifs');
    expect(terms).toContain('date');
    expect(terms).toContain('limites');
  });

  it('renders a useful not-found page that search engines must not index', () => {
    const notFound = builtFile('404.html');

    expect(notFound).toContain('name="robots" content="noindex, nofollow"');
    expect(notFound).toContain('href="/services/"');
  });

  it('wires service CTAs to the vendor-neutral analytics hook without exposing a partner URL', () => {
    const servicePage = builtFile('services/toiture/index.html');

    expect(servicePage).toContain('data-service="toiture"');
    expect(servicePage).toContain('data-page-type="service"');
    expect(servicePage).toContain('maiselio:analytics');
    expect(servicePage).not.toContain('https://partenaires.maiselio.ca');
  });
});

describe('safe structured-data serialization', () => {
  it('escapes script-closing input while preserving the decoded JSON value', async () => {
    const moduleUrl = new URL('../src/domain/structured-data.ts', import.meta.url).href;
    const structuredData = await import(moduleUrl).catch(() => ({ serializeStructuredData: undefined }));

    expect(structuredData.serializeStructuredData).toBeTypeOf('function');
    const payload = { '@context': 'https://schema.org', '@type': 'Service', name: '</script><img>' };
    const serialized = structuredData.serializeStructuredData!(payload);

    expect(serialized).not.toContain('</script>');
    expect(JSON.parse(serialized)).toEqual(payload);
  });
});
