import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import municipalProfilesData from '../pipeline/data/municipal-profiles.json';
import siteAgesData from '../pipeline/data/site-ages.json';
import { buildLocalCandidates } from '../pipeline/scripts/build-local-candidates';
import { importGscSignals } from '../pipeline/scripts/import-gsc-signals';
import { rankLocalCandidates, type LocalSignalRow } from '../pipeline/domain/local-candidates';
import { matchCities, type MunicipalProfileIdentity } from '../pipeline/domain/city-matcher';
import { normalizeGscExport } from '../pipeline/domain/gsc-signals';
import { serviceRegistry } from '../pipeline/domain/service-registry';
import type { SiteAgesArtifact } from '../pipeline/domain/site-age';

const municipalProfiles = municipalProfilesData as MunicipalProfileIdentity[];
const projectRoot = join(import.meta.dirname, '..');
const fixturePath = join(projectRoot, 'pipeline', 'fixtures', 'gsc', 'local-export.json');
const localPagesPath = join(projectRoot, 'src', 'content', 'local-pages.json');
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'maiselio-gsc-'));
  temporaryDirectories.push(directory);
  return directory;
}

function validExport() {
  return {
    generatedAt: '2026-08-10T14:30:00.000Z',
    startDate: '2025-08-11',
    endDate: '2026-08-10',
    requestedDays: 365,
    partialDataWarning: null,
    secret: 'must-not-survive',
    sites: [
      {
        domain: 'PRIX-COUVREUR.CA',
        propertyUrl: 'sc-domain:prix-couvreur.ca',
        group: 'qc',
        ignored: true,
        rows: [
          {
            query: 'Couvreur Montréal',
            page: 'https://prix-couvreur.ca/montreal',
            clicks: 2,
            impressions: 40,
            ctr: 0.05,
            position: 4,
            unknown: 'discard me',
          },
        ],
      },
    ],
  };
}

describe('GSC export normalization', () => {
  it('keeps only the documented detailed export fields and canonicalizes domains', () => {
    expect(normalizeGscExport(validExport())).toEqual({
      generatedAt: '2026-08-10T14:30:00.000Z',
      startDate: '2025-08-11',
      endDate: '2026-08-10',
      requestedDays: 365,
      partialDataWarning: null,
      sites: [
        {
          domain: 'prix-couvreur.ca',
          propertyUrl: 'sc-domain:prix-couvreur.ca',
          group: 'qc',
          rows: [
            {
              query: 'Couvreur Montréal',
              page: 'https://prix-couvreur.ca/montreal',
              clicks: 2,
              impressions: 40,
              ctr: 0.05,
              position: 4,
            },
          ],
        },
      ],
    });
  });

  it.each([
    ['non-ISO generated timestamp', { generatedAt: 'August 10, 2026' }],
    ['invalid date range', { startDate: '2026-08-11' }],
    ['negative clicks', { sites: [{ ...validExport().sites[0], rows: [{ ...validExport().sites[0]!.rows[0], clicks: -1 }] }] }],
    ['invalid CTR', { sites: [{ ...validExport().sites[0], rows: [{ ...validExport().sites[0]!.rows[0], ctr: 1.1 }] }] }],
    ['negative position', { sites: [{ ...validExport().sites[0], rows: [{ ...validExport().sites[0]!.rows[0], position: -1 }] }] }],
    ['non-HTTP page', { sites: [{ ...validExport().sites[0], rows: [{ ...validExport().sites[0]!.rows[0], page: 'not-a-url' }] }] }],
  ])('rejects %s', (_label, override) => {
    expect(() => normalizeGscExport({ ...validExport(), ...override })).toThrow();
  });
});

