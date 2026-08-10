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

const services = serviceSchema.array().parse(servicesData);
const territories = territorySchema.array().parse(territoriesData);
const localPages = localPageSchema.array().parse(localPagesData);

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
