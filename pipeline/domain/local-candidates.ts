import { createHash } from 'node:crypto';
import { monthsActive, type SiteAge, type SiteAgesArtifact } from './site-age';

export type LocalSignalRow = {
  domain: string;
  exportEndDate: string;
  citySlug: string;
  evidence: 'query' | 'page' | 'both';
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

export type LocalCandidate = LocalSignalRow & {
  id: string;
  serviceSlug: string;
  rawMetrics: {
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
  };
  monthsActive: number;
  baseScore: number;
  monthlyScore: number;
  recommended: true;
  globalRank: number;
  serviceRank: number;
};

type ServiceRegistryEntry = {
  slug: string;
  legacyDomains: readonly string[];
};

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareCandidates(
  left: Omit<LocalCandidate, 'globalRank' | 'serviceRank'>,
  right: Omit<LocalCandidate, 'globalRank' | 'serviceRank'>,
): number {
  return (
    right.baseScore - left.baseScore ||
    right.monthlyScore - left.monthlyScore ||
    compareText(left.serviceSlug, right.serviceSlug) ||
    compareText(left.citySlug, right.citySlug) ||
    compareText(left.domain, right.domain) ||
    compareText(left.query, right.query) ||
    compareText(left.page, right.page) ||
    compareText(left.id, right.id)
  );
}

function domainServiceMap(registry: readonly ServiceRegistryEntry[]): Map<string, string> {
  const mapping = new Map<string, string>();
  for (const service of registry) {
    for (const rawDomain of service.legacyDomains) {
      const domain = rawDomain.toLowerCase();
      const existing = mapping.get(domain);
      if (existing && existing !== service.slug) {
        throw new Error(`Legacy domain ${domain} is mapped to both ${existing} and ${service.slug}.`);
      }
      mapping.set(domain, service.slug);
    }
  }
  return mapping;
}

function candidateId(row: LocalSignalRow, serviceSlug: string): string {
  const fingerprint = createHash('sha256')
    .update([row.domain.toLowerCase(), row.citySlug, row.query, row.page].join('\0'))
    .digest('hex')
    .slice(0, 12);
  return `${serviceSlug}--${row.citySlug}--${fingerprint}`;
}

export function rankLocalCandidates(
  rows: readonly LocalSignalRow[],
  registry: readonly ServiceRegistryEntry[],
  ages: readonly SiteAge[] | SiteAgesArtifact,
): LocalCandidate[] {
  const servicesByDomain = domainServiceMap(registry);
  const ageRows: readonly SiteAge[] = 'sites' in ages ? ages.sites : ages;
  const agesByDomain = new Map(ageRows.map((age) => [age.domain.toLowerCase(), age]));
  const eligible: Array<Omit<LocalCandidate, 'globalRank' | 'serviceRank'>> = [];

  for (const row of rows) {
    if (row.clicks < 1 && row.impressions < 25) continue;
    const domain = row.domain.toLowerCase();
    const serviceSlug = servicesByDomain.get(domain);
    if (!serviceSlug) continue;
    const age = agesByDomain.get(domain);
    if (!age) throw new Error(`Site age is missing for eligible registered domain ${domain}.`);
    const activeMonths = monthsActive(age.registered, row.exportEndDate);
    const unboostedScore = row.clicks * 100 + row.impressions / Math.max(row.position, 1);
    const baseScore = unboostedScore * (row.evidence === 'both' ? 1.25 : 1);

    eligible.push({
      ...row,
      domain,
      id: candidateId({ ...row, domain }, serviceSlug),
      serviceSlug,
      rawMetrics: {
        clicks: row.clicks,
        impressions: row.impressions,
        ctr: row.ctr,
        position: row.position,
      },
      monthsActive: activeMonths,
      baseScore,
      monthlyScore: baseScore / Math.max(activeMonths, 1),
      recommended: true,
    });
  }

  eligible.sort(compareCandidates);
  const nextServiceRank = new Map<string, number>();
  return eligible.map((candidate, index) => {
    const serviceRank = (nextServiceRank.get(candidate.serviceSlug) ?? 0) + 1;
    nextServiceRank.set(candidate.serviceSlug, serviceRank);
    return { ...candidate, globalRank: index + 1, serviceRank };
  });
}