describe('canonical city matching', () => {
  it('normalizes accents and case without returning regional profiles', () => {
    expect(matchCities('ENTREPRENEUR À MONTRÉAL', 'https://example.ca/services', municipalProfiles)).toEqual([
      { citySlug: 'montreal', evidence: 'query' },
    ]);
    expect(matchCities('entrepreneur Laurentides', 'https://example.ca/services', municipalProfiles)).toEqual([]);
  });

  it('recognizes Québec city aliases in either language', () => {
    expect(matchCities('couvreur Québec City', 'https://example.ca/services', municipalProfiles)).toEqual([
      { citySlug: 'quebec', evidence: 'query' },
    ]);
    expect(matchCities('roof repair', 'https://example.ca/villes/ville-de-quebec/', municipalProfiles)).toEqual([
      { citySlug: 'quebec', evidence: 'page' },
    ]);
  });

  it('detects a canonical city slug in the URL path and combines matching evidence', () => {
    expect(
      matchCities('Déneigement Saint-Jérôme', 'https://example.ca/services/saint-jerome/?source=test', municipalProfiles),
    ).toEqual([{ citySlug: 'saint-jerome', evidence: 'both' }]);
  });

  it('suppresses aliases shared by multiple canonical city profiles', () => {
    const ambiguousProfiles: MunicipalProfileIdentity[] = [
      { slug: 'springfield-est', name: 'Springfield', kind: 'city' },
      { slug: 'springfield-ouest', name: 'Springfield', kind: 'city' },
    ];

    expect(matchCities('service Springfield', 'https://example.ca/springfield', ambiguousProfiles)).toEqual([]);
  });

  it('does not match city names inside longer words or provincial Québec phrases', () => {
    expect(matchCities('entrepreneur Lavaltrie', 'https://example.ca/services', municipalProfiles)).toEqual([]);
    expect(matchCities('services partout au Québec', 'https://example.ca/province', municipalProfiles)).toEqual([]);
    expect(matchCities('entrepreneur', 'https://montreal-example.ca/services', municipalProfiles)).toEqual([]);
    expect(matchCities('entrepreneur', 'https://montreal-example.ca/%ZZ', municipalProfiles)).toEqual([]);
  });

  it('distinguishes a provincial Québec path from the Ville de Québec alias', () => {
    expect(matchCities('entrepreneur', 'https://example.ca/services-partout-au-quebec', municipalProfiles)).toEqual([]);
    expect(matchCities('entrepreneur', 'https://example.ca/ville-de-quebec', municipalProfiles)).toEqual([
      { citySlug: 'quebec', evidence: 'page' },
    ]);
  });
});

function signal(overrides: Partial<LocalSignalRow> = {}): LocalSignalRow {
  return {
    domain: 'prix-couvreur.ca',
    exportEndDate: '2026-08-10',
    citySlug: 'montreal',
    evidence: 'query',
    query: 'couvreur montreal',
    page: 'https://prix-couvreur.ca/montreal',
    clicks: 1,
    impressions: 25,
    ctr: 0.04,
    position: 5,
    ...overrides,
  };
}

const rankingRegistry = [
  { slug: 'toiture', legacyDomains: ['prix-couvreur.ca', 'soumission-toiture.ca'] },
  { slug: 'plomberie', legacyDomains: ['soumission-plombier.ca'] },
];

const rankingAges = [
  { domain: 'prix-couvreur.ca', registered: '2026-06-10', niche: 'toiture' },
  { domain: 'soumission-toiture.ca', registered: '2025-08-10', niche: 'toiture' },
  { domain: 'soumission-plombier.ca', registered: '2026-06-10', niche: 'plomberie' },
];

