import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { beforeAll, describe, expect, it } from 'vitest';
import { getGeneratedService, getLocalPages, getServices } from '../src/domain/content';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));

beforeAll(() => {
  execFileSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build'], {
    cwd: projectRoot,
    env: { ...process.env, XDG_CONFIG_HOME: `${projectRoot}/.wrangler` },
    stdio: 'pipe',
  });
}, 120_000);

function builtPage(route: 'index' | 'services'): string {
  const file = route === 'index' ? 'dist/index.html' : 'dist/services/index.html';
  return readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
}

function builtServicePage(slug: string): string {
  return readFileSync(new URL(`../dist/services/${slug}/index.html`, import.meta.url), 'utf8');
}

function normalizeVisibleText(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
}

function visibleText(html: string): string {
  return normalizeVisibleText(html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>'));
}

describe('discovery pages', () => {
  it('renders the project finder as an accessible native form', () => {
    const homepage = builtPage('index');

    expect(homepage).toContain('<form');
    expect(homepage).toContain('action="/services/"');
    expect(homepage).toContain('method="get"');
    expect(homepage).toContain('<label for="project-service"');
    expect(homepage).toContain('<select id="project-service"');
    expect(homepage).toContain('<label for="project-territory"');
    expect(homepage).toContain('<select id="project-territory"');
    expect(homepage).toContain('type="submit"');
    expect(homepage).toContain('sessionStorage');
    expect(homepage).not.toContain('name="territory"');

    for (const service of getServices()) {
      expect(homepage).toContain(`href="/services/${service.slug}/"`);
    }
  });

  it('navigates to the selected service when browser storage rejects the territory', () => {
    const homepage = builtPage('index');
    const scripts = [...homepage.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
    const finderScript = scripts.map((match) => match[1]).find((script) => script.includes('[data-project-finder]'));
    expect(finderScript).toBeDefined();

    let submitHandler: ((event: { preventDefault(): void }) => void) | undefined;
    let destination = '';

    class FakeSelectElement {
      value = 'montreal';
    }

    const territorySelect = new FakeSelectElement();
    class FakeFormElement {
      querySelector() {
        return territorySelect;
      }

      addEventListener(type: string, handler: (event: { preventDefault(): void }) => void) {
        if (type === 'submit') submitHandler = handler;
      }
    }

    runInNewContext(finderScript!, {
      document: { querySelectorAll: () => [new FakeFormElement()] },
      HTMLFormElement: FakeFormElement,
      HTMLSelectElement: FakeSelectElement,
      FormData: class {
        get(key: string) {
          return key === 'service' ? 'toiture' : null;
        }
      },
      sessionStorage: {
        getItem: () => null,
        setItem: () => {
          throw new Error('Storage unavailable');
        },
        removeItem: () => undefined,
      },
      window: { location: { assign: (url: string) => { destination = url; } } },
      encodeURIComponent,
    });

    expect(submitHandler).toBeDefined();
    submitHandler!({ preventDefault: () => undefined });
    expect(destination).toBe('/services/toiture/');
  });

  it('keeps the finder available when the initial storage read is rejected', () => {
    const homepage = builtPage('index');
    const scripts = [...homepage.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
    const finderScript = scripts.map((match) => match[1]).find((script) => script.includes('[data-project-finder]'));
    expect(finderScript).toBeDefined();

    let submitHandler: ((event: { preventDefault(): void }) => void) | undefined;
    let destination = '';

    class FakeSelectElement {
      value = 'montreal';
    }

    const territorySelect = new FakeSelectElement();
    class FakeFormElement {
      querySelector() {
        return territorySelect;
      }

      addEventListener(type: string, handler: (event: { preventDefault(): void }) => void) {
        if (type === 'submit') submitHandler = handler;
      }
    }

    runInNewContext(finderScript!, {
      document: { querySelectorAll: () => [new FakeFormElement()] },
      HTMLFormElement: FakeFormElement,
      HTMLSelectElement: FakeSelectElement,
      FormData: class {
        get(key: string) {
          return key === 'service' ? 'toiture' : null;
        }
      },
      sessionStorage: {
        getItem: () => {
          throw new Error('Storage read unavailable');
        },
        setItem: () => undefined,
        removeItem: () => undefined,
      },
      window: { location: { assign: (url: string) => { destination = url; } } },
      encodeURIComponent,
    });

    expect(submitHandler).toBeDefined();
    submitHandler!({ preventDefault: () => undefined });
    expect(destination).toBe('/services/toiture/');
  });

  it('keeps the approved homepage sections in discovery order', () => {
    const homepage = builtPage('index');
    const sections = [
      'data-home-section="hero"',
      'data-home-section="trust"',
      'data-home-section="popular"',
      'data-home-section="categories"',
      'data-home-section="regions"',
      'data-home-section="explanation"',
      'data-home-section="cta"',
    ];

    const positions = sections.map((section) => homepage.indexOf(section));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('exposes every published service through a normal directory link', () => {
    const directory = builtPage('services');

    for (const service of getServices()) {
      expect(directory).toContain(`href="/services/${service.slug}/"`);
    }
  });
});

describe('service guide pages', () => {
  it('generates a useful guide route for every validated service', () => {
    for (const service of getServices()) {
      const page = builtServicePage(service.slug);
      const text = visibleText(page);
      const generated = getGeneratedService(service.slug);

      expect(page).toMatch(new RegExp(`<h1[^>]*>${generated?.title ?? service.name}</h1>`));
      expect(text).toContain(normalizeVisibleText(generated?.intro ?? service.summary));
      for (const section of generated?.sections ?? service.sections) {
        expect(text).toContain(normalizeVisibleText(section.heading));
        expect(text).toContain(normalizeVisibleText(section.body));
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
      const text = visibleText(page);
      const sources = getGeneratedService(service.slug)?.sources ?? service.sources;

      expect(page).not.toContain('data-service-section="prices"');
      for (const source of sources) {
        expect(page).toContain(`href="${source.url}"`);
        expect(text).toContain(normalizeVisibleText(source.label));
      }
    }
  });

  it('links only to matching published local guides', () => {
    for (const service of getServices()) {
      const page = builtServicePage(service.slug);
      const matchingPages = getLocalPages().filter((localPage) => localPage.service === service.slug);

      for (const localPage of matchingPages) {
        expect(page).toContain(`href="/services/${service.slug}/${localPage.territory}/"`);
        expect(page).toContain(localPage.title);
      }
    }
  });
});
