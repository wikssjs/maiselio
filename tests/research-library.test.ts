import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import generationConfig from '../pipeline/config/generation.json';
import provenanceData from '../pipeline/config/service-research-provenance.json';
import { buildResearchJobs } from '../pipeline/domain/jobs';
import { curationManifest, serviceResearchProvenanceSchema } from '../pipeline/domain/research-curation';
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

  it('persists all 21 curated dossiers at their approved count and source verdict', async () => {
    for (const service of curationManifest.services) {
      const dossier = dossierSchema.parse(
        JSON.parse(await readFile(join(servicesRoot, `${service.slug}.json`), 'utf8')),
      );

      expect(dossier.facts).toHaveLength(service.approvedFactIds.length);
      expect(new Set(dossier.facts.map(({ sourceUrl }) => sourceUrl)).size).toBe(service.approvedSourceCount);
      expect(dossier.facts.length).toBeGreaterThanOrEqual(6);
      expect(new Set(dossier.facts.map(({ sourceUrl }) => sourceUrl)).size).toBeGreaterThanOrEqual(2);
    }
  });

  it('drops the known false green-loan and generalized Ahuntsic claims', async () => {
    const rejectedStatements = {
      cuisine:
        'JG Lessard rappelle que le Prêt canadien pour des maisons plus vertes offre toujours en 2026 un financement sans intérêt pouvant atteindre 40 000 $, remboursable sur une période maximale de 10 ans.',
      'portes-fenetres':
        'La même page de Ressources naturelles Canada indique que ce prêt offrait un financement sans intérêt d’un montant minimal de 5 000 $ et maximal de 40 000 $, remboursable sur une période maximale de 10 ans pour des rénovations admissibles visant notamment l’efficacité énergétique de l’habitation.',
      pavage:
        'À Montréal, l’asphalte peut être utilisée comme revêtement seulement pour la réfection d’une seule case de stationnement en cour avant ou pour la réfection d’au plus trois cases de stationnement lorsque l’accès se fait par une ruelle.',
    } as const;

    for (const [slug, statement] of Object.entries(rejectedStatements)) {
      const dossier = dossierSchema.parse(JSON.parse(await readFile(join(servicesRoot, `${slug}.json`), 'utf8')));
      expect(dossier.facts.map((fact) => fact.statement)).not.toContain(statement);
    }
  });

  it('records strict byte provenance for every one of the 31 new dossiers', async () => {
    const provenance = serviceResearchProvenanceSchema.parse(provenanceData);
    const expectedSlugs = jobs.map(({ slug }) => slug).filter((slug) => !protectedSlugs.includes(slug));

    expect(provenance.services.map(({ slug }) => slug)).toEqual(expectedSlugs);
    expect(provenance.services.filter(({ mode }) => mode === 'perplexity')).toHaveLength(4);
    expect(provenance.services.filter(({ mode }) => mode === 'perplexity-curated')).toHaveLength(21);
    expect(provenance.services.filter(({ mode }) => mode === 'approved-sources')).toHaveLength(6);

    for (const entry of provenance.services) {
      const bytes = await readFile(join(servicesRoot, `${entry.slug}.json`));
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.outputSha256);
      if (entry.mode === 'perplexity-curated') {
        const decision = curationManifest.services.find(({ slug }) => slug === entry.slug)!;
        expect(entry.sourceSha256).toBe(decision.sourceSha256);
        expect(entry.approvedFactIds).toEqual(decision.approvedFactIds);
      }
    }
  });
});