describe('local candidate ranking', () => {
  it('uses the exact OR eligibility boundary and keeps raw GSC metrics', () => {
    const candidates = rankLocalCandidates(
      [
        signal({ query: 'below', clicks: 0, impressions: 24, ctr: 0 }),
        signal({ query: 'click eligible', clicks: 1, impressions: 0, ctr: 0 }),
        signal({ query: 'impression eligible', clicks: 0, impressions: 25, ctr: 0 }),
      ],
      rankingRegistry,
      rankingAges,
    );

    expect(candidates.map(({ query }) => query).sort()).toEqual(['click eligible', 'impression eligible']);
    expect(candidates.find(({ query }) => query === 'impression eligible')?.rawMetrics).toEqual({
      clicks: 0,
      impressions: 25,
      ctr: 0,
      position: 5,
    });
    expect(candidates.every(({ recommended }) => recommended)).toBe(true);
  });

  it('applies the exact base score, both-evidence boost and monthly normalization', () => {
    const [candidate] = rankLocalCandidates(
      [signal({ clicks: 2, impressions: 40, ctr: 0.05, position: 4, evidence: 'both' })],
      rankingRegistry,
      rankingAges,
    );

    expect(candidate).toMatchObject({
      serviceSlug: 'toiture',
      citySlug: 'montreal',
      evidence: 'both',
      baseScore: 262.5,
      recommended: true,
      globalRank: 1,
      serviceRank: 1,
    });
    expect(candidate?.monthsActive).toBeCloseTo(2, 1);
    expect(candidate?.monthlyScore).toBeCloseTo(131, 0);
  });

  it('maps only exact registry legacyDomains and excludes moving, snow removal and unknown domains', () => {
    const candidates = rankLocalCandidates(
      [
        signal(),
        signal({ domain: 'super-toiture.ca', query: 'unknown free-text domain' }),
        signal({ domain: 'prix-toiture.ca', query: 'legacy but absent from registry' }),
        signal({ domain: 'prix-deneigement.ca', query: 'snow removal' }),
        signal({ domain: 'comparateur-demenageurs.ca', query: 'moving' }),
      ],
      rankingRegistry,
      rankingAges,
    );

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.domain).toBe('prix-couvreur.ca');
  });

  it('maps every verified in-scope site-age domain through the canonical registry and keeps only explicit exclusions', () => {
    const expectedMappings = {
      'prix-fissure.ca': 'fondations',
      'prixpavage.ca': 'pavage',
      'prix-paysagement.ca': 'paysagement',
      'prix-thermopompe.ca': 'thermopompe',
      'prix-toiture.ca': 'toiture',
      'soumission-fenetres.ca': 'portes-fenetres',
    };
    const domains = [
      ...Object.keys(expectedMappings),
      'prix-deneigement.ca',
      'comparateur-demenageurs.ca',
    ];
    const candidates = rankLocalCandidates(
      domains.map((domain) => signal({ domain, query: `signal ${domain}`, page: `/montreal/${domain}` })),
      serviceRegistry,
      siteAgesData as SiteAgesArtifact,
    );

    expect(Object.fromEntries(candidates.map(({ domain, serviceSlug }) => [domain, serviceSlug]))).toEqual(
      expectedMappings,
    );
    expect(candidates.map(({ domain }) => domain)).not.toContain('prix-deneigement.ca');
    expect(candidates.map(({ domain }) => domain)).not.toContain('comparateur-demenageurs.ca');
  });

  it('uses monthly score only after equal base scores and sorts deterministically', () => {
    const rows = [
      signal({ domain: 'soumission-toiture.ca', citySlug: 'quebec', query: 'older', page: '/quebec' }),
      signal({ domain: 'prix-couvreur.ca', citySlug: 'montreal', query: 'younger', page: '/montreal' }),
      signal({
        domain: 'soumission-plombier.ca',
        citySlug: 'laval',
        query: 'higher base',
        page: '/laval',
        clicks: 2,
      }),
    ];

    const forward = rankLocalCandidates(rows, rankingRegistry, rankingAges);
    const reverse = rankLocalCandidates([...rows].reverse(), rankingRegistry, rankingAges);

    expect(forward.map(({ query }) => query)).toEqual(['higher base', 'younger', 'older']);
    expect(reverse.map(({ id }) => id)).toEqual(forward.map(({ id }) => id));
    expect(reverse.map(({ globalRank }) => globalRank)).toEqual([1, 2, 3]);
    expect(forward.filter(({ serviceSlug }) => serviceSlug === 'toiture').map(({ serviceRank }) => serviceRank)).toEqual([
      1, 2,
    ]);
  });

  it('refuses to invent an age for an otherwise eligible registered domain', () => {
    expect(() => rankLocalCandidates([signal()], rankingRegistry, [])).toThrow(/age.*prix-couvreur\.ca/i);
  });
});

