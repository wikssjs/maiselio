export type SiteAge = {
  domain: string;
  registered: string;
  niche: string;
};

export type SiteAgesArtifact = {
  generatedAt: string;
  sites: SiteAge[];
};

type SiteAgeSource = {
  generated: unknown;
  sites: unknown;
};

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

function requiredDate(value: unknown, label: string): string {
  if (typeof value !== 'string' || !isIsoDate(value)) {
    throw new Error(`${label} must be a valid ISO date.`);
  }
  return value;
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${label} must be non-empty.`);
  return value;
}

export function normalizeSiteAges(source: unknown): SiteAgesArtifact {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('Site age source must be an object.');
  }

  const { generated, sites } = source as SiteAgeSource;
  if (!sites || typeof sites !== 'object' || Array.isArray(sites)) {
    throw new Error('Site age source must contain a sites object.');
  }

  const seenDomains = new Set<string>();
  const normalizedSites = Object.entries(sites).map(([domain, record]) => {
    const normalizedDomain = requiredText(domain, 'Site domain');
    if (seenDomains.has(normalizedDomain)) throw new Error(`Duplicate site domain: ${normalizedDomain}.`);
    seenDomains.add(normalizedDomain);

    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new Error(`Site ${normalizedDomain} must be an object.`);
    }
    const { registered, niche } = record as { registered: unknown; niche: unknown };
    return {
      domain: normalizedDomain,
      registered: requiredDate(registered, `Site ${normalizedDomain} registered`),
      niche: requiredText(niche, `Site ${normalizedDomain} niche`),
    };
  });

  return { generatedAt: requiredDate(generated, 'Site age source generated'), sites: normalizedSites };
}

export function monthsActive(registered: string, exportEndDate: string): number {
  const start = requiredDate(registered, 'Registered date');
  const end = requiredDate(exportEndDate, 'GSC export end date');
  const elapsedDays = (Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / 86_400_000;
  return Math.max(1, elapsedDays / 30.4375);
}
