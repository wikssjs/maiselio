import { describe, expect, it } from 'vitest';
import { getLocalPages, getService, getServices, getTerritories, getTerritory } from '../src/domain/content';
import { localPageSchema, serviceSchema } from '../src/domain/schema';

describe('content contracts', () => {
  it('rejects a service without a partner destination', () => {
    expect(() => serviceSchema.parse({ slug: 'toiture', name: 'Toiture' })).toThrow();
  });

  it('requires an explicit service and territory for every local page', () => {
    expect(() => localPageSchema.parse({ service: 'toiture' })).toThrow();
  });

  it('loads the four pilot services and resolves a service by slug', () => {
    expect(getServices().map((service) => service.slug)).toEqual([
      'toiture',
      'thermopompe',
      'fondations',
      'inspection-batiment',
    ]);
    expect(getService('toiture')?.partnerUrl).toBe('https://partenaires.maiselio.ca/toiture');
    expect(getService('inconnu')).toBeUndefined();
  });

  it('loads the pilot territories and resolves them by unique slug', () => {
    expect(getTerritories()).toHaveLength(10);
    expect(getTerritory('montreal-region')?.kind).toBe('region');
    expect(getTerritory('quebec')?.kind).toBe('city');
    expect(getTerritory('inconnu')).toBeUndefined();
  });

  it('validates local pages before exposing them', () => {
    expect(getLocalPages()).toHaveLength(4);
    expect(getLocalPages()[0]).toMatchObject({ service: 'toiture', territory: 'montreal' });
  });
});
