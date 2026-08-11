import { describe, expect, it } from 'vitest';
import {
  buildPublicServiceSearchIndex,
  normalizeSearchText,
  searchServices,
  type SearchableService,
} from '../src/domain/service-search';

const service = (
  slug: string,
  name: string,
  overrides: Partial<SearchableService> = {},
): SearchableService => ({
  slug,
  name,
  category: 'Test',
  synonyms: [],
  legacyDomains: [],
  ...overrides,
});

describe('service search normalization', () => {
  it('makes accents, case, punctuation, whitespace and hyphen styles equivalent', () => {
    expect(normalizeSearchText('  PORTES—ET---FENÊTRES!!!  ')).toBe('portes et fenetres');
    expect(normalizeSearchText(" Nettoyage de conduits d’air ")).toBe('nettoyage de conduits d air');
  });
});

describe('service search ranking', () => {
  it('does not search before the normalized query contains two characters', () => {
    const services = [service('beton', 'Béton')];

    expect(searchServices(services, '')).toEqual([]);
    expect(searchServices(services, ' é ')).toEqual([]);
    expect(searchServices(services, 'BÉ')).toEqual(services);
  });

  it('matches names and slugs without accent, case or hyphen differences', () => {
    const services = [
      service('ceramique', 'Céramique'),
      service('sous-sol', 'Sous-sol'),
    ];

    expect(searchServices(services, 'CERAMIQUE').map(({ slug }) => slug)).toEqual(['ceramique']);
    expect(searchServices(services, 'sous sol').map(({ slug }) => slug)).toEqual(['sous-sol']);
  });

  it('matches synonyms and historical domain variants without fuzzy matching', () => {
    const services = [
      service('toiture', 'Toiture', {
        synonyms: ['toit plat'],
        legacyDomains: ['prix-couvreur.ca'],
      }),
      service('plomberie', 'Plomberie', { synonyms: ['plombier'] }),
    ];

    expect(searchServices(services, 'couvreur').map(({ slug }) => slug)).toEqual(['toiture']);
    expect(searchServices(services, 'plombier').map(({ slug }) => slug)).toEqual(['plomberie']);
    expect(searchServices(services, 'plomrie')).toEqual([]);
  });

  it('keeps grouped catalogue variants attached to their canonical services', () => {
    const index = buildPublicServiceSearchIndex([
      service('thermopompe', 'Thermopompe', {
        category: 'Confort et énergie',
        synonyms: ['climatisation'],
        legacyDomains: ['thermopompe-aerothermique.ca'],
      }),
      service('pavage', 'Pavage', {
        category: 'Aménagement',
        synonyms: ['pavé uni'],
        legacyDomains: ['pavage-commercial.ca'],
      }),
      service('salle-de-bain', 'Salle de bain', {
        category: 'Rénovation intérieure',
        synonyms: ['douche'],
      }),
    ]);

    expect(searchServices(index, 'air climatisé').map(({ slug }) => slug)).toEqual(['thermopompe']);
    expect(searchServices(index, 'aerothermie').map(({ slug }) => slug)).toEqual(['thermopompe']);
    expect(searchServices(index, 'commercial').map(({ slug }) => slug)).toEqual(['pavage']);
    expect(searchServices(index, 'douche').map(({ slug }) => slug)).toEqual(['salle-de-bain']);
  });

  it('orders exact, full prefix, token prefix and substring matches in that order', () => {
    const services = [
      service('substring', 'Canalisation', { synonyms: ['hydrodrainage'] }),
      service('token', 'Évacuation', { synonyms: ['nettoyage drain extérieur'] }),
      service('prefix', 'Drain français'),
      service('exact', 'Drain'),
    ];

    expect(searchServices(services, 'drain').map(({ slug }) => slug)).toEqual([
      'exact',
      'prefix',
      'token',
      'substring',
    ]);
  });

  it('breaks equivalent ranking ties by French name and then slug regardless of input order', () => {
    const services = [
      service('excavation-b', 'Excavation', { synonyms: ['travaux spécialisés'] }),
      service('emondage', 'Émondage', { synonyms: ['travaux arboricoles'] }),
      service('excavation-a', 'Excavation', { synonyms: ['travaux résidentiels'] }),
    ];

    const expected = ['emondage', 'excavation-a', 'excavation-b'];
    expect(searchServices(services, 'travaux').map(({ slug }) => slug)).toEqual(expected);
    expect(searchServices([...services].reverse(), 'travaux').map(({ slug }) => slug)).toEqual(expected);
  });

  it('returns at most eight results by default after deterministic sorting', () => {
    const services = Array.from({ length: 12 }, (_, index) =>
      service(`service-${String(index).padStart(2, '0')}`, `Guide ${String(index).padStart(2, '0')}`, {
        synonyms: ['projet résidentiel'],
      }),
    ).reverse();

    expect(searchServices(services, 'projet').map(({ slug }) => slug)).toEqual([
      'service-00',
      'service-01',
      'service-02',
      'service-03',
      'service-04',
      'service-05',
      'service-06',
      'service-07',
    ]);
    expect(searchServices(services, 'projet', 3)).toHaveLength(3);
  });

  it('caps an explicit result limit above the public maximum at eight', () => {
    const services = Array.from({ length: 12 }, (_, index) =>
      service(`service-${String(index).padStart(2, '0')}`, `Guide ${String(index).padStart(2, '0')}`, {
        synonyms: ['projet résidentiel'],
      }),
    );

    expect(searchServices(services, 'projet', 20)).toHaveLength(8);
  });
});

describe('public service search index', () => {
  it('projects only canonical discovery fields and searchable public terms', () => {
    const [entry] = buildPublicServiceSearchIndex([
      {
        ...service('toiture', 'Toiture', {
          category: 'Habitation',
          synonyms: ['toit plat'],
          legacyDomains: ['prix-couvreur.ca'],
        }),
        partnerUrl: 'https://partner.example/private',
        summary: 'Private payload that the browser does not need.',
      },
    ]);

    expect(Object.keys(entry!)).toEqual(['slug', 'name', 'category', 'searchTerms']);
    expect(entry?.searchTerms).toEqual(expect.arrayContaining(['toit plat', 'couvreur']));
    expect(JSON.stringify(entry)).not.toContain('partner.example');
    expect(JSON.stringify(entry)).not.toContain('prix-couvreur.ca');
    expect(JSON.stringify(entry)).not.toContain('Private payload');
  });
});
