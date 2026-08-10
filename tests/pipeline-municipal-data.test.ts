import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildPilotMunicipalProfiles,
  buildRegionalMunicipalProfile,
  getMunicipalProfile,
  loadCanonicalMunicipalCsv,
  type MunicipalityRow,
} from '../pipeline/domain/municipal-data';
import { buildResearchPrompt } from '../pipeline/prompts/research';
import { buildWritingPrompt } from '../pipeline/prompts/writing';
import { municipalProfileForWritingJob } from '../pipeline/scripts/write-content';
import { runMunicipalDataCli, runMunicipalDataImport } from '../pipeline/scripts/import-municipal-data';
import type { ResearchJob, WritingJob } from '../pipeline/domain/schema';

const temporaryDirectories: string[] = [];
const canonicalEmpireRoot = 'C:\\Users\\bellj\\OneDrive\\Desktop\\Programmatic seo\\Empire-PSEO';
const canonicalMunicipalCsv = join(canonicalEmpireRoot, 'MUN_2021_enrichi.csv');

const canonicalPilotCsv = `\uFEFFmunnom,regadm,mrc,slug,pop2021,densite_pop,superficie_km2,nb_proprietaires,pct_proprietaires,pct_maisons_unifam,pct_logements_vieux,revenu_median,valeur_mediane_logement,pct_navette_externe
Montréal,Montréal (06),,montreal,1762949,4833.5,364.7,297340,36.4,7.1,66.4,36800.0,500000.0,19.5
Québec,Capitale-Nationale (03),,quebec,549459,1214.8,452.3,136145,51.2,30.4,51.0,44400.0,300000.0,12.3
Laval,Laval (13),,laval,438366,1781.0,246.1,113005,66.6,44.8,46.9,40400.0,400000.0,54.0
Gatineau,Outaouais (07),,gatineau,291041,851.4,341.8,76090,60.2,36.5,39.8,47200.0,332000.0,4.1
Longueuil,Montérégie (16),,longueuil,254483,2198.2,115.8,59155,52.3,31.9,55.3,41200.0,376000.0,58.3
Saint-Jérôme,Laurentides (15),MRC La Rivière-du-Nord (750),saint-jerome,80213,889.5,90.2,19060,51.0,37.2,37.3,38000.0,300000.0,47.9
`;

async function createTemporaryDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  temporaryDirectories.push(directory);
  return directory;
}

async function writePilotCsv(directory: string): Promise<string> {
  const csvPath = join(directory, 'MUN_2021_enrichi.csv');
  await writeFile(csvPath, canonicalPilotCsv, 'utf8');
  return csvPath;
}

