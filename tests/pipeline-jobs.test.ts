import { describe, expect, it } from 'vitest';
import { buildResearchJobs, buildWritingJobs } from '../pipeline/domain/jobs';
import config from '../pipeline/config/generation.json';
import { calculateGeneratedPageWordCount, generatedPageSchema } from '../pipeline/domain/schema';
import localPages from '../src/content/local-pages.json';
import territories from '../pipeline/config/territories.json';
import { getResearchTerritory, territoriesConfigSchema } from '../pipeline/domain/territories';
import { getMunicipalProfile } from '../pipeline/domain/municipal-data';

describe('pilot jobs', () => {
  it('configures deep research with the approved concurrency and ten-minute timeout', () => {
    expect(config.models.perplexity.default).toBe('sonar-deep-research');
    expect(config.perplexityTimeoutMs).toBe(600_000);
    expect(config.perplexityConcurrency).toBe(8);
  });

  it('defines accepted and excluded geographic anchors for Montreal research', () => {
    const montrealRegion = territories.regions.find((territory) => territory.slug === 'montreal-region');

    expect(montrealRegion).toMatchObject({ name: 'Région de Montréal' });
    expect(montrealRegion?.acceptedGeographies).toEqual(
      expect.arrayContaining([
        'Région administrative de Montréal',
        'Montréal (06)',
        'Agglomération de Montréal',
        'Île de Montréal',
      ]),
    );
    expect(montrealRegion?.excludedGeographies).toEqual(
      expect.arrayContaining([
        'Communauté métropolitaine de Montréal',
        'CMM',
        'RMR de Montréal',
        'Région métropolitaine de Montréal',
        'Grand Montréal',
        'Couronne Nord',
        'Couronne Sud',
        'Laval',
        'Longueuil',
      ]),
    );
    expect(montrealRegion?.requireAllFactsAccepted).toBe(true);
    expect([...territories.regions, ...territories.cities]).toHaveLength(11);
    expect([...territories.regions, ...territories.cities].every((territory) => territory.name.length > 0)).toBe(true);
    expect(
      [...territories.regions, ...territories.cities].every(
        (territory) => territory.acceptedGeographies.length > 0,
      ),
    ).toBe(true);
  });

  it('strictly validates territory configs while allowing omitted research guidance', () => {
    const minimal = {
      regions: [{ slug: 'test-region', name: 'Test', acceptedGeographies: ['Test'] }],
      cities: [{ slug: 'test-city', name: 'Test City', acceptedGeographies: ['Test City'] }],
    };

    expect(territoriesConfigSchema.parse(minimal)).toMatchObject(minimal);
    expect(() =>
      territoriesConfigSchema.parse({
        ...minimal,
        cities: [{ ...minimal.cities[0], unexpectedGuidance: 'not allowed' }],
      }),
    ).toThrow();
  });

  it('does not resolve territory guidance across region and city kinds', () => {
    expect(() =>
      getResearchTerritory({ id: 'city:montreal-region', kind: 'city', slug: 'montreal-region' }),
    ).toThrow('Unknown research territory "montreal-region".');
    expect(() =>
      getResearchTerritory({ id: 'region:montreal', kind: 'region', slug: 'montreal' }),
    ).toThrow('Unknown research territory "montreal".');
  });

  it('shares the Montreal administrative-region semantic ID with its aggregate profile', () => {
    const researchJob = buildResearchJobs(config).find(({ id }) => id === 'region:montreal-region');
    const profile = getMunicipalProfile('montreal-region');

    expect(researchJob).toMatchObject({ kind: 'region', slug: profile?.slug });
    expect(researchJob?.id).toBe(`region:${profile?.slug}`);
    expect(profile).toMatchObject({
      slug: 'montreal-region',
      kind: 'region',
      population: 2_004_265,
      areaKm2: 498.3,
    });
    expect(getResearchTerritory(researchJob!)).toMatchObject({ name: 'Région de Montréal' });
  });

  it('builds 15 reusable research jobs', () => {
    const jobs = buildResearchJobs(config);
    expect(jobs).toHaveLength(15);
    expect(new Set(jobs.map((job) => job.id)).size).toBe(15);
    expect(jobs.map((job) => job.id)).toEqual([
      'service:toiture',
      'service:thermopompe',
      'service:fondations',
      'service:inspection-batiment',
      'region:montreal-region',
      'region:monteregie',
      'region:capitale-nationale',
      'region:laurentides',
      'region:outaouais',
      'city:montreal',
      'city:quebec',
      'city:laval',
      'city:gatineau',
      'city:longueuil',
      'city:saint-jerome',
    ]);
  });

  it('builds exactly 31 writing jobs', () => {
    const jobs = buildWritingJobs(config, localPages);
    expect(jobs.filter((job) => job.kind === 'service')).toHaveLength(4);
    expect(jobs.filter((job) => job.kind === 'region')).toHaveLength(5);
    expect(jobs.filter((job) => job.kind === 'city')).toHaveLength(6);
    expect(jobs.filter((job) => job.kind === 'local')).toHaveLength(16);
    expect(new Set(jobs.map((job) => job.id)).size).toBe(31);
    expect(jobs.filter((job) => job.kind === 'local').map((job) => job.id)).toEqual([
      'local:toiture:montreal',
      'local:toiture:quebec',
      'local:toiture:laval',
      'local:toiture:monteregie',
      'local:toiture:capitale-nationale',
      'local:thermopompe:montreal',
      'local:thermopompe:quebec',
      'local:thermopompe:monteregie',
      'local:thermopompe:capitale-nationale',
      'local:fondations:montreal',
      'local:fondations:laval',
      'local:fondations:monteregie',
      'local:fondations:laurentides',
      'local:inspection-batiment:montreal',
      'local:inspection-batiment:quebec',
      'local:inspection-batiment:gatineau',
    ]);
  });

  it('rejects a local page outside the approved service and territory inventory', () => {
    expect(() =>
      buildWritingJobs(config, [...localPages, { service: 'service-inconnue', territory: 'montreal' }]),
    ).toThrow('Unknown approved service "service-inconnue"');

    expect(() =>
      buildWritingJobs(config, [...localPages, { service: 'toiture', territory: 'territoire-inconnu' }]),
    ).toThrow('Unknown approved territory "territoire-inconnu"');
  });

  it('derives word count from generated prose and rejects a model-supplied count', () => {
    const page = {
      id: 'service:toiture',
      kind: 'service' as const,
      service: 'toiture',
      territory: null,
      title: 'Titre de page valide',
      description: 'Description suffisamment longue pour respecter le contrat.',
      intro: 'un deux trois quatre cinq six sept huit neuf dix',
      sections: Array.from({ length: 4 }, (_, index) => ({
        heading: `Section ${index + 1}`,
        body: 'quatre cinq six sept huit',
      })),
      faqs: Array.from({ length: 3 }, () => ({
        question: 'Question neuf?',
        answer: 'dix onze douze treize quatorze',
      })),
      sources: [
        { label: 'Source une', url: 'https://example.com/one', consultedAt: '2026-08-10' },
        { label: 'Source deux', url: 'https://example.com/two', consultedAt: '2026-08-10' },
      ],
    };

    expect(calculateGeneratedPageWordCount(page)).toBe(59);
    expect(generatedPageSchema.parse(page).wordCount).toBe(59);
    expect(() => generatedPageSchema.parse({ ...page, wordCount: 1 })).toThrow();
  });
});
