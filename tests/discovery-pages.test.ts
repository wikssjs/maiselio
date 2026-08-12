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
  it('renders the project finder as an accessible local combobox with a normal GET fallback', () => {
    const homepage = builtPage('index');

    expect(homepage).toContain('<form');
    expect(homepage).toContain('action="/services/"');
    expect(homepage).toContain('method="get"');
    expect(homepage).toContain('<label for="project-service"');
    expect(homepage).toContain('<input id="project-service"');
    expect(homepage).toContain('name="q"');
    expect(homepage).toContain('role="combobox"');
    expect(homepage).toContain('aria-autocomplete="list"');
    expect(homepage).toContain('aria-controls="project-service-results"');
    expect(homepage).toContain('aria-expanded="false"');
    expect(homepage).toContain('id="project-service-results" role="listbox"');
    expect(homepage).toContain('role="status"');
    expect(homepage).toContain('aria-live="polite"');
    expect(homepage).toContain('<label for="project-territory"');
    expect(homepage).toContain('<select id="project-territory"');
    expect(homepage).toContain('type="submit"');
    expect(homepage).toContain('sessionStorage');
    expect(homepage).not.toContain('name="territory"');
  });

  it('embeds exactly the safe public index required by local search', () => {
    const homepage = builtPage('index');
    const match = homepage.match(/<script type="application\/json" data-service-search-index>([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();

    const index = JSON.parse(match![1]!) as Array<Record<string, unknown>>;
    expect(index).toHaveLength(35);
    expect(index.map(({ slug }) => slug)).toEqual(getServices().map(({ slug }) => slug));

    for (const entry of index) {
      expect(Object.keys(entry)).toEqual(['slug', 'name', 'category', 'searchTerms']);
      expect(entry).not.toHaveProperty('partnerUrl');
      expect(entry).not.toHaveProperty('legacyDomains');
      expect(entry).not.toHaveProperty('summary');
      expect(entry).not.toHaveProperty('sections');
      expect(entry).not.toHaveProperty('sources');
    }
  });

  it('keeps the normal finder submit available when browser storage rejects the territory', () => {
    const homepage = builtPage('index');
    const scripts = [...homepage.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
    const finderScript = scripts.map((match) => match[1]).find((script) => script.includes('[data-project-finder]'));
    expect(finderScript).toBeDefined();

    let submitHandler: (() => void) | undefined;
    let storageWriteAttempted = false;

    class FakeSelectElement {
      value = 'montreal';

      addEventListener() {
        // The storage regression exercises submit; the change listener remains a real selectable hook.
      }
    }

    const territorySelect = new FakeSelectElement();
    class FakeFormElement {
      querySelector() {
        return territorySelect;
      }

      addEventListener(type: string, handler: () => void) {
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
          storageWriteAttempted = true;
          throw new Error('Storage unavailable');
        },
        removeItem: () => undefined,
      },
    });

    expect(submitHandler).toBeDefined();
    expect(() => submitHandler!()).not.toThrow();
    expect(storageWriteAttempted).toBe(true);
  });

  it('keeps the finder available when the initial storage read is rejected', () => {
    const homepage = builtPage('index');
    const scripts = [...homepage.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
    const finderScript = scripts.map((match) => match[1]).find((script) => script.includes('[data-project-finder]'));
    expect(finderScript).toBeDefined();

    let submitHandler: (() => void) | undefined;

    class FakeSelectElement {
      value = 'montreal';

      addEventListener() {
        // The storage regression exercises submit; the change listener remains a real selectable hook.
      }
    }

    const territorySelect = new FakeSelectElement();
    class FakeFormElement {
      querySelector() {
        return territorySelect;
      }

      addEventListener(type: string, handler: () => void) {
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
    });

    expect(submitHandler).toBeDefined();
    expect(() => submitHandler!()).not.toThrow();
  });

  it('keeps only a representative set of service cards on the homepage', () => {
    const homepage = builtPage('index');
    const serviceLinks = [...homepage.matchAll(/href="\/services\/([a-z0-9-]+)\/"/g)]
      .map(([, slug]) => slug)
      .filter((slug): slug is string => Boolean(slug));
    const uniqueServiceLinks = [...new Set(serviceLinks)];

    expect(uniqueServiceLinks).toEqual([
      'toiture',
      'thermopompe',
      'fondations',
      'cuisine',
      'pavage',
      'inspection-batiment',
    ]);
    expect(uniqueServiceLinks.length).toBeLessThan(getServices().length);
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

    const serviceLinks = [...directory.matchAll(/href="\/services\/([a-z0-9-]+)\/"/g)];
    expect(new Set(serviceLinks.map(([, slug]) => slug)).size).toBe(35);
    expect(directory.match(/class="directory-group"/g)).toHaveLength(10);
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
        expect(page).toContain(`href="${source.url.replaceAll('&', '&amp;')}"`);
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
