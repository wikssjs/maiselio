import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { buildResearchJobs, buildWritingJobs } from '../pipeline/domain/jobs';
import config from '../pipeline/config/generation.json';
import {
  calculateGeneratedPageWordCount,
  generatedPageSchema,
  researchJobSchema,
} from '../pipeline/domain/schema';
import localPages from '../src/content/local-pages.json';
import territories from '../pipeline/config/territories.json';
import { territoriesConfigSchema } from '../pipeline/domain/territories';
import { getMunicipalProfile } from '../pipeline/domain/municipal-data';
import { getServices } from '../src/domain/content';
import { serviceSchema } from '../src/domain/schema';
import { expectedApprovedSourceUrls, expectedResearchPolicies } from './fixtures/research-policies';

describe('pilot jobs', () => {
  it('loads pipeline jobs under Node and tsx without Vite transforms', () => {
    const output = execFileSync(
      process.execPath,
      [
        '--require',
        './scripts/tsx-windows-user-shim.cjs',
        '--import',
        'tsx',
        '--input-type=module',
        '--eval',
        "import { buildResearchJobs } from './pipeline/domain/jobs.ts'; console.log(typeof buildResearchJobs);",
      ],
      { cwd: process.cwd(), encoding: 'utf8' },
    );

    expect(output.trim()).toBe('function');
  });

  it('keeps the approved hard validation ranges for every page kind', () => {
    expect(config.wordRanges).toEqual({
      service: { min: 1400, max: 2200 },
      region: { min: 900, max: 1400 },
      city: { min: 900, max: 1300 },
      local: { min: 1100, max: 1750 },
    });
  });

  it('configures deep research with the approved concurrency and ten-minute timeout', () => {
    expect(config.models.perplexity.default).toBe('sonar-deep-research');
    expect(config.perplexityTimeoutMs).toBe(600_000);
    expect(config.perplexityConcurrency).toBe(8);
  });

  it('keeps only display identity in territory config because CSV profiles replace territorial research', () => {
    const montrealRegion = territories.regions.find((territory) => territory.slug === 'montreal-region');

    expect(montrealRegion).toMatchObject({ name: 'Région de Montréal' });
    expect(Object.keys(montrealRegion!)).toEqual(['slug', 'name']);
    expect([...territories.regions, ...territories.cities]).toHaveLength(11);
    expect([...territories.regions, ...territories.cities].every((territory) => territory.name.length > 0)).toBe(true);
  });

  it('strictly validates territory display configs and rejects obsolete research guidance', () => {
    const minimal = {
      regions: [{ slug: 'test-region', name: 'Test' }],
      cities: [{ slug: 'test-city', name: 'Test City' }],
    };

    expect(territoriesConfigSchema.parse(minimal)).toMatchObject(minimal);
    expect(() =>
      territoriesConfigSchema.parse({
        ...minimal,
        cities: [{ ...minimal.cities[0], unexpectedGuidance: 'not allowed' }],
      }),
    ).toThrow();
  });

  it('shares territory slugs with the committed aggregate profiles without research jobs', () => {
    const profile = getMunicipalProfile('montreal-region');

    expect(profile).toMatchObject({
      slug: 'montreal-region',
      kind: 'region',
      population: 2_004_265,
      areaKm2: 498.3,
    });
    expect(territories.regions.find(({ slug }) => slug === profile?.slug)).toMatchObject({ name: 'Région de Montréal' });
  });

  it('builds a research job for every canonical service in exact catalogue order', () => {
    const jobs = buildResearchJobs(config);
    expect(jobs).toHaveLength(35);
    expect(new Set(jobs.map((job) => job.id)).size).toBe(35);
    expect(jobs.map((job) => job.slug)).toEqual(getServices().map((service) => service.slug));
    expect(jobs.every(({ kind }) => kind === 'service')).toBe(true);
  });

  it('propagates validated research policies to only the six rejected service jobs', () => {
    const jobs = buildResearchJobs(config);
    const jobsWithPolicy = jobs.filter((job) => job.researchPolicy !== undefined);

    expect(jobsWithPolicy.map(({ slug }) => slug)).toEqual(Object.keys(expectedResearchPolicies));
    for (const [slug, policy] of Object.entries(expectedResearchPolicies)) {
      expect(jobs.find((job) => job.slug === slug)?.researchPolicy).toMatchObject(policy);
      expect(getServices().find((service) => service.slug === slug)?.researchPolicy).toMatchObject(policy);
    }
    expect(jobs.filter((job) => job.researchPolicy === undefined)).toHaveLength(29);
    expect(jobs.find((job) => job.slug === 'agrandissement')).not.toHaveProperty('researchPolicy');
    expect(jobs.find((job) => job.slug === 'toiture')).not.toHaveProperty('researchPolicy');
  });

  it('loads the exact 38 reviewed source entries without duplicates inside a service allowlist', () => {
    const jobs = buildResearchJobs(config);
    const expectedCounts = { beton: 5, electricite: 8, excavation: 6, maconnerie: 7, 'revetement-exterieur': 6, terrasse: 6 };
    let total = 0;

    for (const [slug, expectedUrls] of Object.entries(expectedApprovedSourceUrls)) {
      const sources = jobs.find((job) => job.slug === slug)?.researchPolicy?.approvedSources ?? [];
      const urls = sources.map(({ url }) => url);
      expect(urls).toEqual(expectedUrls);
      expect(sources).toHaveLength(expectedCounts[slug as keyof typeof expectedCounts]);
      expect(new Set(urls).size).toBe(urls.length);
      for (const source of sources) {
        expect(new URL(source.url).protocol).toBe('https:');
        expect(new URL(source.url).pathname).not.toBe('/');
        expect(source.label.length).toBeGreaterThan(1);
        expect(source.scope.length).toBeGreaterThan(1);
        expect(source.allowedClaims.length).toBeGreaterThan(0);
        expect(source.limits.length).toBeGreaterThan(0);
        expect(source.publishedAt === null || /^\d{4}-\d{2}-\d{2}$/.test(source.publishedAt)).toBe(true);
      }
      total += sources.length;
    }

    expect(total).toBe(38);
  });

  it('allows concrete paving claims without reopening asphalt and non-concrete paving drift', () => {
    const policy = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!.researchPolicy!;
    const claims = policy.approvedSources.flatMap(({ allowedClaims }) => allowedClaims).join(' ');
    const exclusions = policy.excludedTopics.join(' ');

    expect(claims).toMatch(/pavé de béton|pavé ou en béton/i);
    expect(exclusions).toMatch(/asphaltage.*scellant d’asphalte.*pavage non-béton/is);
    expect(exclusions).not.toMatch(/(?:^|, )pavage et détails génériques/i);
  });

  it('keeps every concrete source on-topic and every concrete claim outside excluded subjects', () => {
    const policy = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!.researchPolicy!;
    const sources = policy.approvedSources;
    const claims = sources.flatMap(({ allowedClaims }) => allowedClaims);
    const excludedOverlapPatterns = [
      /\bpatios?\b|\bterrasses?\b|\bbalcons?\b|contours? de piscine|escaliers? extérieurs?/i,
      /\basphalte\b|\basphaltage\b|scellant d’asphalte|\binterbloc\b|\bpierre\b|pavé ou/i,
      /\bfondations?\b|\bisolation\b|bris thermiques?|\bsous-sols?\b|\bpyrite\b/i,
    ];
    const overlappingClaims = sources.flatMap(({ allowedClaims }) =>
      allowedClaims.filter((claim) => excludedOverlapPatterns.some((pattern) => pattern.test(claim))),
    );
    const sourcesWithoutConcreteClaim = sources
      .filter(({ allowedClaims }) => !allowedClaims.some((claim) => /béton|silice cristalline/i.test(claim)))
      .map(({ url }) => url);
    const genericAdministrativeClaims = claims.filter((claim) =>
      /\bpermis\b|certificat d’autorisation|bordure de rue|\btrottoir\b|\b\d+(?:[,.]\d+)?\s*m\b|18 mois|deux allées/i.test(
        claim,
      ),
    );
    const uniqueClaims = new Set(claims);

    expect({ overlappingClaims, sourcesWithoutConcreteClaim, genericAdministrativeClaims }).toEqual({
      overlappingClaims: [],
      sourcesWithoutConcreteClaim: [],
      genericAdministrativeClaims: [],
    });
    expect(uniqueClaims.size).toBe(7);
    expect(uniqueClaims.size).toBe(claims.length);
    expect(policy.factBudget).toEqual({ min: 4, max: 7 });
    expect(policy.factBudget.max).toBeLessThanOrEqual(uniqueClaims.size);
  });

  it('keeps the RBQ masonry print date out of publishedAt', () => {
    const rbqUrl =
      'https://www.rbq.gouv.qc.ca/services-en-ligne/licence/determiner-la-licence-requise/liste-des-sous-categories/?cHash=8800c968d8fa2b4c4a6a41739d715e70&tx_gdlr_pi1%5Bexternal%5D=1&tx_gdlr_pi1%5Bsubcat%5D=22';
    const source = buildResearchJobs(config)
      .find(({ slug }) => slug === 'maconnerie')!
      .researchPolicy!.approvedSources.find(({ url }) => url === rbqUrl)!;

    expect(source.publishedAt).toBeNull();
  });

  it('strictly validates complete research policies at registry and job boundaries', () => {
    const service = getServices().find(({ slug }) => slug === 'beton')!;
    const job = buildResearchJobs(config).find(({ slug }) => slug === 'beton')!;
    const { currentCodePolicy: _serviceCurrentCodePolicy, ...partialServicePolicy } = service.researchPolicy!;
    const { currentCodePolicy: _jobCurrentCodePolicy, ...partialJobPolicy } = job.researchPolicy!;

    expect(() => serviceSchema.parse({ ...service, researchPolicy: partialServicePolicy })).toThrow();
    expect(() => researchJobSchema.parse({ ...job, researchPolicy: partialJobPolicy })).toThrow();
    expect(() =>
      researchJobSchema.parse({
        ...job,
        researchPolicy: { ...job.researchPolicy, unexpectedPolicyRule: 'not allowed' },
      }),
    ).toThrow();
    expect(() =>
      researchJobSchema.parse({
        ...job,
        researchPolicy: { ...job.researchPolicy, factBudget: { min: 15, max: 8 } },
      }),
    ).toThrow();
    const approvedSource = job.researchPolicy!.approvedSources[0]!;
    expect(() =>
      researchJobSchema.parse({
        ...job,
        researchPolicy: {
          ...job.researchPolicy,
          approvedSources: [...job.researchPolicy!.approvedSources, approvedSource],
        },
      }),
    ).toThrow();
    expect(() =>
      researchJobSchema.parse({
        ...job,
        researchPolicy: {
          ...job.researchPolicy,
          approvedSources: [{ ...approvedSource, url: 'http://example.com/not-official' }],
        },
      }),
    ).toThrow();
  });

  it('keeps every region, city, and local writing job while adding all catalogue services', () => {
    const jobs = buildWritingJobs(config, localPages);
    expect(jobs.filter((job) => job.kind === 'service')).toHaveLength(35);
    expect(jobs.filter((job) => job.kind === 'region')).toHaveLength(5);
    expect(jobs.filter((job) => job.kind === 'city')).toHaveLength(6);
    expect(jobs.filter((job) => job.kind === 'local')).toHaveLength(16);
    expect(new Set(jobs.map((job) => job.id)).size).toBe(62);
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
