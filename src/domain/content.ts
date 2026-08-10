import localPagesData from '../content/local-pages.json';
import servicesData from '../content/services.json';
import territoriesData from '../content/territories.json';
import {
  type LocalPage,
  type Service,
  type Territory,
  localPageSchema,
  serviceSchema,
  territorySchema,
} from './schema';

export {
  getGeneratedCity,
  getGeneratedLocalPage,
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

const parsedServices = serviceSchema.array().parse(servicesData);
const parsedTerritories = territorySchema.array().parse(territoriesData);
const parsedLocalPages = localPageSchema.array().parse(localPagesData);

validateLocalPageReferences(parsedLocalPages, parsedServices, parsedTerritories);

const services = deepFreeze(parsedServices);
const territories = deepFreeze(parsedTerritories);
const localPages = deepFreeze(parsedLocalPages);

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
