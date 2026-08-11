import { describe, expect, it } from 'vitest';
import serviceRegistryData from '../pipeline/config/service-registry.json';
import pipelineServiceSlugs from '../pipeline/config/services.json';
import serviceCompatibilityData from '../src/content/services.json';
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

  it('loads the canonical 35-service catalogue in its exact order', () => {
    expect(getServices().map((service) => service.slug)).toEqual([
      'agrandissement', 'beton', 'calfeutrage', 'ceramique', 'chauffage', 'cloture', 'cuisine',
      'decontamination', 'drain-francais', 'electricite', 'emondage', 'excavation', 'extermination',
      'fondations', 'fosse-septique', 'foyer', 'gouttieres', 'inspection-batiment', 'isolation',
      'maconnerie', 'nettoyage-conduits', 'pavage', 'paysagement', 'peinture', 'piscine', 'plancher',
      'plomberie', 'porte-garage', 'portes-fenetres', 'revetement-exterieur', 'salle-de-bain', 'sous-sol',
      'terrasse', 'thermopompe', 'toiture',
    ]);
    expect(getService('toiture')?.partnerUrl).toBe(
      'https://soumissionrenovation.ca/fr/formulaire/service/toiture-nonmetallique-exbardeaux?landing&steps',
    );
    expect(getService('thermopompe')?.partnerUrl).toBe(
      'https://soumissionrenovation.ca/fr/formulaire/service/climatisation?landing&steps',
    );
    expect(getService('fondations')?.partnerUrl).toBe(
      'https://soumissionrenovation.ca/fr/formulaire/service/fondation-complete?slug=accueil#p-0',
    );
    expect(getService('inspection-batiment')?.partnerUrl).toBe(
      'https://soumissionrenovation.ca/fr/formulaire/service/inspecteur-en-batiment?slug=accueil#p-0',
    );
    expect(getService('inconnu')).toBeUndefined();
  });

  it('requires unique normalized synonyms, HTTPS destinations, and legacy domains', () => {
    const normalizedSynonyms = getServices().flatMap((service) =>
      service.synonyms.map((synonym) => synonym.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()),
    );

    expect(new Set(normalizedSynonyms).size).toBe(normalizedSynonyms.length);
    for (const service of getServices()) {
      expect(new URL(service.partnerUrl).protocol).toBe('https:');
      expect(service.legacyDomains.length).toBeGreaterThan(0);
    }
  });

  it('keeps JSON compatibility artifacts generated from the canonical registry', () => {
    expect(serviceCompatibilityData).toEqual(serviceRegistryData);
    expect(pipelineServiceSlugs).toEqual(serviceRegistryData.map(({ slug }) => slug));
  });

  it('validates the canonical registry directly, including every registered legacy domain', () => {
    expect(() => serviceSchema.array().parse(serviceRegistryData)).not.toThrow();
    expect(getService('pavage')?.legacyDomains).toEqual(
      expect.arrayContaining(['pavage-commercial.ca']),
    );
    expect(getService('thermopompe')?.legacyDomains).toEqual(
      expect.arrayContaining(['thermopompe-reparation.ca', 'thermopompe-aerothermique.ca']),
    );
    expect(getService('toiture')?.legacyDomains).toEqual(
      expect.arrayContaining(['remplacement-bardeau.ca']),
    );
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
