import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { getLocalPages, getServices } from '../src/domain/content';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));

beforeAll(() => {
  execFileSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build'], {
    cwd: projectRoot,
    env: { ...process.env, XDG_CONFIG_HOME: `${projectRoot}/.wrangler` },
    stdio: 'pipe',
  });
}, 120_000);

function builtServicePage(slug: string): string {
  return readFileSync(new URL(`../dist/services/${slug}/index.html`, import.meta.url), 'utf8');
}

function visibleText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replace(/\s+/g, ' ');
}

describe('service guide pages', () => {
  it('generates a useful guide route for every validated service', () => {
    for (const service of getServices()) {
      const page = builtServicePage(service.slug);
      const text = visibleText(page);

      expect(page).toMatch(new RegExp(`<h1[^>]*>${service.name}</h1>`));
      expect(text).toContain(service.summary);
      for (const section of service.sections) {
        expect(text).toContain(section.heading);
        expect(text).toContain(section.body);
      }
    }
  });

  it('keeps the approved guide and conversion hierarchy', () => {
    const page = builtServicePage('toiture');
    const sections = [
      'data-service-section="hero"',
      'data-service-section="cta-primary"',
      'data-service-section="trust"',
      'data-service-section="guide"',
      'data-service-section="process"',
      'data-service-section="sources"',
      'data-service-section="faq"',
      'data-service-section="related"',
      'data-service-section="cta-final"',
    ];

    const positions = sections.map((section) => page.indexOf(section));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('routes every conversion CTA through the future local redirect', () => {
    for (const service of getServices()) {
      const page = builtServicePage(service.slug);
      const ctas = [...page.matchAll(/<a\s+[^>]*data-quote-cta[^>]*>/g)].map(([anchor]) => anchor);

      expect(ctas.length).toBeGreaterThanOrEqual(2);
      for (const cta of ctas) {
        expect(cta).toContain(`href="/soumission/${service.slug}/"`);
        expect(cta).toContain('target="_blank"');
        expect(cta).toContain('rel="noopener"');
      }
      expect(page).not.toContain(service.partnerUrl);
    }
  });

  it('omits unsupported prices and keeps named sources readable', () => {
    for (const service of getServices()) {
      const page = builtServicePage(service.slug);

      expect(page).not.toContain('data-service-section="prices"');
      for (const source of service.sources) {
        expect(page).toContain(`href="${source.url}"`);
        expect(page).toContain(source.label);
      }
    }
  });

  it('links only to matching published local guides', () => {
    for (const service of getServices()) {
      const page = builtServicePage(service.slug);
      const matchingPages = getLocalPages().filter((localPage) => localPage.service === service.slug);

      for (const localPage of matchingPages) {
        expect(page).toContain(
          `href="/services/${service.slug}/${localPage.territory}/"`,
        );
        expect(page).toContain(localPage.title);
      }
    }
  });
});
