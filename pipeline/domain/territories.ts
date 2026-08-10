import territories from '../config/territories.json';
import type { Dossier, ResearchJob } from './schema';

export type TerritoryDefinition = {
  slug: string;
  name: string;
  acceptedGeographies: readonly string[];
  excludedGeographies: readonly string[];
};

const definitions: TerritoryDefinition[] = [...territories.regions, ...territories.cities].map((territory) => ({
  slug: territory.slug,
  name: territory.name,
  acceptedGeographies: territory.acceptedGeographies,
  excludedGeographies: territory.excludedGeographies ?? [],
}));

const definitionsBySlug = new Map(definitions.map((definition) => [definition.slug, definition]));

export function getResearchTerritory(job: ResearchJob): TerritoryDefinition | undefined {
  if (job.kind === 'service') return undefined;
  const territory = definitionsBySlug.get(job.slug);
  if (!territory) throw new Error(`Unknown research territory "${job.slug}".`);
  return territory;
}

function normalizeGeography(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('fr-CA')
    .replace(/[^a-z0-9]+/gu, ' ')
    .trim()
    .replace(/\s+/gu, ' ');
}

function scopeContains(scope: string, geography: string): boolean {
  return normalizeGeography(scope).includes(normalizeGeography(geography));
}

export type TerritorialScopeReason =
  | 'territorial_scope:excluded_geography'
  | `territorial_scope:insufficient_accepted_geography:${number}/${number}`;

export function territorialScopeReason(dossier: Dossier, job: ResearchJob): TerritorialScopeReason | undefined {
  const territory = getResearchTerritory(job);
  if (!territory) return undefined;

  if (
    dossier.facts.some((fact) =>
      territory.excludedGeographies.some((geography) => scopeContains(fact.scope, geography)),
    )
  ) {
    return 'territorial_scope:excluded_geography';
  }

  const acceptedCount = dossier.facts.filter((fact) =>
    territory.acceptedGeographies.some((geography) => scopeContains(fact.scope, geography)),
  ).length;
  const requiredCount = Math.ceil(dossier.facts.length / 2);
  return acceptedCount >= requiredCount
    ? undefined
    : `territorial_scope:insufficient_accepted_geography:${acceptedCount}/${requiredCount}`;
}
