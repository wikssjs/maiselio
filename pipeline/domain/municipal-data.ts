import { readFile } from 'node:fs/promises';
import municipalProfilesJson from '../data/municipal-profiles.json';
import { parseCsv } from '../../scripts/import-empire-content';
import { municipalProfileSchema, type MunicipalProfile } from './schema';

const PROVENANCE_LABEL = 'Statistics Canada Census 2021';

const REQUIRED_HEADERS = [
  'munnom',
  'regadm',
  'mrc',
  'slug',
  'pop2021',
  'densite_pop',
  'superficie_km2',
  'nb_proprietaires',
  'pct_proprietaires',
  'pct_maisons_unifam',
  'pct_logements_vieux',
  'revenu_median',
  'valeur_mediane_logement',
  'pct_navette_externe',
] as const;

const PILOT_CITY_SLUGS = [
  'montreal',
  'quebec',
  'laval',
  'gatineau',
  'longueuil',
  'saint-jerome',
] as const;
const EXPANDED_CITY_SLUGS = ['saint-lin-laurentides'] as const;

export type MunicipalityRow = {
  name: string;
  regionKey: string;
  mrc: string | null;
  slug: string;
  population: number | null;
  densityPerKm2: number | null;
  areaKm2: number | null;
  ownerHouseholds: number | null;
  ownerHouseholdPercent: number | null;
  singleDetachedPercent: number | null;
  pre1981HousingPercent: number | null;
  medianHouseholdIncome: number | null;
  medianDwellingValue: number | null;
  externalCommutePercent: number | null;
};

export type RegionProfileSpec = {
  slug: string;
  name: string;
  regionKey: string;
};

const REGION_PROFILE_SPECS: readonly RegionProfileSpec[] = [
  { regionKey: 'Montréal (06)', slug: 'montreal-region', name: 'Région de Montréal' },
  { regionKey: 'Montérégie (16)', slug: 'monteregie', name: 'Montérégie' },
  { regionKey: 'Capitale-Nationale (03)', slug: 'capitale-nationale', name: 'Capitale-Nationale' },
  { regionKey: 'Laurentides (15)', slug: 'laurentides', name: 'Laurentides' },
  { regionKey: 'Outaouais (07)', slug: 'outaouais', name: 'Outaouais' },
];

const committedProfiles = municipalProfileSchema.array().parse(municipalProfilesJson);
const committedProfilesBySlug = new Map(committedProfiles.map((profile) => [profile.slug, profile]));

function requiredText(record: Record<string, string>, header: string, rowNumber: number): string {
  const value = record[header]?.trim();
  if (!value) throw new Error(`CSV row ${rowNumber} requires a non-empty ${header} value.`);
  return value;
}

function nullableNumber(record: Record<string, string>, header: string, rowNumber: number): number | null {
  const raw = record[header]?.trim() ?? '';
  if (raw === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`CSV ${header} value on row ${rowNumber} must be a non-negative number.`);
  }
  return value;
}

export async function loadCanonicalMunicipalCsv(path: string): Promise<MunicipalityRow[]> {
  const records = parseCsv(await readFile(path));
  if (records.length === 0) throw new Error('Canonical municipal CSV must contain at least one data row.');

  const headers = new Set(Object.keys(records[0]!));
  for (const header of REQUIRED_HEADERS) {
    if (!headers.has(header)) throw new Error(`CSV is missing required header ${header}.`);
  }

  return records.map((record, index) => {
    const rowNumber = index + 2;
    return {
      name: requiredText(record, 'munnom', rowNumber),
      regionKey: requiredText(record, 'regadm', rowNumber),
      mrc: record.mrc?.trim() || null,
      slug: requiredText(record, 'slug', rowNumber),
      population: nullableNumber(record, 'pop2021', rowNumber),
      densityPerKm2: nullableNumber(record, 'densite_pop', rowNumber),
      areaKm2: nullableNumber(record, 'superficie_km2', rowNumber),
      ownerHouseholds: nullableNumber(record, 'nb_proprietaires', rowNumber),
      ownerHouseholdPercent: nullableNumber(record, 'pct_proprietaires', rowNumber),
      singleDetachedPercent: nullableNumber(record, 'pct_maisons_unifam', rowNumber),
      pre1981HousingPercent: nullableNumber(record, 'pct_logements_vieux', rowNumber),
      medianHouseholdIncome: nullableNumber(record, 'revenu_median', rowNumber),
      medianDwellingValue: nullableNumber(record, 'valeur_mediane_logement', rowNumber),
      externalCommutePercent: nullableNumber(record, 'pct_navette_externe', rowNumber),
    };
  });
}

