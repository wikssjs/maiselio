import localPagesData from '../content/local-pages.json';
import territoriesData from '../content/territories.json';
import { serviceRegistry } from '../../pipeline/domain/service-registry';
import { getGeneratedLocalPages } from './generated-content';
import {
  type LocalPage,
  type Service,
  type Territory,
  localPageSchema,
  territorySchema,
} from './schema';

export {
  getGeneratedCity,
  getGeneratedLocalPage,
  getGeneratedLocalPages,
  getGeneratedRegion,
  getGeneratedService,
} from './generated-content';

export function validateLocalPageReferences(
  pages: readonly LocalPage[],
  services: readonly Service[],
  territories: readonly Territory[],
): void {
  const serviceSlugs = new Set(services.map((service) => service.slug));
  const territorySlugs = new Set(territories.map((territory) => territory.slug));

  for (const page of pages) {
    if (!serviceSlugs.has(page.service)) {
      throw new Error(`Unknown service "${page.service}" referenced by local page "${page.title}".`);
    }

    if (!territorySlugs.has(page.territory)) {
      throw new Error(`Unknown territory "${page.territory}" referenced by local page "${page.title}".`);
    }
  }
}

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }

    Object.freeze(value);
  }

  return value;
}

function normalizeSynonym(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function validateServiceRegistry(entries: readonly Service[]): void {
  const synonyms = new Set<string>();

  for (const service of entries) {
    for (const synonym of service.synonyms) {
      const normalized = normalizeSynonym(synonym);
      if (synonyms.has(normalized)) {
        throw new Error(`Duplicate normalized service synonym "${synonym}".`);
      }
      synonyms.add(normalized);
    }
  }
}

const parsedTerritories = territorySchema.array().parse(territoriesData);
const parsedLocalPages = localPageSchema.array().parse(localPagesData);

validateServiceRegistry(serviceRegistry);
validateLocalPageReferences(parsedLocalPages, serviceRegistry, parsedTerritories);

const services = serviceRegistry;
const territories = deepFreeze(parsedTerritories);
const generatedLocalPages = getGeneratedLocalPages().map((page) => ({
  service: page.service,
  territory: page.territory,
  title: page.title,
  intro: page.intro,
  sections: page.sections,
  sourceUrls: page.sources,
}));
const localPages = deepFreeze(
  localPageSchema.array().parse([
    ...parsedLocalPages,
    ...generatedLocalPages.filter(
      (generated) => !parsedLocalPages.some(
        (existing) => existing.service === generated.service && existing.territory === generated.territory,
      ),
    ),
  ]),
);

export function getServices(): readonly Service[] {
  return services;
}

export function getService(slug: string): Service | undefined {
  return services.find((service) => service.slug === slug);
}

export function getTerritories(): readonly Territory[] {
  return territories;
}

export function getTerritory(slug: string): Territory | undefined {
  return territories.find((territory) => territory.slug === slug);
}

export function getLocalPages(): readonly LocalPage[] {
  return localPages;
}
