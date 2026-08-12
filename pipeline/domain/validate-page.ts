import { DATA_PROVENANCE_LABEL, generatedPageSchema, type GeneratedPage, type WritingJob } from './schema';

export type PageValidationLimits = {
  min: number;
  max: number;
  signatures?: Set<string>;
};

export type GeneratedPageValidationCode =
  | 'invalid_document'
  | 'empty_checklist'
  | 'sources_shape'
  | 'source_count'
  | 'distinct_sources'
  | 'provenance'
  | 'pipeline_artifact'
  | 'source_hash'
  | 'raw_url'
  | 'profile_field_artifact'
  | 'schema'
  | 'identity'
  | 'duplicate_heading'
  | 'word_count'
  | 'duplicate_signature';

const validationMessages: Record<GeneratedPageValidationCode, string> = {
  invalid_document: 'Invalid generated page document.',
  empty_checklist: 'Generated page contains an empty checklist array.',
  sources_shape: 'Generated page sources must be an array.',
  source_count: 'Generated page must contain at least two sources.',
  distinct_sources: 'Generated page must contain at least two distinct sources.',
  provenance: 'Generated page must contain valid data provenance.',
  pipeline_artifact: 'Generated page contains a visible pipeline artifact.',
  source_hash: 'Generated page contains a bare source hash artifact.',
  raw_url: 'Generated page contains a raw URL in visible prose.',
  profile_field_artifact: 'Generated page contains a leaked municipal profile field artifact.',
  schema: 'Invalid generated page schema.',
  identity: 'Generated page identity does not match the writing job.',
  duplicate_heading: 'Generated page contains a duplicate section heading.',
  word_count: 'Generated page word count is outside the configured range.',
  duplicate_signature: 'Generated page duplicates a title and intro signature.',
};

function sanitizeDiagnosticTarget(target: string | undefined): string | undefined {
  if (!target) return undefined;
  if (/^(?:[A-Za-z][A-Za-z0-9_]*)(?:\.(?:[A-Za-z][A-Za-z0-9_]*|\d+))*$/u.test(target)) return target;
  if (/^\d+_outside_\d+-\d+$/u.test(target)) return target;
  return 'document';
}

export class GeneratedPageValidationError extends Error {
  readonly target?: string;

  constructor(readonly code: GeneratedPageValidationCode, target?: string) {
    const safeTarget = sanitizeDiagnosticTarget(target);
    super(`${validationMessages[code]} (${code}${safeTarget ? `:${safeTarget}` : ''})`);
    this.name = 'GeneratedPageValidationError';
    this.target = safeTarget;
  }
}

export function formatGeneratedPageValidationError(error: unknown): string | undefined {
  if (!(error instanceof GeneratedPageValidationError)) return undefined;
  return `${error.code}${error.target ? `:${error.target}` : ''}`;
}

function normalizeSignaturePart(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('fr-CA');
}

export function generatedPageSignature(page: Pick<GeneratedPage, 'title' | 'intro'>): string {
  return `${normalizeSignaturePart(page.title)}\u0000${normalizeSignaturePart(page.intro)}`;
}

export function claimGeneratedPageSignature(page: GeneratedPage, signatures: Set<string>, _jobId: string): void {
  const signature = generatedPageSignature(page);
  if (signatures.has(signature)) {
    throw new GeneratedPageValidationError('duplicate_signature', 'title_intro');
  }
  signatures.add(signature);
}

type VisibleProseField = { path: string; value: string };

function visibleProseFields(candidate: Record<string, unknown>): VisibleProseField[] {
  const sections = Array.isArray(candidate.sections) ? candidate.sections : [];
  const faqs = Array.isArray(candidate.faqs) ? candidate.faqs : [];
  const sources = Array.isArray(candidate.sources) ? candidate.sources : [];
  const fields: Array<{ path: string; value: unknown }> = [
    { path: 'title', value: candidate.title },
    { path: 'description', value: candidate.description },
    { path: 'intro', value: candidate.intro },
    ...sections.flatMap((section, index) => {
      if (typeof section !== 'object' || section === null) return [];
      return [
        { path: `sections.${index}.heading`, value: (section as Record<string, unknown>).heading },
        { path: `sections.${index}.body`, value: (section as Record<string, unknown>).body },
      ];
    }),
    ...faqs.flatMap((faq, index) => {
      if (typeof faq !== 'object' || faq === null) return [];
      return [
        { path: `faqs.${index}.question`, value: (faq as Record<string, unknown>).question },
        { path: `faqs.${index}.answer`, value: (faq as Record<string, unknown>).answer },
      ];
    }),
    ...sources.flatMap((source, index) => {
      if (typeof source !== 'object' || source === null) return [];
      return [{ path: `sources.${index}.label`, value: (source as Record<string, unknown>).label }];
    }),
  ];
  if (
    typeof candidate.dataProvenance === 'object' && candidate.dataProvenance !== null
  ) {
    fields.push({
      path: 'dataProvenance.label',
      value: (candidate.dataProvenance as Record<string, unknown>).label,
    });
  }
  return fields.filter((field): field is VisibleProseField => typeof field.value === 'string');
}

