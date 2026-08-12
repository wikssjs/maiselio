import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('brand shell', () => {
  it('publishes the complete favicon set through the shared layout', () => {
    const layout = source('../src/layouts/BaseLayout.astro');

    expect(layout).toContain('href="/favicon.ico"');
    expect(layout).toContain('href="/favicon-32x32.png"');
    expect(layout).toContain('href="/favicon-16x16.png"');
    expect(layout).toContain('href="/apple-touch-icon.png"');
    expect(layout).toContain('href="/site.webmanifest"');
  });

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

  it('keeps the Maiselio wordmark in the compact logo DOM and visible mobile header', () => {
    const logo = source('../src/components/BrandLogo.astro');
    const header = source('../src/components/SiteHeader.astro');

    expect(logo).toContain('<span class="brand-logo__wordmark">Maiselio</span>');
    expect(logo).not.toContain('{!compact &&');
    expect(logo).not.toContain('display: none');
    expect(header).toContain('<BrandLogo compact />');
  });

  it('uses the inverse brand mark and keeps its Quebec residential guide promise in the footer', () => {
    const footer = source('../src/components/SiteFooter.astro');

    expect(footer).toContain("import BrandLogo from './BrandLogo.astro'");
    expect(footer).toContain('<BrandLogo inverse');
    expect(footer).toContain('Guides r\u00e9sidentiels du Qu\u00e9bec');
  });

  it('routes the footer service navigation through representative directory categories', () => {
    const footer = source('../src/components/SiteFooter.astro');

    expect(footer).toContain('/services/#categorie-enveloppe-du-batiment');
    expect(footer).toContain('/services/#categorie-renovation-interieure');
    expect(footer).toContain('/services/#categorie-structure-et-drainage');
    expect(footer).toContain('/services/#categorie-confort-et-energie');
    expect(footer).not.toContain('/services/toiture/');
    expect(footer).not.toContain('/services/thermopompe/');
    expect(footer).not.toContain('/services/fondations/');
    expect(footer).not.toContain('/services/inspection-batiment/');
  });

  it('keeps the trusted information and contact destinations in the footer', () => {
    const footer = source('../src/components/SiteFooter.astro');

    expect(footer).toContain('/a-propos/');
    expect(footer).toContain('/confidentialite/');
    expect(footer).toContain('/conditions/');
    expect(footer).toContain('mailto:bonjour@maiselio.ca');
  });
});
