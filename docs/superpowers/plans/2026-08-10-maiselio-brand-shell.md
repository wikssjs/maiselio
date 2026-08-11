# Maiselio Brand Shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the generic Maiselio wordmark, header, and footer with the approved “Le repère” brand shell while preserving every content, SEO, and redirect contract.

**Architecture:** Add one reusable SVG logo component with light and inverse variants, then consume it from the existing global header and footer components. Keep all styling component-scoped, keep the global page layout unchanged, and validate the shared shell through source-contract tests plus the existing Astro QA pipeline.

**Tech Stack:** Astro components, inline SVG, scoped CSS, Vitest, Astro check/build, existing `scan-dist.mjs` QA scanner.

## Global Constraints

- Preserve all 31 generated content files, all routes, canonicals, structured data, pipeline code, and existing service CTA destinations.
- Use only the existing palette: `#10243e`, `#1463ff`, `#ff6b61`, white, and existing surface/line grays.
- Reserve coral for the logo check and primary header CTA.
- Add no remote font, image, icon, analytics, API, JavaScript menu, social link, testimonial, badge, entrepreneur record, or unverified contact detail.
- The global header CTA text is `Comparer des soumissions` and links to `/services/`, the existing service-selection step; service-specific CTAs remain unchanged.
- The footer lists exactly the four current services: toiture, thermopompe, fondations, and inspection de bâtiment.
- Support keyboard focus, reduced motion, 320 px layouts, and sufficient touch targets.

---

### Task 1: Reusable Brand Mark and Premium Header

**Files:**
- Create: `src/components/BrandLogo.astro`
- Modify: `src/components/SiteHeader.astro`
- Create: `tests/brand-shell.test.ts`

**Interfaces:**
- Consumes: existing CSS custom properties from `src/styles/global.css` and the global `/services/` and `/regions/` routes.
- Produces: `BrandLogo.astro` with props `{ inverse?: boolean; compact?: boolean }`; a global header containing the full logo, two navigation links, and the `/services/` CTA.

- [ ] **Step 1: Write failing logo and header contract tests**

Create `tests/brand-shell.test.ts` with source-level assertions that fail against the current components:

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('Maiselio brand shell', () => {
  it('uses the accessible vector brand mark in the global header', () => {
    const logo = source('src/components/BrandLogo.astro');
    const header = source('src/components/SiteHeader.astro');

    expect(logo).toContain('<svg');
    expect(logo).toContain('aria-hidden="true"');
    expect(logo).toContain('logo-check');
    expect(logo).toContain('Maiselio');
    expect(header).toContain("import BrandLogo from './BrandLogo.astro'");
    expect(header).toContain('<BrandLogo');
  });

  it('keeps discovery links and adds the service-selection CTA', () => {
    const header = source('src/components/SiteHeader.astro');

    expect(header).toContain('href="/services/"');
    expect(header).toContain('href="/regions/"');
    expect(header).toContain('Comparer des soumissions');
    expect(header).not.toContain('mailto:');
  });
});
```

- [ ] **Step 2: Run the focused test and confirm RED**

Run: `npm.cmd test -- tests/brand-shell.test.ts`

Expected: FAIL because `BrandLogo.astro`, `logo-check`, and the new CTA do not exist.

- [ ] **Step 3: Implement the minimal reusable SVG logo**

Create `BrandLogo.astro` with typed props and this stable structure:

```astro
---
interface Props {
  inverse?: boolean;
  compact?: boolean;
}

const { inverse = false, compact = false } = Astro.props;
---

<span class:list={['brand-logo', { inverse, compact }]}>
  <svg viewBox="0 0 44 44" aria-hidden="true" focusable="false">
    <path class="logo-house" d="M5 31V17l17-9 17 9v14" />
    <path class="logo-check" d="M13 27l6 6 13-14" />
  </svg>
  <span class="wordmark">Maiselio</span>
