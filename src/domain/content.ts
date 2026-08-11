import localPagesData from '../content/local-pages.json';
import serviceRegistryData from '../../pipeline/config/service-registry.json';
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

const sharedServiceSections = [
  {
    heading: 'Définir le projet',
    body: 'Décrivez les travaux souhaités, l’état actuel, les contraintes d’accès et les priorités afin de comparer des propositions adaptées à votre propriété et à votre échéancier.',
  },
  {
    heading: 'Comparer les soumissions',
    body: 'Demandez des soumissions détaillées qui précisent la portée des travaux, les matériaux, les exclusions, les garanties et le calendrier avant de choisir un professionnel.',
  },
  {
    heading: 'Planifier les travaux',
    body: 'Confirmez les permis requis, les protections du chantier et les étapes de communication avec l’entrepreneur pour préparer une intervention claire et bien coordonnée.',
  },
];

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

const parsedServices = serviceSchema.array().parse(
  serviceRegistryData.map((service) => ({
    ...service,
    sections: service.sections.length === 0 ? sharedServiceSections : service.sections,
  })),
);
const parsedTerritories = territorySchema.array().parse(territoriesData);
const parsedLocalPages = localPageSchema.array().parse(localPagesData);

validateServiceRegistry(parsedServices);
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
