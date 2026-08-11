import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('brand shell', () => {
  it('renders the reusable Maiselio mark as an accessible decorative SVG', () => {
    const logo = source('../src/components/BrandLogo.astro');

    expect(logo).toContain('<svg');
    expect(logo).toContain('aria-hidden="true"');
    expect(logo).toContain('logo-check');
    expect(logo).toContain('Maiselio');
  });

  it('uses the shared brand mark in the premium discovery header', () => {
    const header = source('../src/components/SiteHeader.astro');

    expect(header).toContain("import BrandLogo from './BrandLogo.astro'");
    expect(header).toContain('<BrandLogo');
  });

  it('keeps the discovery destinations and quote CTA in the header', () => {
    const header = source('../src/components/SiteHeader.astro');

    expect(header).toContain('/services/');
    expect(header).toContain('/regions/');
    expect(header).toContain('Comparer des soumissions');
  });

  it('does not expose an unverified email address in the header', () => {
    const header = source('../src/components/SiteHeader.astro');

    expect(header).not.toContain('mailto:');
  });

  it('lets the home link control its logo color and gives it an explicit focus treatment', () => {
    const logo = source('../src/components/BrandLogo.astro');
    const header = source('../src/components/SiteHeader.astro');

    expect(logo).not.toContain('color: var(--ink)');
    expect(header).toContain('.brand:hover');
    expect(header).toContain('.brand:focus-visible');
  });

  it('keeps the compact home link at a 44 px minimum touch target', () => {
    const header = source('../src/components/SiteHeader.astro');

    expect(header).toContain('min-width: 2.75rem');
    expect(header).toContain('min-height: 2.75rem');
  });
});