function assertIdentity(page: GeneratedPage, job: WritingJob): void {
  if (page.id !== job.id) throw new GeneratedPageValidationError('identity', 'id');
  if (page.kind !== job.kind) throw new GeneratedPageValidationError('identity', 'kind');
  if (page.service !== job.service) throw new GeneratedPageValidationError('identity', 'service');
  if (page.territory !== job.territory) throw new GeneratedPageValidationError('identity', 'territory');
}

export function validateGeneratedPage(
  candidate: unknown,
  job: WritingJob,
  limits: PageValidationLimits,
): GeneratedPage {
  if (!Number.isInteger(limits.min) || !Number.isInteger(limits.max) || limits.min < 1 || limits.max < limits.min) {
    throw new RangeError('Word count limits must be positive integers with max greater than or equal to min.');
  }

  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    throw new GeneratedPageValidationError('invalid_document');
  }

  const record = candidate as Record<string, unknown>;
  if (Array.isArray(record.checklist) && record.checklist.length === 0) {
    throw new GeneratedPageValidationError('empty_checklist', 'checklist');
  }
  if (!Array.isArray(record.sources)) {
    throw new GeneratedPageValidationError('sources_shape', 'sources');
  }
  if ((job.kind === 'service' || job.kind === 'local') && record.sources.length < 2) {
    throw new GeneratedPageValidationError('source_count', 'sources');
  }
  if (
    job.kind !== 'service' &&
    (typeof record.dataProvenance !== 'object' || record.dataProvenance === null || Array.isArray(record.dataProvenance))
  ) {
    throw new GeneratedPageValidationError('provenance', 'dataProvenance');
  }
  if (job.kind !== 'service') {
    const provenance = record.dataProvenance as Record<string, unknown>;
    if (provenance.label !== DATA_PROVENANCE_LABEL) {
      throw new GeneratedPageValidationError('provenance', 'dataProvenance.label');
    }
    if (provenance.censusYear !== 2021) {
      throw new GeneratedPageValidationError('provenance', 'dataProvenance.censusYear');
    }
  }

  const proseFields = visibleProseFields(record);
  const pipelineArtifact = proseFields.find(({ value }) =>
    /\bsource[_ -]?ids?\s*:/iu.test(value) || /\[\s*(?:\d+\s*)?\]/u.test(value),
  );
  if (pipelineArtifact) {
    throw new GeneratedPageValidationError('pipeline_artifact', pipelineArtifact.path);
  }
  const sourceHash = proseFields.find(({ value }) => /(?:^|[^a-f0-9])[a-f0-9]{32,128}(?=$|[^a-f0-9])/iu.test(value));
  if (sourceHash) {
    throw new GeneratedPageValidationError('source_hash', sourceHash.path);
  }
  const rawUrl = proseFields.find(({ value }) => /\bhttps?:\/\//iu.test(value));
  if (rawUrl) {
    throw new GeneratedPageValidationError('raw_url', rawUrl.path);
  }
  const profileFieldArtifact = proseFields.find(({ value }) =>
    /\b(?:external commuters?|externalCommutePercent|external_commute_percent)\b/iu.test(value),
  );
  if (profileFieldArtifact) {
    throw new GeneratedPageValidationError('profile_field_artifact', profileFieldArtifact.path);
  }

  const parsed = generatedPageSchema.safeParse(candidate);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const issuePath = firstIssue?.path
      .map((segment) => String(segment))
      .join('.');
    const safeRootKey = firstIssue?.code === 'unrecognized_keys' && firstIssue.keys.includes('wordCount')
      ? 'wordCount'
      : undefined;
    throw new GeneratedPageValidationError('schema', issuePath || safeRootKey || 'document');
  }
  const page = parsed.data;
  assertIdentity(page, job);

  if ((job.kind === 'service' || job.kind === 'local') && new Set(page.sources.map(({ url }) => url)).size < 2) {
    throw new GeneratedPageValidationError('distinct_sources', 'sources');
  }

  const headings = new Set<string>();
  for (const [index, { heading }] of page.sections.entries()) {
    const normalized = normalizeSignaturePart(heading);
    if (headings.has(normalized)) {
      throw new GeneratedPageValidationError('duplicate_heading', `sections.${index}.heading`);
    }
    headings.add(normalized);
  }

  if (page.wordCount < limits.min || page.wordCount > limits.max) {
    throw new GeneratedPageValidationError(
      'word_count',
      `${page.wordCount}_outside_${limits.min}-${limits.max}`,
    );
  }

  if (limits.signatures) claimGeneratedPageSignature(page, limits.signatures, job.id);

  return page;
}
