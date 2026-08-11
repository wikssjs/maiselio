import { generatedPageSchema, type GeneratedPage, type WritingJob } from './schema';

export type PageValidationLimits = {
  min: number;
  max: number;
  signatures?: Set<string>;
};

function normalizeSignaturePart(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('fr-CA');
}

export function generatedPageSignature(page: Pick<GeneratedPage, 'title' | 'intro'>): string {
  return `${normalizeSignaturePart(page.title)}\u0000${normalizeSignaturePart(page.intro)}`;
}

export function claimGeneratedPageSignature(page: GeneratedPage, signatures: Set<string>, jobId: string): void {
  const signature = generatedPageSignature(page);
  if (signatures.has(signature)) {
    throw new Error(`Duplicate title and intro signature in writing batch for job "${jobId}".`);
  }
  signatures.add(signature);
}

function visibleProse(candidate: Record<string, unknown>): string {
  const sections = Array.isArray(candidate.sections) ? candidate.sections : [];
  const faqs = Array.isArray(candidate.faqs) ? candidate.faqs : [];
  const sources = Array.isArray(candidate.sources) ? candidate.sources : [];
  const dataProvenance =
    typeof candidate.dataProvenance === 'object' && candidate.dataProvenance !== null
      ? [(candidate.dataProvenance as Record<string, unknown>).label]
      : [];

  return [
    candidate.title,
    candidate.description,
    candidate.intro,
    ...sections.flatMap((section) => {
      if (typeof section !== 'object' || section === null) return [];
      return [(section as Record<string, unknown>).heading, (section as Record<string, unknown>).body];
    }),
    ...faqs.flatMap((faq) => {
      if (typeof faq !== 'object' || faq === null) return [];
      return [(faq as Record<string, unknown>).question, (faq as Record<string, unknown>).answer];
    }),
    ...sources.flatMap((source) => {
      if (typeof source !== 'object' || source === null) return [];
      return [(source as Record<string, unknown>).label];
    }),
    ...dataProvenance,
  ]
    .filter((value): value is string => typeof value === 'string')
    .join('\n');
}

function assertIdentity(page: GeneratedPage, job: WritingJob): void {
  if (page.id !== job.id) throw new Error(`Generated page ID does not match writing job "${job.id}".`);
  if (page.kind !== job.kind) throw new Error(`Generated page kind does not match writing job "${job.id}".`);
  if (page.service !== job.service) throw new Error(`Generated page service does not match writing job "${job.id}".`);
  if (page.territory !== job.territory) {
    throw new Error(`Generated page territory does not match writing job "${job.id}".`);
  }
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
    throw new Error('Invalid generated page document.');
  }

  const record = candidate as Record<string, unknown>;
  if (Array.isArray(record.checklist) && record.checklist.length === 0) {
    throw new Error('Generated page contains an empty checklist array.');
  }
  if (!Array.isArray(record.sources)) {
    throw new Error('Generated page sources must be an array.');
  }
  if ((job.kind === 'service' || job.kind === 'local') && record.sources.length < 2) {
    throw new Error(`Generated ${job.kind} page must contain at least two sources.`);
  }
  if (
    job.kind !== 'service' &&
    (typeof record.dataProvenance !== 'object' || record.dataProvenance === null || Array.isArray(record.dataProvenance))
  ) {
    throw new Error(`Generated ${job.kind} page must contain data provenance.`);
  }

  const prose = visibleProse(record);
  if (/\bsource[_ -]?ids?\s*:/iu.test(prose) || /\[\s*\]/u.test(prose)) {
    throw new Error('Generated page contains a visible pipeline artifact.');
  }
  if (/(?:^|[^a-f0-9])[a-f0-9]{32,128}(?=$|[^a-f0-9])/iu.test(prose)) {
    throw new Error('Generated page contains a bare source hash artifact.');
  }
  if (/\bhttps?:\/\//iu.test(prose)) {
    throw new Error('Generated page contains a raw URL in visible prose.');
  }
  if (/\b(?:external commuters?|externalCommutePercent|external_commute_percent)\b/iu.test(prose)) {
    throw new Error('Generated page contains a leaked municipal profile field artifact.');
  }

  const parsed = generatedPageSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new Error(`Invalid generated page: ${parsed.error.issues.map(({ message }) => message).join('; ')}`);
  }
  const page = parsed.data;
  assertIdentity(page, job);

  if ((job.kind === 'service' || job.kind === 'local') && new Set(page.sources.map(({ url }) => url)).size < 2) {
    throw new Error(`Generated page "${job.id}" must contain at least two distinct sources.`);
  }

  const headings = new Set<string>();
  for (const { heading } of page.sections) {
    const normalized = normalizeSignaturePart(heading);
    if (headings.has(normalized)) throw new Error(`Duplicate section heading in generated page "${job.id}".`);
    headings.add(normalized);
  }

  if (page.wordCount < limits.min || page.wordCount > limits.max) {
    throw new Error(
      `Generated page word count ${page.wordCount} is outside ${limits.min}-${limits.max} for job "${job.id}".`,
    );
  }

  if (limits.signatures) claimGeneratedPageSignature(page, limits.signatures, job.id);

  return page;
}