function regionalRow(overrides: Partial<MunicipalityRow>): MunicipalityRow {
  return {
    name: 'Municipalité fixture',
    regionKey: 'Montréal (06)',
    mrc: null,
    slug: 'fixture',
    population: null,
    densityPerKm2: null,
    areaKm2: null,
    ownerHouseholds: null,
    ownerHouseholdPercent: null,
    singleDetachedPercent: null,
    pre1981HousingPercent: null,
    medianHouseholdIncome: null,
    medianDwellingValue: null,
    externalCommutePercent: null,
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('canonical municipal CSV', () => {
  it('loads a UTF-8-SIG fixture and preserves the six canonical city slugs', async () => {
    const directory = await createTemporaryDirectory('maiselio-municipal-csv-');
    const rows = await loadCanonicalMunicipalCsv(await writePilotCsv(directory));

    expect(rows.map(({ slug }) => slug)).toEqual([
      'montreal',
      'quebec',
      'laval',
      'gatineau',
      'longueuil',
      'saint-jerome',
    ]);
  });

  it('keeps exact Montréal 2021 values and converts missing numeric cells to null', async () => {
    const directory = await createTemporaryDirectory('maiselio-municipal-values-');
    const csvPath = await writePilotCsv(directory);
    await writeFile(csvPath, canonicalPilotCsv.replace('54.0', ''), 'utf8');

    const rows = await loadCanonicalMunicipalCsv(csvPath);
    const montreal = rows.find(({ slug }) => slug === 'montreal');

    expect(montreal).toMatchObject({
      population: 1_762_949,
      densityPerKm2: 4_833.5,
      ownerHouseholds: 297_340,
      ownerHouseholdPercent: 36.4,
    });
    expect(rows.find(({ slug }) => slug === 'laval')?.externalCommutePercent).toBeNull();
  });

  it('rejects a missing required header and malformed numeric values', async () => {
    const directory = await createTemporaryDirectory('maiselio-municipal-validation-');
    const csvPath = await writePilotCsv(directory);
    await writeFile(csvPath, canonicalPilotCsv.replace('pop2021,', '').replace('1762949', 'not-a-number'), 'utf8');
    await expect(loadCanonicalMunicipalCsv(csvPath)).rejects.toThrow(/required header.*pop2021/i);

    await writeFile(csvPath, canonicalPilotCsv.replace('1762949', 'not-a-number'), 'utf8');
    await expect(loadCanonicalMunicipalCsv(csvPath)).rejects.toThrow(/pop2021.*number/i);
  });
});

describe('municipal profile normalization', () => {
  it('preserves distinct Hemmingford fragments but removes a value-identical duplicate row', () => {
    const township = regionalRow({
      name: 'Hemmingford',
      regionKey: 'Montérégie (16)',
      mrc: 'MRC Les Jardins-de-Napierville (680)',
      slug: 'hemmingford',
      population: 1_995,
      densityPerKm2: 12.7,
      areaKm2: 157.2,
      ownerHouseholds: 720,
      ownerHouseholdPercent: 87.7,
      singleDetachedPercent: 90.7,
      pre1981HousingPercent: 66.1,
      medianHouseholdIncome: 37_200,
      medianDwellingValue: 300_000,
      externalCommutePercent: 76.4,
    });
    const village = regionalRow({
      name: 'Hemmingford',
      regionKey: 'Montérégie (16)',
      mrc: 'MRC Les Jardins-de-Napierville (680)',
      slug: 'hemmingford',
      population: 829,
      densityPerKm2: 775.6,
      areaKm2: 1.1,
      ownerHouseholds: 230,
      ownerHouseholdPercent: 60.7,
      singleDetachedPercent: 63.3,
      pre1981HousingPercent: 57.9,
      medianHouseholdIncome: 35_200,
      medianDwellingValue: 280_000,
      externalCommutePercent: 75,
    });

    expect(
      buildRegionalMunicipalProfile(
        [township, village, { ...village }],
        { slug: 'monteregie', name: 'Montérégie', regionKey: 'Montérégie (16)' },
      ),
    ).toEqual({
      slug: 'monteregie',
      name: 'Montérégie',
      kind: 'region',
      censusYear: 2021,
      population: 2_824,
      densityPerKm2: 17.8,
      areaKm2: 158.3,
      ownerHouseholds: 950,
      ownerHouseholdPercent: 79.2,
      singleDetachedPercent: 82,
      pre1981HousingPercent: 63.5,
      medianHouseholdIncome: 36_613,
      medianDwellingValue: 293_684,
      externalCommutePercent: 76,
      provenanceLabel: 'Statistics Canada Census 2021',
    });
  });

  it('applies every regional formula, ignores null indicators and deduplicates region-key plus slug', () => {
    const first = regionalRow({
      name: 'Première',
      slug: 'premiere',
      population: 100,
      areaKm2: 2.25,
      ownerHouseholds: 40,
      ownerHouseholdPercent: 50,
      singleDetachedPercent: 20,
      pre1981HousingPercent: 30,
      medianHouseholdIncome: 50_000,
      medianDwellingValue: 200_000,
      externalCommutePercent: 10,
    });
    const second = regionalRow({
      name: 'Deuxième',
      slug: 'deuxieme',
      population: 300,
      areaKm2: 3.5,
      ownerHouseholds: 60,
      ownerHouseholdPercent: 25,
      singleDetachedPercent: 80,
      pre1981HousingPercent: 50,
      medianHouseholdIncome: 70_000,
      medianDwellingValue: 400_000,
      externalCommutePercent: 30,
    });
    const nullIndicators = regionalRow({
      name: 'Troisième',
      slug: 'deuxieme',
      population: 200,
      areaKm2: 4,
    });
    const secondFragment = regionalRow({
      name: 'Deuxième',
      slug: 'deuxieme',
      population: 100,
      areaKm2: 0.25,
      ownerHouseholds: 20,
      ownerHouseholdPercent: 50,
      singleDetachedPercent: 50,
      pre1981HousingPercent: 40,
      medianHouseholdIncome: 60_000,
      medianDwellingValue: 300_000,
      externalCommutePercent: 20,
    });

    const profile = buildRegionalMunicipalProfile(
      [first, second, secondFragment, { ...secondFragment }, nullIndicators],
      { slug: 'montreal-region', name: 'Région de Montréal', regionKey: 'Montréal (06)' },
    );

    expect(profile).toEqual({
      slug: 'montreal-region',
      name: 'Région de Montréal',
      kind: 'region',
      censusYear: 2021,
      population: 700,
      densityPerKm2: 70,
      areaKm2: 10,
      ownerHouseholds: 120,
      ownerHouseholdPercent: 33.3,
      singleDetachedPercent: 63.3,
      pre1981HousingPercent: 44.4,
      medianHouseholdIncome: 64_000,
      medianDwellingValue: 344_444,
      externalCommutePercent: 24,
      provenanceLabel: 'Statistics Canada Census 2021',
    });
  });

  it('returns exactly 11 profiles in stable slug order and separates Montréal city from region', async () => {
    const directory = await createTemporaryDirectory('maiselio-municipal-pilot-');
    const profiles = buildPilotMunicipalProfiles(await loadCanonicalMunicipalCsv(await writePilotCsv(directory)));

    expect(profiles.map(({ slug }) => slug)).toEqual([
      'capitale-nationale',
      'gatineau',
      'laurentides',
      'laval',
      'longueuil',
      'monteregie',
      'montreal',
      'montreal-region',
      'outaouais',
      'quebec',
      'saint-jerome',
    ]);
    expect(profiles.find(({ slug }) => slug === 'montreal')).toMatchObject({ kind: 'city', name: 'Montréal' });
    expect(profiles.find(({ slug }) => slug === 'montreal-region')).toMatchObject({
      kind: 'region',
      name: 'Région de Montréal',
    });
  });
});

describe('municipal profiles in paid prompts', () => {
  const jobs: WritingJob[] = [
    { id: 'city:montreal', kind: 'city', service: null, territory: 'montreal', wordRange: { min: 40, max: 500 } },
    { id: 'region:montreal-region', kind: 'region', service: null, territory: 'montreal-region', wordRange: { min: 40, max: 500 } },
    { id: 'local:toiture:montreal', kind: 'local', service: 'toiture', territory: 'montreal', wordRange: { min: 40, max: 500 } },
  ];

  it.each(jobs)('passes the matching 2021 profile object to $kind writing prompts', (job) => {
    const profile = municipalProfileForWritingJob(job);
    const prompt = buildWritingPrompt(job, [], profile);

    expect(profile?.slug).toBe(job.territory);
    expect(profile?.censusYear).toBe(2021);
    expect(prompt).toContain('"municipalProfile"');
    expect(prompt).toContain('"censusYear": 2021');
    expect(prompt).toContain('Statistics Canada Census 2021');
    expect(prompt).not.toMatch(/https?:\/\/.*Statistics Canada Census 2021/i);
  });

  it('gives service-only writing no municipal profile', () => {
    const job: WritingJob = {
      id: 'service:toiture',
      kind: 'service',
      service: 'toiture',
      territory: null,
      wordRange: { min: 40, max: 500 },
    };
    const profile = municipalProfileForWritingJob(job);
    const prompt = buildWritingPrompt(job, [], profile);

    expect(profile).toBeUndefined();
    expect(prompt).not.toContain('municipalProfile');
    expect(prompt).not.toContain('Statistics Canada Census 2021');
  });

  it.each([
    { id: 'region:montreal-region', kind: 'region', slug: 'montreal-region' },
    { id: 'city:montreal', kind: 'city', slug: 'montreal' },
  ] satisfies ResearchJob[])('excludes CSV-supplied fields from $kind Perplexity research', (job) => {
    const prompt = buildResearchPrompt(job);

    expect(prompt).toMatch(/CSV.*2021/is);
    expect(prompt).toMatch(/exclu.*population/is);
    expect(prompt).toMatch(/exclu.*revenu/is);
    expect(prompt).toMatch(/exclu.*propri[ée]t[ée]/is);
    expect(prompt).toMatch(/exclu.*valeur.*logement/is);
    expect(prompt).toMatch(/exclu.*âge.*type.*logement/is);
  });
});

describe('municipal importer', () => {
  it('reads all 1,259 real canonical rows and runs the CLI path without changing the source SHA-256', async () => {
    const projectRoot = await createTemporaryDirectory('maiselio-real-municipal-cli-');
    const outputPath = join(projectRoot, 'pipeline', 'data', 'real-canonical-profiles.json');
    const sourceBefore = await readFile(canonicalMunicipalCsv);
    const sha256Before = createHash('sha256').update(sourceBefore).digest('hex');
    const rows = await loadCanonicalMunicipalCsv(canonicalMunicipalCsv);

    expect(rows).toHaveLength(1_259);
    expect(rows.find(({ slug }) => slug === 'montreal')).toMatchObject({
      population: 1_762_949,
      densityPerKm2: 4_833.5,
      ownerHouseholds: 297_340,
      ownerHouseholdPercent: 36.4,
    });

    const exitCode = await runMunicipalDataCli({
      importOptions: {
        roots: { empireRoot: canonicalEmpireRoot, projectRoot },
        sourcePath: canonicalMunicipalCsv,
        outputPath,
      },
      logger: { info() {}, error() {} },
    });

    expect(exitCode).toBe(0);
    expect(JSON.parse(await readFile(outputPath, 'utf8'))).toHaveLength(11);
    const sha256After = createHash('sha256').update(await readFile(canonicalMunicipalCsv)).digest('hex');
    expect(sha256After).toBe(sha256Before);
    expect(sha256After).toBe('6cd6762e71ec359cf7835c720a50d9858852979d64e59daa69665c741d8d8b50');
  });

  it('writes the 11-profile JSON atomically without modifying its canonical CSV source', async () => {
    const empireRoot = await createTemporaryDirectory('maiselio-empire-root-');
    const projectRoot = await createTemporaryDirectory('maiselio-project-root-');
    const sourcePath = await writePilotCsv(empireRoot);
    const sourceBefore = await readFile(sourcePath);
    const sourceStatBefore = await stat(sourcePath);

    const outputPath = await runMunicipalDataImport({ roots: { empireRoot, projectRoot } });

    expect(JSON.parse(await readFile(outputPath, 'utf8'))).toHaveLength(11);
    expect(await readFile(sourcePath)).toEqual(sourceBefore);
    expect((await stat(sourcePath)).mtimeMs).toBe(sourceStatBefore.mtimeMs);
    expect((await readdir(join(projectRoot, 'pipeline', 'data'))).some((name) => name.endsWith('.tmp'))).toBe(false);
  });

  it('refuses a municipal CSV source outside the Empire-PSEO root', async () => {
    const empireRoot = await createTemporaryDirectory('maiselio-empire-safe-root-');
    const projectRoot = await createTemporaryDirectory('maiselio-project-safe-root-');
    const outsideRoot = await createTemporaryDirectory('maiselio-outside-root-');
    const sourcePath = await writePilotCsv(outsideRoot);

    await expect(runMunicipalDataImport({ roots: { empireRoot, projectRoot }, sourcePath })).rejects.toThrow(
      /outside.*Empire-PSEO/i,
    );
  });
});
