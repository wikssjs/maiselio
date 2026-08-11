import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import curationManifestData from '../config/perplexity-curation-manifest.json';
import { dossierSchema, type Dossier } from './schema';

const slugSchema = z.string().regex(/^[a-z0-9-]+$/);
const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
const factIdSchema = z.number().int().nonnegative();
const rejectedFactSchema = z
  .object({
    factId: factIdSchema,
    reason: z.string().min(10),
  })
  .strict();

export const curationServiceSchema = z
  .object({
    slug: slugSchema,
    sourceSha256: sha256Schema,
    approvedFactIds: z.array(factIdSchema).min(1),
    rejected: z.array(rejectedFactSchema),
    approvedSourceCount: z.number().int().min(2),
    verdict: z.literal('PASS'),
  })
  .strict()
  .superRefine(({ approvedFactIds, rejected }, context) => {
    const allIds = [...approvedFactIds, ...rejected.map(({ factId }) => factId)];
    const seen = new Set<number>();
    for (const factId of allIds) {
      if (seen.has(factId)) {
        context.addIssue({ code: 'custom', message: `Duplicate fact ID ${factId}.` });
      }
      seen.add(factId);
    }
    for (let index = 1; index < approvedFactIds.length; index += 1) {
      if (approvedFactIds[index]! <= approvedFactIds[index - 1]!) {
        context.addIssue({ code: 'custom', message: 'Approved fact IDs must be strictly increasing.' });
        break;
      }
    }
  });

export const curationManifestSchema = z
  .object({
    version: z.literal(1),
    services: z.array(curationServiceSchema).min(1),
  })
  .strict()
  .superRefine(({ services }, context) => {
    const seen = new Set<string>();
    for (const service of services) {
      if (seen.has(service.slug)) context.addIssue({ code: 'custom', message: `Duplicate service ${service.slug}.` });
      seen.add(service.slug);
    }
  });

const provenanceBase = {
  slug: slugSchema,
  outputSha256: sha256Schema,
};
export const provenanceEntrySchema = z.discriminatedUnion('mode', [
  z.object({ ...provenanceBase, mode: z.literal('perplexity') }).strict(),
  z
    .object({
      ...provenanceBase,
      mode: z.literal('perplexity-curated'),
      sourceSha256: sha256Schema,
      approvedFactIds: z.array(factIdSchema).min(1),
    })
    .strict(),
  z.object({ ...provenanceBase, mode: z.literal('approved-sources') }).strict(),
]);

export const serviceResearchProvenanceSchema = z
  .object({
    version: z.literal(1),
    services: z.array(provenanceEntrySchema).length(31),
  })
  .strict()
  .superRefine(({ services }, context) => {
    const seen = new Set<string>();
    for (const service of services) {
      if (seen.has(service.slug)) context.addIssue({ code: 'custom', message: `Duplicate service ${service.slug}.` });
      seen.add(service.slug);
    }
  });

export type CurationService = z.infer<typeof curationServiceSchema>;
export type CurationManifest = z.infer<typeof curationManifestSchema>;
export type ServiceResearchProvenance = z.infer<typeof serviceResearchProvenanceSchema>;
export type CuratedResearchProvenanceEntry = Extract<
  ServiceResearchProvenance['services'][number],
  { mode: 'perplexity-curated' }
>;

export const curationManifest = curationManifestSchema.parse(curationManifestData);
const projectRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const CURATED_RESEARCH_OUTPUT_ROOT = join(projectRoot, 'pipeline', 'research', 'services');

export function sha256Hex(value: Uint8Array | string): string {
  return createHash('sha256').update(value).digest('hex');
}

function validatedCurationService(candidate: CurationService): CurationService {
  const parsed = curationServiceSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new Error(`Invalid curation service: ${parsed.error.issues.map(({ message }) => message).join(' ')}`);
  }
  return parsed.data;
}

