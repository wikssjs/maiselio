import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import generationConfig from '../pipeline/config/generation.json';
import { buildResearchJobs } from '../pipeline/domain/jobs';
import { dossierSchema } from '../pipeline/domain/schema';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const servicesRoot = join(projectRoot, 'pipeline', 'research', 'services');
const jobs = buildResearchJobs(generationConfig);
const protectedSlugs = ['fondations', 'inspection-batiment', 'thermopompe', 'toiture'];
const deterministicFactCounts = {
  beton: 7,
  electricite: 24,
  excavation: 18,
  maconnerie: 20,
  'revetement-exterieur': 18,
  terrasse: 18,
} as const;

describe('complete service research library', () => {
  it('contains exactly one structurally valid dossier for every catalogue service', async () => {
    const expectedSlugs = jobs.map(({ slug }) => slug).sort();
    const files = (await readdir(servicesRoot)).filter((file) => file.endsWith('.json')).sort();

    expect(files).toEqual(expectedSlugs.map((slug) => `${slug}.json`));
    expect(files).toHaveLength(35);
    expect(expectedSlugs.filter((slug) => !protectedSlugs.includes(slug))).toHaveLength(31);

    for (const slug of expectedSlugs) {
      const dossier = dossierSchema.parse(JSON.parse(await readFile(join(servicesRoot, `${slug}.json`), 'utf8')));
      expect({ id: dossier.id, kind: dossier.kind, slug: dossier.slug }).toEqual({
        id: `service:${slug}`,
        kind: 'service',
        slug,
      });
    }
  });

  it('persists the six deterministic dossiers as exact approved claims and never source limits', async () => {
    for (const [slug, expectedCount] of Object.entries(deterministicFactCounts)) {
      const job = jobs.find((candidate) => candidate.slug === slug)!;
      const dossier = dossierSchema.parse(JSON.parse(await readFile(join(servicesRoot, `${slug}.json`), 'utf8')));
      const expectedFacts = job.researchPolicy!.approvedSources.flatMap((source) =>
        source.allowedClaims.map((statement) => ({
          statement,
          sourceLabel: source.label,
          sourceUrl: source.url,
          publishedAt: source.publishedAt,
          consultedAt: '2026-08-11',
          scope: source.scope,
        })),
      );
      const limits = job.researchPolicy!.approvedSources.flatMap(({ limits: sourceLimits }) => sourceLimits);

      expect(dossier.facts).toEqual(expectedFacts);
      expect(dossier.facts).toHaveLength(expectedCount);
      for (const limit of limits) expect(dossier.facts.map(({ statement }) => statement)).not.toContain(limit);
    }
  });
});
