import { describe, expect, it } from 'vitest';
import { getLocalPages, getServices, getTerritories } from '../src/domain/content';
import { buildLocalRoutes, getServiceHrefForTerritory } from '../src/domain/local-routes';
import { getCitiesForRegion } from '../src/domain/territory-navigation';

describe('local service routes', () => {
  it('lists Saint-Jérôme as an important Laurentides city', () => {
    expect(getCitiesForRegion('laurentides', getTerritories())).toEqual([
      expect.objectContaining({ slug: 'saint-jerome', name: 'Saint-Jérôme', kind: 'city' }),
    ]);
  });

  it('publishes exactly the sixteen approved pilot combinations', () => {
    const combinations = getLocalPages()
      .map((page) => `${page.service}:${page.territory}`)
      .sort();

    expect(combinations).toEqual([
      'fondations:laurentides',
      'fondations:laval',
      'fondations:monteregie',
      'fondations:montreal',
      'inspection-batiment:gatineau',
      'inspection-batiment:montreal',
      'inspection-batiment:quebec',
      'thermopompe:capitale-nationale',
      'thermopompe:monteregie',
      'thermopompe:montreal',
      'thermopompe:quebec',
      'toiture:capitale-nationale',
      'toiture:laval',
      'toiture:monteregie',
      'toiture:montreal',
      'toiture:quebec',
    ]);
  });

  it('never creates a cartesian service-territory matrix', () => {
    const routes = buildLocalRoutes(getLocalPages(), getServices(), getTerritories());

    expect(routes).toHaveLength(getLocalPages().length);
    expect(new Set(routes.map((route) => route.path)).size).toBe(routes.length);
  });

  it('rejects a local page that references an absent service', () => {
    const page = { ...getLocalPages()[0], service: 'service-absent' };

    expect(() => buildLocalRoutes([page], getServices(), getTerritories())).toThrow(
      'Unknown service "service-absent"',
    );
  });

  it('rejects a local page that references an absent territory', () => {
    const page = { ...getLocalPages()[0], territory: 'territoire-absent' };

    expect(() => buildLocalRoutes([page], getServices(), getTerritories())).toThrow(
      'Unknown territory "territoire-absent"',
    );
  });

  it('uses a local guide only when its explicit route exists', () => {
    const routes = buildLocalRoutes(getLocalPages(), getServices(), getTerritories());

    expect(getServiceHrefForTerritory('toiture', 'montreal', routes)).toBe(
      '/services/toiture/montreal/',
    );
    expect(getServiceHrefForTerritory('toiture', 'longueuil', routes)).toBe('/services/toiture/');
  });

  it('keeps Saint-Jérôme navigation separate from the local-page manifest', () => {
    const routes = buildLocalRoutes(getLocalPages(), getServices(), getTerritories());

    expect(routes.filter((route) => route.territory.slug === 'saint-jerome')).toEqual([]);
    for (const service of getServices()) {
      expect(getServiceHrefForTerritory(service.slug, 'saint-jerome', routes)).toBe(
        `/services/${service.slug}/`,
      );
    }
  });
});
