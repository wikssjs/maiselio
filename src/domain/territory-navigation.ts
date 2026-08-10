import type { Territory } from './schema';

const citySlugsByRegion: Readonly<Record<string, readonly string[]>> = {
  'montreal-region': ['montreal'],
  monteregie: ['longueuil'],
  'capitale-nationale': ['quebec'],
  laurentides: ['saint-jerome'],
  outaouais: ['gatineau'],
};

export function getCitiesForRegion(
  regionSlug: string,
  territories: readonly Territory[],
): Territory[] {
  const citySlugs = new Set(citySlugsByRegion[regionSlug] ?? []);

  return territories.filter(
    (territory) => territory.kind === 'city' && citySlugs.has(territory.slug),
  );
}
