export interface SearchableService {
  slug: string;
  name: string;
  category?: string;
  synonyms?: readonly string[];
  legacyDomains?: readonly string[];
  searchTerms?: readonly string[];
}

export interface PublicServiceSearchEntry {
  slug: string;
  name: string;
  category: string;
  searchTerms: readonly string[];
}

const GROUPED_SEARCH_VARIANTS: Readonly<Record<string, readonly string[]>> = {
  thermopompe: ['air climatisé', 'aérothermie'],
  toiture: ['bardeau', 'toiture plate'],
  pavage: ['asphalte', 'pavé uni', 'pavage commercial'],
  'salle-de-bain': ['douche'],
  fondations: ['fissure', 'fissures'],
};

const DOMAIN_NOISE = new Set(['ca', 'com', 'expert', 'experts', 'prix', 'soumission', 'www']);
const frenchNameCollator = new Intl.Collator('fr-CA', {
  numeric: true,
  sensitivity: 'base',
  usage: 'sort',
});

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{Mark}+/gu, '')
    .toLocaleLowerCase('fr-CA')
    .replace(/[\p{Punctuation}\p{Symbol}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function serviceSearchValues(service: SearchableService): string[] {
  return [
    service.name,
    service.slug,
    ...(service.synonyms ?? []),
    ...(service.legacyDomains ?? []),
    ...(service.searchTerms ?? []),
  ];
}

function matchRank(value: string, query: string): number | undefined {
  if (value === query) return 0;
  if (value.startsWith(query)) return 1;

  const words = value.split(' ');
  if (words.some((_, index) => words.slice(index).join(' ').startsWith(query))) return 2;
  if (value.includes(query)) return 3;
  return undefined;
}

export function searchServices<T extends SearchableService>(
  services: readonly T[],
  query: string,
  limit = 8,
): T[] {
  const normalizedQuery = normalizeSearchText(query);
  const safeLimit = Number.isFinite(limit) ? Math.min(8, Math.max(0, Math.floor(limit))) : 0;
  if (normalizedQuery.length < 2 || safeLimit === 0) return [];

  return services
    .map((service) => {
      const ranks = serviceSearchValues(service)
        .map(normalizeSearchText)
        .map((value) => matchRank(value, normalizedQuery))
        .filter((rank): rank is number => rank !== undefined);
      return { service, rank: ranks.length > 0 ? Math.min(...ranks) : undefined };
    })
    .filter((result): result is { service: T; rank: number } => result.rank !== undefined)
    .sort((left, right) => {
      if (left.rank !== right.rank) return left.rank - right.rank;
      const byName = frenchNameCollator.compare(left.service.name, right.service.name);
      return byName || left.service.slug.localeCompare(right.service.slug, 'en');
    })
    .slice(0, safeLimit)
    .map(({ service }) => service);
}

function publicLegacyTerms(domains: readonly string[]): string[] {
  return domains.flatMap((domain) =>
    normalizeSearchText(domain)
      .split(' ')
      .filter((term) => term.length >= 2 && !DOMAIN_NOISE.has(term)),
  );
}

function uniqueTerms(terms: readonly string[]): string[] {
  const seen = new Set<string>();
  return terms.filter((term) => {
    const normalized = normalizeSearchText(term);
    if (normalized.length < 2 || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

export function buildPublicServiceSearchIndex<T extends SearchableService>(
  services: readonly T[],
): PublicServiceSearchEntry[] {
  return services.map(({ slug, name, category = '', synonyms = [], legacyDomains = [] }) => ({
    slug,
    name,
    category,
    searchTerms: uniqueTerms([
      ...synonyms,
      ...publicLegacyTerms(legacyDomains),
      ...(GROUPED_SEARCH_VARIANTS[slug] ?? []),
    ]),
  }));
}
