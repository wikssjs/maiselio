import type { LocalPage, Service, Territory } from './schema';

export interface LocalRoute {
  path: string;
  service: Service;
  territory: Territory;
  content: LocalPage;
}

export function getServiceHrefForTerritory(
  serviceSlug: string,
  territorySlug: string,
  routes: readonly LocalRoute[],
): string {
  return (
    routes.find(
      (route) => route.service.slug === serviceSlug && route.territory.slug === territorySlug,
    )?.path ?? `/services/${serviceSlug}/`
  );
}

export function buildLocalRoutes(
  pages: readonly LocalPage[],
  services: readonly Service[],
  territories: readonly Territory[],
): LocalRoute[] {
  const servicesBySlug = new Map(services.map((service) => [service.slug, service]));
  const territoriesBySlug = new Map(territories.map((territory) => [territory.slug, territory]));

  return pages.map((content) => {
    const service = servicesBySlug.get(content.service);
    const territory = territoriesBySlug.get(content.territory);

    if (!service) {
      throw new Error(`Unknown service "${content.service}" referenced by local page "${content.title}".`);
    }

    if (!territory) {
      throw new Error(`Unknown territory "${content.territory}" referenced by local page "${content.title}".`);
    }

    return {
      path: `/services/${content.service}/${content.territory}/`,
      service,
      territory,
      content,
    };
  });
}
