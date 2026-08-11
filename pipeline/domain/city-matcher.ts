export type MunicipalProfileIdentity = {
  slug: string;
  name: string;
  kind: string;
};

export type CityMatch = {
  citySlug: string;
  evidence: 'query' | 'page' | 'both';
};

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function pagePath(page: string): string {
  try {
    const pathname = new URL(page, 'https://offline.invalid').pathname;
    try {
      return decodeURIComponent(pathname);
    } catch {
      return pathname;
    }
  } catch {
    return '';
  }
}

function aliasesFor(profile: MunicipalProfileIdentity): string[] {
  const aliases = new Set([normalizeText(profile.slug), normalizeText(profile.name)]);
  if (profile.slug === 'quebec') {
    aliases.add('quebec city');
    aliases.add('ville de quebec');
  }
  if (profile.slug.startsWith('saint-')) {
    const suffix = normalizeText(profile.slug.slice('saint-'.length));
    aliases.add(`st ${suffix}`);
  }
  return [...aliases].filter(Boolean);
}

function containsAlias(text: string, alias: string): boolean {
  return ` ${text} `.includes(` ${alias} `);
}

function withoutProvincialQuebecPhrases(text: string): string {
  return ` ${text} `
    .replace(/\b(?:partout\s+)?au\s+quebec\b/g, ' ')
    .replace(/\bdans\s+(?:la\s+)?province\s+de\s+quebec\b/g, ' ')
    .replace(/\bprovince\s+de\s+quebec\b/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function matchCities(
  query: string,
  page: string,
  municipalProfiles: readonly MunicipalProfileIdentity[],
): CityMatch[] {
  const cities = municipalProfiles.filter(({ kind }) => kind === 'city');
  const aliases = new Map<string, Set<string>>();
  for (const city of cities) {
    for (const alias of aliasesFor(city)) {
      const slugs = aliases.get(alias) ?? new Set<string>();
      slugs.add(city.slug);
      aliases.set(alias, slugs);
    }
  }

  const queryText = withoutProvincialQuebecPhrases(normalizeText(query));
  const pageText = withoutProvincialQuebecPhrases(normalizeText(pagePath(page)));
  const evidenceBySlug = new Map<string, { query: boolean; page: boolean }>();

  for (const [alias, slugs] of aliases) {
    if (slugs.size !== 1) continue;
    const citySlug = slugs.values().next().value as string;
    const queryMatch = containsAlias(queryText, alias);
    const pageMatch = containsAlias(pageText, alias);
    if (!queryMatch && !pageMatch) continue;
    const evidence = evidenceBySlug.get(citySlug) ?? { query: false, page: false };
    evidence.query ||= queryMatch;
    evidence.page ||= pageMatch;
    evidenceBySlug.set(citySlug, evidence);
  }

  return [...evidenceBySlug]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([citySlug, evidence]) => ({
      citySlug,
      evidence: evidence.query && evidence.page ? 'both' : evidence.query ? 'query' : 'page',
    }));
}
