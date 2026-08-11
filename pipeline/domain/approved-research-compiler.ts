import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import compilerConfigData from '../config/approved-research-compiler.json';
import { dossierSchema, researchJobSchema, type Dossier, type ResearchJob } from './schema';

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((date) => {
    const timestamp = Date.parse(`${date}T00:00:00Z`);
    return !Number.isNaN(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date;
  });
const compilerConfigSchema = z.object({ consultedAt: dateSchema }).strict();
const projectRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

export const APPROVED_RESEARCH_CONSULTED_AT = compilerConfigSchema.parse(compilerConfigData).consultedAt;
export const APPROVED_RESEARCH_OUTPUT_ROOT = join(projectRoot, 'pipeline', 'research', 'services');

function normalizedText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{Mark}+/gu, '')
    .toLocaleLowerCase('fr-CA')
    .replace(/[^a-z0-9]+/gu, ' ')
    .trim()
    .replace(/\s+/gu, ' ');
}

function excludedFragments(excludedTopics: readonly string[]): string[] {
  return excludedTopics
    .flatMap((topic) => topic.split(/[,;]/u))
    .map(normalizedText)
    .filter((fragment) => fragment.length > 0);
}

function validatedCompilableJob(candidate: ResearchJob): ResearchJob & {
  kind: 'service';
  researchPolicy: NonNullable<ResearchJob['researchPolicy']>;
} {
  let parsed: ReturnType<typeof researchJobSchema.safeParse>;
  try {
    parsed = researchJobSchema.safeParse(candidate);
  } catch {
    throw new Error('Invalid approved research job.');
  }
  if (!parsed.success) throw new Error('Invalid approved research job.');
  if (parsed.data.kind !== 'service' || parsed.data.id !== `service:${parsed.data.slug}`) {
    throw new Error('Approved research compilation requires an exact service job identity.');
  }
  if (!parsed.data.researchPolicy?.approvedSources.length) {
    throw new Error(`Research job "${parsed.data.id}" does not have approved sources.`);
  }
  return parsed.data as ResearchJob & {
    kind: 'service';
    researchPolicy: NonNullable<ResearchJob['researchPolicy']>;
  };
}

export function compileApprovedResearchDossier(job: ResearchJob, consultedAt: string): Dossier {
  if (!dateSchema.safeParse(consultedAt).success) throw new Error('Invalid consultation date.');
  const parsedJob = validatedCompilableJob(job);
  const seenClaims = new Set<string>();
  const forbidden = excludedFragments(parsedJob.researchPolicy.excludedTopics);

  const facts = parsedJob.researchPolicy.approvedSources.flatMap((source) =>
    source.allowedClaims.map((statement) => {
      const normalizedClaim = normalizedText(statement);
      if (seenClaims.has(normalizedClaim)) throw new Error(`Duplicate allowed claim in "${parsedJob.id}".`);
      seenClaims.add(normalizedClaim);
      if (forbidden.some((fragment) => normalizedClaim.includes(fragment) || fragment.includes(normalizedClaim))) {
        throw new Error(`Excluded topic overlap in an allowed claim for "${parsedJob.id}".`);
      }

      return {
        statement,
        sourceLabel: source.label,
        sourceUrl: source.url,
        publishedAt: source.publishedAt,
        consultedAt,
        scope: source.scope,
      };
    }),
  );

  const claimCount = parsedJob.researchPolicy.approvedSources.reduce(
    (total, source) => total + source.allowedClaims.length,
    0,
  );
  if (facts.length !== claimCount) throw new Error(`Approved claim count mismatch for "${parsedJob.id}".`);

  return dossierSchema.parse({
    id: parsedJob.id,
    kind: parsedJob.kind,
    slug: parsedJob.slug,
    facts,
  });
}

export function approvedResearchOutputPath(job: ResearchJob): string {
  const parsedJob = validatedCompilableJob(job);
  const outputPath = resolve(APPROVED_RESEARCH_OUTPUT_ROOT, `${parsedJob.slug}.json`);
  const relativePath = relative(APPROVED_RESEARCH_OUTPUT_ROOT, outputPath);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error(`Approved research output escaped the services directory for "${parsedJob.id}".`);
  }
  return outputPath;
}