describe('offline GSC artifact scripts', () => {
  it('imports the local fixture and writes only the normalized documented schema', async () => {
    const outputPath = join(await temporaryDirectory(), 'normalized.json');
    const normalized = await importGscSignals(fixturePath, outputPath);
    const persisted = JSON.parse(await readFile(outputPath, 'utf8')) as Record<string, unknown>;

    expect(persisted).toEqual(normalized);
    expect(Object.keys(persisted).sort()).toEqual([
      'endDate',
      'generatedAt',
      'partialDataWarning',
      'requestedDays',
      'sites',
      'startDate',
    ]);
    expect(Object.keys((persisted.sites as Array<Record<string, unknown>>)[0]!).sort()).toEqual([
      'domain',
      'group',
      'propertyUrl',
      'rows',
    ]);
    expect(Object.keys(((persisted.sites as Array<{ rows: Array<Record<string, unknown>> }>)[0]!.rows)[0]!).sort()).toEqual([
      'clicks',
      'ctr',
      'impressions',
      'page',
      'position',
      'query',
    ]);
  });

  it('writes a deterministic review-only artifact without touching approved local pages', async () => {
    const directory = await temporaryDirectory();
    const firstOutput = join(directory, 'pipeline', 'data', 'first.json');
    const secondOutput = join(directory, 'pipeline', 'data', 'second.json');
    const localPagesBefore = createHash('sha256').update(await readFile(localPagesPath)).digest('hex');

    const artifact = await buildLocalCandidates(fixturePath, firstOutput, { projectRoot: directory });
    await buildLocalCandidates(fixturePath, secondOutput, { projectRoot: directory });

    expect(artifact).toMatchObject({
      generatedAt: '2026-08-10T14:30:00.000Z',
      exportEndDate: '2026-08-10',
      status: 'review-only',
      reviewOnly: true,
      approvalRequired: true,
      localPagesCreated: false,
      eligibility: { minimumClicks: 1, minimumImpressions: 25, operator: 'OR' },
      candidateCount: 3,
      recommendedCount: 3,
      unmappedEligibleDomains: [
        { domain: 'comparateur-demenageurs.ca', rowCount: 1 },
        { domain: 'prix-deneigement.ca', rowCount: 1 },
        { domain: 'super-toiture.ca', rowCount: 1 },
      ],
    });
    expect(artifact.candidates.map(({ globalRank }) => globalRank)).toEqual([1, 2, 3]);
    expect(artifact.candidates.map(({ serviceSlug, citySlug }) => `${serviceSlug}:${citySlug}`)).toEqual([
      'toiture:montreal',
      'plomberie:laval',
      'toiture:quebec',
    ]);
    expect(artifact.byService.map(({ serviceSlug, candidateIds }) => [serviceSlug, candidateIds.length])).toEqual([
      ['plomberie', 1],
      ['toiture', 2],
    ]);
    expect(await readFile(secondOutput)).toEqual(await readFile(firstOutput));
    expect(createHash('sha256').update(await readFile(localPagesPath)).digest('hex')).toBe(localPagesBefore);
  });

  it('rejects the approved local-pages path before any review artifact can overwrite it', async () => {
    const directory = await temporaryDirectory();
    const temporaryLocalPagesPath = join(directory, 'src', 'content', 'local-pages.json');
    const localPages = await readFile(localPagesPath);
    await mkdir(join(directory, 'src', 'content'), { recursive: true });
    await writeFile(temporaryLocalPagesPath, localPages);
    const localPagesBefore = createHash('sha256').update(localPages).digest('hex');

    await expect(buildLocalCandidates(fixturePath, temporaryLocalPagesPath, { projectRoot: directory })).rejects.toThrow(
      /output.*pipeline.data/i,
    );
    expect(createHash('sha256').update(await readFile(temporaryLocalPagesPath)).digest('hex')).toBe(localPagesBefore);
  });
});
