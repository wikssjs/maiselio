import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { getServices } from '../src/domain/content';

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

describe('discovery pages', () => {
  it('renders the project finder as an accessible native form', () => {
    const homepage = builtPage('index');

    expect(homepage).toContain('<form');
    expect(homepage).toContain('id="project-service"');
    expect(homepage).toContain('id="project-territory"');
    expect(homepage).toContain('type="submit"');
    expect(homepage).toContain('sessionStorage');
    expect(homepage).not.toContain('name="territory"');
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
