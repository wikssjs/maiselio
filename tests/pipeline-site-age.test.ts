import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { monthsActive } from '../pipeline/domain/site-age';
import { importSiteAges } from '../pipeline/scripts/import-site-ages';

const empireRoot = 'C:\\Users\\bellj\\OneDrive\\Desktop\\Programmatic seo\\Empire-PSEO';
const siteAgeSource = join(empireRoot, 'sites_age.json');

describe('canonical site age source', () => {
  it('parses all existing records, has no duplicate domains, and uses valid ISO registration dates', async () => {
    const source = JSON.parse(await readFile(siteAgeSource, 'utf8')) as {
      sites: Record<string, { registered: string; niche: string }>;
    };
    const domains = Object.keys(source.sites);

    expect(domains).toHaveLength(46);
    expect(new Set(domains).size).toBe(domains.length);
    for (const { registered } of Object.values(source.sites)) {
      expect(registered).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${registered}T00:00:00.000Z`).toISOString().slice(0, 10)).toBe(registered);
    }
    expect(source.sites['prix-deneigement.ca']).toMatchObject({ registered: '2025-11-24', niche: 'deneigement' });
    expect(source.sites['soumission-porte-garage.ca']).toMatchObject({
      registered: '2026-06-06',
      niche: 'porte_garage',
    });
  });
});

describe('site age importer', () => {
  it('writes the deterministic normalized artifact without modifying the canonical source', async () => {
    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'maiselio-site-ages-'));
    const outputPath = join(temporaryDirectory, 'site-ages.json');
    const sourceBefore = await readFile(siteAgeSource);
    const sourceShaBefore = createHash('sha256').update(sourceBefore).digest('hex');

    try {
      await importSiteAges(siteAgeSource, outputPath);
      const artifact = JSON.parse(await readFile(outputPath, 'utf8')) as {
        generatedAt: string;
        sites: Array<{ domain: string; registered: string; niche: string }>;
      };

      expect(artifact.generatedAt).toBe('2026-06-09');
      expect(artifact.sites).toHaveLength(46);
      expect(artifact.sites).toContainEqual({
        domain: 'prix-deneigement.ca',
        registered: '2025-11-24',
        niche: 'deneigement',
      });
      expect(artifact.sites).toContainEqual({
        domain: 'soumission-porte-garage.ca',
        registered: '2026-06-06',
        niche: 'porte_garage',
      });
      expect(createHash('sha256').update(await readFile(siteAgeSource)).digest('hex')).toBe(sourceShaBefore);
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  });

  it('rejects a source with a duplicate domain key', async () => {
    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'maiselio-site-age-duplicate-'));
    const duplicateSourcePath = join(temporaryDirectory, 'sites_age.json');
    const outputPath = join(temporaryDirectory, 'site-ages.json');
    const source = await readFile(siteAgeSource, 'utf8');
    const duplicateRecord = `    "prix-deneigement.ca": {"registered":"2025-11-24","niche":"deneigement"},\n`;

    try {
      await writeFile(duplicateSourcePath, source.replace('    "prix-toiture.ca": {', `${duplicateRecord}    "prix-toiture.ca": {`));
      await expect(importSiteAges(duplicateSourcePath, outputPath)).rejects.toThrow(/Duplicate site domain.*prix-deneigement\.ca/i);
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  });
});

describe('site age normalization', () => {
  it('uses the supplied GSC export end date and clamps very young sites to one month', () => {
    expect(monthsActive('2025-11-24', '2026-06-09')).toBeCloseTo(6.5, 1);
    expect(monthsActive('2026-06-06', '2026-06-09')).toBe(1);
  });
});