</span>
```

Add scoped styles that use `currentColor` for the house, `var(--coral)` for the check, a 42 px desktop symbol, a 36 px mobile symbol, and hide only `.wordmark` when `compact` is explicitly true.

- [ ] **Step 4: Replace the text-only header brand and navigation**

Update `SiteHeader.astro` to import `BrandLogo`, render it inside the existing home anchor, preserve `/services/` and `/regions/`, and replace the mail link with:

```astro
<a class="header-cta" href="/services/">Comparer des soumissions</a>
```

Use a minimum 5 rem desktop header, restrained white surface, 1 px line, balanced spacing, coral pill CTA, visible hover/focus states, and a mobile layout at `42rem` that retains the logo, the two discovery destinations, and the compact CTA label `Comparer` through CSS-only responsive spans.

- [ ] **Step 5: Run focused tests and Astro type checking**

Run: `npm.cmd test -- tests/brand-shell.test.ts`

Expected: PASS.

Run: `npm.cmd exec astro check`

Expected: 0 errors.

- [ ] **Step 6: Commit Task 1**

```powershell
git add src/components/BrandLogo.astro src/components/SiteHeader.astro tests/brand-shell.test.ts
git commit -m "feat(maiselio): introduce premium brand header"
```

### Task 2: Structured Footer and Release Verification

**Files:**
- Modify: `src/components/SiteFooter.astro`
- Modify: `tests/brand-shell.test.ts`
- Verify only: `src/styles/global.css`
- Verify only: `dist/`

**Interfaces:**
- Consumes: `BrandLogo.astro` from Task 1 and the four existing service routes.
- Produces: a responsive global footer with brand, service, territory, company, and legal navigation groups; no public API.

- [ ] **Step 1: Extend the contract test for the footer**

Append these tests inside the existing `describe` block:

```ts
it('renders the inverse brand and every current service in the footer', () => {
  const footer = source('src/components/SiteFooter.astro');

  expect(footer).toContain('<BrandLogo inverse');
  for (const slug of ['toiture', 'thermopompe', 'fondations', 'inspection-batiment']) {
    expect(footer).toContain(`href="/services/${slug}/"`);
  }
});

it('preserves company, contact, and legal destinations', () => {
  const footer = source('src/components/SiteFooter.astro');

  for (const href of ['/a-propos/', '/confidentialite/', '/conditions/', 'mailto:bonjour@maiselio.ca']) {
    expect(footer).toContain(`href="${href}"`);
  }
  expect(footer).toContain('Guides résidentiels du Québec');
});
```

- [ ] **Step 2: Run the focused test and confirm RED**

Run: `npm.cmd test -- tests/brand-shell.test.ts`

Expected: FAIL because the current footer has neither `BrandLogo inverse` nor service navigation.

- [ ] **Step 3: Implement the structured footer**

Import `BrandLogo` and replace the single-row footer with:

```astro
<footer class="site-footer">
  <div class="site-container footer-grid">
    <section class="footer-brand" aria-label="Maiselio">
      <a href="/" aria-label="Maiselio, accueil"><BrandLogo inverse /></a>
      <p>Guides résidentiels du Québec pour mieux préparer, comparer et décider.</p>
    </section>
    <nav aria-labelledby="footer-services"><h2 id="footer-services">Services</h2><!-- four service links --></nav>
    <nav aria-labelledby="footer-explore"><h2 id="footer-explore">Explorer</h2><!-- services, regions, about, contact --></nav>
    <nav aria-labelledby="footer-legal"><h2 id="footer-legal">Informations</h2><!-- privacy and terms --></nav>
  </div>
  <div class="site-container footer-bottom"><p>© {new Date().getFullYear()} Maiselio</p><p>Guides résidentiels du Québec</p></div>
</footer>
```

Style it as a blue-night block with a four-column desktop grid, restrained dividers, muted secondary copy, 44 px minimum link targets where practical, and a one-column mobile stack below `42rem`. Keep all styling scoped to `SiteFooter.astro`.

- [ ] **Step 4: Run focused and existing footer tests**

Run: `npm.cmd test -- tests/brand-shell.test.ts tests/launch-seo.test.ts`

Expected: PASS, including the existing legal-page discovery assertions.

- [ ] **Step 5: Run the complete deterministic QA**

Run: `$env:XDG_CONFIG_HOME=(Join-Path (Get-Location) '.wrangler'); npm.cmd run qa`

Expected: all Vitest files pass, Astro reports 0 errors, the build succeeds, and `scan-dist.mjs` reports 38 HTML pages with 0 errors. No API call occurs.

- [ ] **Step 6: Perform bounded visual verification**

Start the local server with `npm.cmd run dev -- --host 127.0.0.1 --port 4321`. Inspect only these representative routes at desktop and 320 px widths:

- `/`
- `/services/toiture/`
- `/services/toiture/montreal/`

Confirm: no horizontal overflow; full logo remains legible; mobile navigation and CTA remain reachable; footer columns stack; focus rings remain visible; reduced-motion mode introduces no required animation.

- [ ] **Step 7: Commit Task 2**

```powershell
git add src/components/SiteFooter.astro tests/brand-shell.test.ts
git commit -m "feat(maiselio): add structured global footer"
```

- [ ] **Step 8: Final diff audit**

Run: `git diff --check HEAD~2..HEAD`

Run: `git status --short`

Expected: no whitespace errors; only the pre-existing user-owned `.superpowers/sdd/2026-08-10-maiselio-phase-2-content/progress.md` may remain modified; no generated content, research dossier, pipeline file, route, or mockup is included in either implementation commit.
