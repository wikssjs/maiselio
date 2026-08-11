import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { canonicalizePath, isPathInside } from '../../scripts/import-empire-content';
import municipalProfilesData from '../data/municipal-profiles.json';
import siteAgesData from '../data/site-ages.json';
import { matchCities, type MunicipalProfileIdentity } from '../domain/city-matcher';
import { writeJsonAtomic } from '../domain/files';
import { rankLocalCandidates, type LocalCandidate, type LocalSignalRow } from '../domain/local-candidates';
import { serviceRegistry } from '../domain/service-registry';
import type { SiteAgesArtifact } from '../domain/site-age';
import { importGscSignals } from './import-gsc-signals';

export type LocalCandidatesArtifact = {
  generatedAt: string;
  exportEndDate: string;
  status: 'review-only';
  reviewOnly: true;
  approvalRequired: true;
  localPagesCreated: false;
  eligibility: { minimumClicks: 1; minimumImpressions: 25; operator: 'OR' };
  candidateCount: number;
  recommendedCount: number;
  candidates: LocalCandidate[];
  byService: Array<{ serviceSlug: string; candidateIds: string[] }>;
  globallyRankedCandidateIds: string[];
  unmappedEligibleDomains: Array<{ domain: string; rowCount: number }>;
  source: {
    startDate: string;
    endDate: string;
    requestedDays: number;
    partialDataWarning: string | null;
    siteCount: number;
    rowCount: number;
  };
};

export type BuildLocalCandidatesOptions = {
  projectRoot?: string;
};

function defaultProjectRoot(): string {
  return dirname(dirname(dirname(fileURLToPath(import.meta.url))));
}

function reviewArtifactOutputPath(outputPath: string, projectRoot: string): string {
  const dataRoot = canonicalizePath(resolve(projectRoot, 'pipeline', 'data'));
  const candidate = canonicalizePath(outputPath);
  if (!isPathInside(dataRoot, candidate)) {
    throw new Error('Review-only candidate output must stay inside pipeline/data; approved local pages cannot be written.');
  }
  return candidate;
}

function localSignalRows(
  gsc: Awaited<ReturnType<typeof importGscSignals>>,
  municipalProfiles: readonly MunicipalProfileIdentity[],
): LocalSignalRow[] {
  return gsc.sites.flatMap((site) =>
    site.rows.flatMap((row) =>
      matchCities(row.query, row.page, municipalProfiles).map(({ citySlug, evidence }) => ({
        ...row,
        domain: site.domain,
        exportEndDate: gsc.endDate,
        citySlug,
        evidence,
      })),
    ),
  );
}

function unmappedEligibleDomains(
  gsc: Awaited<ReturnType<typeof importGscSignals>>,
  municipalProfiles: readonly MunicipalProfileIdentity[],
): Array<{ domain: string; rowCount: number }> {
  const mappedDomains = new Set(serviceRegistry.flatMap(({ legacyDomains }) => legacyDomains));
  return gsc.sites
    .filter(({ domain }) => !mappedDomains.has(domain))
    .map((site) => ({
      domain: site.domain,
      rowCount: site.rows.filter(
        (row) =>
          (row.clicks >= 1 || row.impressions >= 25) &&
          matchCities(row.query, row.page, municipalProfiles).length > 0,
      ).length,
    }))
    .filter(({ rowCount }) => rowCount > 0)
    .sort(({ domain: left }, { domain: right }) => (left < right ? -1 : left > right ? 1 : 0));
}

export async function buildLocalCandidates(
  sourcePath: string,
  outputPath: string,
  options: BuildLocalCandidatesOptions = {},
): Promise<LocalCandidatesArtifact> {
  const safeOutputPath = reviewArtifactOutputPath(outputPath, options.projectRoot ?? defaultProjectRoot());
  const gsc = await importGscSignals(sourcePath);
  const candidates = rankLocalCandidates(
    localSignalRows(gsc, municipalProfilesData as MunicipalProfileIdentity[]),
    serviceRegistry,
    siteAgesData as SiteAgesArtifact,
  );
  const candidatesByService = new Map<string, string[]>();
  for (const candidate of candidates) {
    const ids = candidatesByService.get(candidate.serviceSlug) ?? [];
    ids.push(candidate.id);
    candidatesByService.set(candidate.serviceSlug, ids);
  }
  const artifact: LocalCandidatesArtifact = {
    generatedAt: gsc.generatedAt,
    exportEndDate: gsc.endDate,
    status: 'review-only',
    reviewOnly: true,
    approvalRequired: true,
    localPagesCreated: false,
    eligibility: { minimumClicks: 1, minimumImpressions: 25, operator: 'OR' },
    candidateCount: candidates.length,
    recommendedCount: candidates.filter(({ recommended }) => recommended).length,
    candidates,
    byService: [...candidatesByService]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([serviceSlug, candidateIds]) => ({ serviceSlug, candidateIds })),
    globallyRankedCandidateIds: candidates.map(({ id }) => id),
    unmappedEligibleDomains: unmappedEligibleDomains(gsc, municipalProfilesData as MunicipalProfileIdentity[]),
    source: {
      startDate: gsc.startDate,
      endDate: gsc.endDate,
      requestedDays: gsc.requestedDays,
      partialDataWarning: gsc.partialDataWarning,
      siteCount: gsc.sites.length,
      rowCount: gsc.sites.reduce((total, site) => total + site.rows.length, 0),
    },
  };
  await writeJsonAtomic(safeOutputPath, artifact);
  return artifact;
}

export async function runBuildLocalCandidatesCli(args = process.argv.slice(2)): Promise<number> {
  try {
    const projectRoot = defaultProjectRoot();
    const sourcePath = resolve(args[0] ?? resolve(projectRoot, 'pipeline', 'fixtures', 'gsc', 'local-export.json'));
    const outputPath = resolve(
      args[1] ?? resolve(projectRoot, 'pipeline', 'data', 'gsc-local-candidates.json'),
    );
    const artifact = await buildLocalCandidates(sourcePath, outputPath);
    console.info(
      `Wrote ${artifact.candidateCount} ranked candidates to ${outputPath}; review-only approval is still required.`,
    );
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) process.exitCode = await runBuildLocalCandidatesCli();
