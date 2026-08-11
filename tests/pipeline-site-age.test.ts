import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { monthsActive } from '../pipeline/domain/site-age';
import { importSiteAges } from '../pipeline/scripts/import-site-ages';

function findEmpireRoot(start: string): string {
  let candidate = dirname(start);
  while (dirname(candidate) !== candidate) {
    if (existsSync(join(candidate, 'sites_age.json'))) return candidate;
    candidate = dirname(candidate);
  }
  throw new Error('Could not find the Empire-PSEO root containing sites_age.json.');
}

const empireRoot = findEmpireRoot(fileURLToPath(import.meta.url));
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

  it('rejects a duplicate key without a dot before JSON parsing can discard it', async () => {
    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'maiselio-site-age-duplicate-'));
    const duplicateSourcePath = join(temporaryDirectory, 'sites_age.json');
    const outputPath = join(temporaryDirectory, 'site-ages.json');
    const source = await readFile(siteAgeSource, 'utf8');
    const duplicateRecord = `    "legacy": {"registered":"2025-11-24","niche":"deneigement"},\n`;

    try {
      await writeFile(
        duplicateSourcePath,
        source.replace('    "prix-toiture.ca": {', `${duplicateRecord}${duplicateRecord}    "prix-toiture.ca": {`),
      );
      await expect(importSiteAges(duplicateSourcePath, outputPath)).rejects.toThrow(/Duplicate site domain.*legacy/i);
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  });

  it('refuses an output path that resolves to its source path without modifying the source', async () => {
    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'maiselio-site-age-alias-'));
    const sourcePath = join(temporaryDirectory, 'sites_age.json');
    const outputAlias = join(temporaryDirectory, 'nested', '..', 'sites_age.json');
    const source = await readFile(siteAgeSource);

    try {
      await writeFile(sourcePath, source);
      await expect(importSiteAges(sourcePath, outputAlias)).rejects.toThrow(/output.*source/i);
      expect(await readFile(sourcePath)).toEqual(source);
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