function sumKnown(values: readonly (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length === 0 ? null : known.reduce((total, value) => total + value, 0);
}

function roundOneDecimal(value: number | null): number | null {
  return value === null ? null : Math.round(value * 10) / 10;
}

function roundInteger(value: number | null): number | null {
  return value === null ? null : Math.round(value);
}

function preserveDecimal(value: number | null): number | null {
  return value === null ? null : Number(value.toFixed(10));
}

function weightedMean(
  rows: readonly MunicipalityRow[],
  valueFor: (row: MunicipalityRow) => number | null,
  weightFor: (row: MunicipalityRow) => number | null,
): number | null {
  let weightedTotal = 0;
  let totalWeight = 0;
  for (const row of rows) {
    const value = valueFor(row);
    const weight = weightFor(row);
    if (value === null || weight === null || weight <= 0) continue;
    weightedTotal += value * weight;
    totalWeight += weight;
  }
  return totalWeight === 0 ? null : weightedTotal / totalWeight;
}

function inferredHouseholds(row: MunicipalityRow): number | null {
  if (
    row.ownerHouseholds === null ||
    row.ownerHouseholds <= 0 ||
    row.ownerHouseholdPercent === null ||
    row.ownerHouseholdPercent <= 0
  ) {
    return null;
  }
  return row.ownerHouseholds / (row.ownerHouseholdPercent / 100);
}

function deduplicatedRegionRows(rows: readonly MunicipalityRow[], regionKey: string): MunicipalityRow[] {
  const fingerprintsByKey = new Map<string, Set<string>>();
  const uniqueRows: MunicipalityRow[] = [];
  for (const row of rows) {
    const key = `${row.regionKey}|${row.slug}`;
    if (row.regionKey !== regionKey) continue;
    const fingerprint = JSON.stringify([
      row.name,
      row.mrc,
      row.population,
      row.densityPerKm2,
      row.areaKm2,
      row.ownerHouseholds,
      row.ownerHouseholdPercent,
      row.singleDetachedPercent,
      row.pre1981HousingPercent,
      row.medianHouseholdIncome,
      row.medianDwellingValue,
      row.externalCommutePercent,
    ]);
    const fingerprints = fingerprintsByKey.get(key) ?? new Set<string>();
    if (fingerprints.has(fingerprint)) continue;
    fingerprints.add(fingerprint);
    fingerprintsByKey.set(key, fingerprints);
    uniqueRows.push(row);
  }
  return uniqueRows;
}

export function buildRegionalMunicipalProfile(
  rows: readonly MunicipalityRow[],
  spec: RegionProfileSpec,
): MunicipalProfile {
  const regionRows = deduplicatedRegionRows(rows, spec.regionKey);
  if (regionRows.length === 0) throw new Error(`No municipal rows found for region ${spec.regionKey}.`);

  const population = sumKnown(regionRows.map((row) => row.population));
  const areaKm2 = sumKnown(regionRows.map((row) => row.areaKm2));
  const ownerHouseholds = sumKnown(regionRows.map((row) => row.ownerHouseholds));
  const inferredHouseholdTotal = sumKnown(regionRows.map(inferredHouseholds));
  const densityPerKm2 = population !== null && areaKm2 !== null && areaKm2 > 0 ? population / areaKm2 : null;
  const ownerHouseholdPercent =
    ownerHouseholds !== null && inferredHouseholdTotal !== null && inferredHouseholdTotal > 0
      ? (ownerHouseholds / inferredHouseholdTotal) * 100
      : null;

  return municipalProfileSchema.parse({
    slug: spec.slug,
    name: spec.name,
    kind: 'region',
    censusYear: 2021,
    population: roundInteger(population),
    densityPerKm2: roundOneDecimal(densityPerKm2),
    areaKm2: preserveDecimal(areaKm2),
    ownerHouseholds: roundInteger(ownerHouseholds),
    ownerHouseholdPercent: roundOneDecimal(ownerHouseholdPercent),
    singleDetachedPercent: roundOneDecimal(
      weightedMean(regionRows, (row) => row.singleDetachedPercent, inferredHouseholds),
    ),
    pre1981HousingPercent: roundOneDecimal(
      weightedMean(regionRows, (row) => row.pre1981HousingPercent, inferredHouseholds),
    ),
    medianHouseholdIncome: roundInteger(
      weightedMean(regionRows, (row) => row.medianHouseholdIncome, (row) => row.population),
    ),
    medianDwellingValue: roundInteger(
      weightedMean(regionRows, (row) => row.medianDwellingValue, inferredHouseholds),
    ),
    externalCommutePercent: roundOneDecimal(
      weightedMean(regionRows, (row) => row.externalCommutePercent, (row) => row.population),
    ),
    provenanceLabel: PROVENANCE_LABEL,
  });
}

function cityProfile(row: MunicipalityRow): MunicipalProfile {
  return municipalProfileSchema.parse({
    slug: row.slug,
    name: row.name,
    kind: 'city',
    censusYear: 2021,
    population: roundInteger(row.population),
    densityPerKm2: roundOneDecimal(row.densityPerKm2),
    areaKm2: preserveDecimal(row.areaKm2),
    ownerHouseholds: roundInteger(row.ownerHouseholds),
    ownerHouseholdPercent: roundOneDecimal(row.ownerHouseholdPercent),
    singleDetachedPercent: roundOneDecimal(row.singleDetachedPercent),
    pre1981HousingPercent: roundOneDecimal(row.pre1981HousingPercent),
    medianHouseholdIncome: roundInteger(row.medianHouseholdIncome),
    medianDwellingValue: roundInteger(row.medianDwellingValue),
    externalCommutePercent: roundOneDecimal(row.externalCommutePercent),
    provenanceLabel: PROVENANCE_LABEL,
  });
}

export function buildPilotMunicipalProfiles(rows: readonly MunicipalityRow[]): MunicipalProfile[] {
  const cities = PILOT_CITY_SLUGS.map((slug) => {
    const row = rows.find((candidate) => candidate.slug === slug);
    if (!row) throw new Error(`Missing pilot municipality ${slug}.`);
    return cityProfile(row);
  });
  const expandedCities = EXPANDED_CITY_SLUGS.flatMap((slug) => {
    const row = rows.find((candidate) => candidate.slug === slug);
    return row ? [cityProfile(row)] : [];
  });
  const regions = REGION_PROFILE_SPECS.map((spec) => buildRegionalMunicipalProfile(rows, spec));
  return [...cities, ...expandedCities, ...regions].sort(({ slug: left }, { slug: right }) => (left < right ? -1 : left > right ? 1 : 0));
}

export function getMunicipalProfile(slug: string): MunicipalProfile | undefined {
  return committedProfilesBySlug.get(slug);
}
