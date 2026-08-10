import territories from '../config/territories.json';
import { z } from 'zod';
import type { Dossier, ResearchJob } from './schema';

const territoryDefinitionSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().min(1),
    acceptedGeographies: z.array(z.string().min(1)).min(1),
    excludedGeographies: z.array(z.string().min(1)).default([]),
    researchGuidance: z.string().min(1).optional(),
    requireAllFactsAccepted: z.boolean().default(false),
  })
  .strict();

export const territoriesConfigSchema = z
  .object({
    regions: z.array(territoryDefinitionSchema),
    cities: z.array(territoryDefinitionSchema),
  })
  .strict();

export type TerritoryDefinition = z.infer<typeof territoryDefinitionSchema>;

const parsedTerritories = territoriesConfigSchema.parse(territories);
const regionDefinitionsBySlug = new Map(parsedTerritories.regions.map((definition) => [definition.slug, definition]));
const cityDefinitionsBySlug = new Map(parsedTerritories.cities.map((definition) => [definition.slug, definition]));

export function getResearchTerritory(job: ResearchJob): TerritoryDefinition | undefined {
  if (job.kind === 'service') return undefined;
  const territory = (job.kind === 'region' ? regionDefinitionsBySlug : cityDefinitionsBySlug).get(job.slug);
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
  const requiredCount = territory.requireAllFactsAccepted ? dossier.facts.length : Math.ceil(dossier.facts.length / 2);
  return acceptedCount >= requiredCount
    ? undefined
    : `territorial_scope:insufficient_accepted_geography:${acceptedCount}/${requiredCount}`;
}
