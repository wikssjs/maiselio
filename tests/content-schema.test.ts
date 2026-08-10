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
    expect(Object.fromEntries(getServices().map(({ slug, partnerUrl }) => [slug, partnerUrl]))).toEqual({
      toiture:
        'https://soumissionrenovation.ca/fr/formulaire/service/toiture-nonmetallique-exbardeaux?landing&steps',
      thermopompe:
        'https://soumissionrenovation.ca/fr/formulaire/service/climatisation?landing&steps',
      fondations:
        'https://soumissionrenovation.ca/fr/formulaire/service/fondation-complete?slug=accueil#p-0',
      'inspection-batiment':
        'https://soumissionrenovation.ca/fr/formulaire/service/inspecteur-en-batiment?slug=accueil#p-0',
    });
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

  it('requires readable and dated sources on every local page', () => {
    expect(() =>
      localPageSchema.parse({
        ...getLocalPages()[0],
        sourceUrls: ['https://example.test/source'],
      }),
    ).toThrow();

    for (const page of getLocalPages()) {
      expect(page.sourceUrls.length).toBeGreaterThanOrEqual(2);
      for (const source of page.sourceUrls) {
        expect(source).toMatchObject({ consultedAt: '2026-08-10' });
        expect(source.label.length).toBeGreaterThanOrEqual(2);
        expect(new URL(source.url).hostname).not.toBe('example.test');
      }
    }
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
