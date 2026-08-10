import { describe, expect, it } from 'vitest';
import {
  getLocalPages,
  getService,
  getServices,
  getTerritories,
  getTerritory,
  validateLocalPageReferences,
} from '../src/domain/content';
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
    expect(getTerritories()).toHaveLength(11);
    expect(getTerritory('montreal-region')?.kind).toBe('region');
    expect(getTerritory('quebec')?.kind).toBe('city');
    expect(getTerritory('saint-jerome')).toMatchObject({ name: 'Saint-Jérôme', kind: 'city' });
    expect(getTerritory('inconnu')).toBeUndefined();
  });

  it('validates local pages before exposing them', () => {
    expect(getLocalPages()).toHaveLength(16);
    expect(getLocalPages()[0]).toMatchObject({ service: 'toiture', territory: 'montreal' });
  });

  it('rejects unknown keys in a service contract', () => {
    expect(() => serviceSchema.parse({ ...getServices()[0], unexpected: true })).toThrow();
  });

  it('rejects a local page that references an unknown service', () => {
    const pages = getLocalPages().map((page) => ({ ...page, service: 'service-inconnue' }));

    expect(() => validateLocalPageReferences(pages, getServices(), getTerritories())).toThrow(
      'Unknown service "service-inconnue"',
    );
  });

  it('rejects a local page that references an unknown territory', () => {
    const pages = getLocalPages().map((page) => ({ ...page, territory: 'territoire-inconnu' }));

    expect(() => validateLocalPageReferences(pages, getServices(), getTerritories())).toThrow(
      'Unknown territory "territoire-inconnu"',
    );
  });

  it('prevents callers from mutating loaded service data', () => {
    const service = getService('toiture')!;
    const originalPartnerUrl = service.partnerUrl;
    const originalSectionBody = service.sections[0].body;
    const mutableService = service as {
      partnerUrl: string;
      sections: Array<{ heading: string; body: string }>;
    };

    expect(() => {
      mutableService.partnerUrl = 'https://example.test/mutation';
    }).toThrow(TypeError);
    expect(() => {
      mutableService.sections[0].body = 'Mutation qui ne doit jamais être conservée dans le catalogue global.';
    }).toThrow(TypeError);

    expect(getService('toiture')?.partnerUrl).toBe(originalPartnerUrl);
    expect(getService('toiture')?.sections[0].body).toBe(originalSectionBody);
  });
});