export function compileCuratedResearchDossier(sourceBytes: Uint8Array, decision: CurationService): Dossier {
  const service = validatedCurationService(decision);
  if (sha256Hex(sourceBytes) !== service.sourceSha256) {
    throw new Error(`Stale source SHA for service:${service.slug}.`);
  }

  let source: Dossier;
  try {
    source = dossierSchema.parse(JSON.parse(new TextDecoder().decode(sourceBytes)));
  } catch {
    throw new Error(`Invalid source dossier for service:${service.slug}.`);
  }
  if (source.id !== `service:${service.slug}` || source.kind !== 'service' || source.slug !== service.slug) {
    throw new Error(`Source dossier identity mismatch for service:${service.slug}.`);
  }

  const allIds = [...service.approvedFactIds, ...service.rejected.map(({ factId }) => factId)];
  const coveredIds = new Set(allIds);
  const zeroBased = source.facts.every((_, index) => coveredIds.has(index));
  const oneBased = source.facts.every((_, index) => coveredIds.has(index + 1));
  if (coveredIds.size !== source.facts.length || (!zeroBased && !oneBased)) {
    const unknownId = allIds.find((factId) => factId < 0 || factId > source.facts.length);
    if (unknownId !== undefined) throw new Error(`Unknown fact ID ${unknownId} for service:${service.slug}.`);
    throw new Error(`Incomplete fact ID coverage for service:${service.slug}.`);
  }

  const approvedIds = new Set(service.approvedFactIds);
  const factIdOffset = oneBased ? 1 : 0;
  const facts = source.facts.filter((_, index) => approvedIds.has(index + factIdOffset));
  if (facts.length < 6) throw new Error(`Curated dossier requires at least 6 facts for service:${service.slug}.`);
  const sourceCount = new Set(facts.map(({ sourceUrl }) => sourceUrl)).size;
  if (sourceCount < 2) throw new Error(`Curated dossier requires at least 2 source URLs for service:${service.slug}.`);
  if (sourceCount !== service.approvedSourceCount) {
    throw new Error(`Approved source count mismatch for service:${service.slug}.`);
  }

  return dossierSchema.parse({ ...source, facts });
}

export function validateCuratedResearchOutput(
  outputBytes: Uint8Array,
  decision: CurationService,
  provenance: CuratedResearchProvenanceEntry,
): Dossier {
  const service = validatedCurationService(decision);
  const parsedProvenance = provenanceEntrySchema.parse(provenance);
  if (parsedProvenance.mode !== 'perplexity-curated' || parsedProvenance.slug !== service.slug) {
    throw new Error(`Curated provenance identity mismatch for service:${service.slug}.`);
  }
  if (parsedProvenance.sourceSha256 !== service.sourceSha256 ||
      JSON.stringify(parsedProvenance.approvedFactIds) !== JSON.stringify(service.approvedFactIds)) {
    throw new Error(`Curated provenance decision mismatch for service:${service.slug}.`);
  }
  if (sha256Hex(outputBytes) !== parsedProvenance.outputSha256) {
    throw new Error(`Stale curated output SHA for service:${service.slug}.`);
  }

  let dossier: Dossier;
  try {
    dossier = dossierSchema.parse(JSON.parse(new TextDecoder().decode(outputBytes)));
  } catch {
    throw new Error(`Invalid curated output dossier for service:${service.slug}.`);
  }
  if (dossier.id !== `service:${service.slug}` || dossier.kind !== 'service' || dossier.slug !== service.slug) {
    throw new Error(`Curated output identity mismatch for service:${service.slug}.`);
  }
  if (dossier.facts.length !== service.approvedFactIds.length) {
    throw new Error(`Curated output approved subset mismatch for service:${service.slug}.`);
  }
  if (new Set(dossier.facts.map(({ sourceUrl }) => sourceUrl)).size !== service.approvedSourceCount) {
    throw new Error(`Curated output approved source count mismatch for service:${service.slug}.`);
  }
  return dossier;
}

export function curatedResearchOutputPath(decision: CurationService): string {
  const service = validatedCurationService(decision);
  const outputPath = resolve(CURATED_RESEARCH_OUTPUT_ROOT, `${service.slug}.json`);
  const relativePath = relative(CURATED_RESEARCH_OUTPUT_ROOT, outputPath);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error(`Curation output escaped the services directory for service:${service.slug}.`);
  }
  return outputPath;
}
