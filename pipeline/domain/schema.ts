import { z } from 'zod';

const slugSchema = z.string().regex(/^[a-z0-9-]+$/);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const deepSourceUrlSchema = z
  .url()
  .refine(
    (sourceUrl) => URL.canParse(sourceUrl) && new URL(sourceUrl).pathname !== '/',
    'Source URL must link to a deep page.',
  );

const approvedSourceUrlSchema = deepSourceUrlSchema.refine(
  (sourceUrl) => new URL(sourceUrl).protocol === 'https:',
  'Approved source URL must use HTTPS.',
);

export const approvedSourceSchema = z
  .object({
    url: approvedSourceUrlSchema,
    label: z.string().min(2),
    scope: z.string().min(2),
    publishedAt: dateSchema.nullable(),
    allowedClaims: z.array(z.string().min(20)).min(1),
    limits: z.array(z.string().min(10)).min(1),
  })
  .strict();

export const factSchema = z
  .object({
    statement: z.string().min(20),
    sourceLabel: z.string().min(2),
    sourceUrl: deepSourceUrlSchema,
    publishedAt: dateSchema.nullable(),
    consultedAt: dateSchema,
    scope: z.string().min(2),
  })
  .strict();

export const dossierSchema = z
  .object({
    id: z.string().min(2),
    kind: z.enum(['service', 'region', 'city']),
    slug: slugSchema,
    facts: z.array(factSchema).min(4),
  })
  .strict();

const nullableNonNegativeNumber = z.number().nonnegative().nullable();

export const municipalProfileSchema = z
  .object({
    slug: slugSchema,
    name: z.string().min(1),
    kind: z.enum(['city', 'region']),
    censusYear: z.literal(2021),
    population: z.number().int().nonnegative().nullable(),
    densityPerKm2: nullableNonNegativeNumber,
    areaKm2: nullableNonNegativeNumber,
    ownerHouseholds: z.number().int().nonnegative().nullable(),
    ownerHouseholdPercent: nullableNonNegativeNumber,
    singleDetachedPercent: nullableNonNegativeNumber,
    pre1981HousingPercent: nullableNonNegativeNumber,
    medianHouseholdIncome: z.number().int().nonnegative().nullable(),
    medianDwellingValue: z.number().int().nonnegative().nullable(),
    externalCommutePercent: nullableNonNegativeNumber,
    provenanceLabel: z.string().min(2),
  })
  .strict();

export const manifestEntrySchema = z
  .object({
    status: z.enum(['pending', 'completed', 'failed']),
    updatedAt: z.string().datetime(),
    error: z.string().optional(),
  })
  .strict();

export const manifestSchema = z.record(z.string(), manifestEntrySchema);

export const generatedSectionSchema = z
  .object({
    heading: z.string().min(2),
    body: z.string().min(20),
  })
  .strict();

export const faqSchema = z
  .object({
    question: z.string().min(5),
    answer: z.string().min(20),
  })
  .strict();

export const pageSourceSchema = z
  .object({
    label: z.string().min(2),
    url: z.url(),
    consultedAt: dateSchema,
  })
  .strict();

export const DATA_PROVENANCE_LABEL = 'Statistics Canada Census 2021' as const;

export const dataProvenanceSchema = z
  .object({
    label: z.literal(DATA_PROVENANCE_LABEL),
    censusYear: z.literal(2021),
  })
  .strict();

const generatedPageFields = {
  id: z.string().min(2),
  title: z.string().min(10),
  description: z.string().min(20),
  intro: z.string().min(20),
  sections: z.array(generatedSectionSchema).min(4),
  faqs: z.array(faqSchema).min(3),
  sources: z.array(pageSourceSchema),
};

const generatedPageInputSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...generatedPageFields,
      kind: z.literal('service'),
      service: slugSchema,
      territory: z.null(),
      dataProvenance: z.never().optional(),
    })
    .strict(),
  z
    .object({
      ...generatedPageFields,
      kind: z.literal('region'),
      service: z.null(),
      territory: slugSchema,
      dataProvenance: dataProvenanceSchema,
    })
    .strict(),
  z
    .object({
      ...generatedPageFields,
      kind: z.literal('city'),
      service: z.null(),
      territory: slugSchema,
      dataProvenance: dataProvenanceSchema,
    })
    .strict(),
  z
    .object({
      ...generatedPageFields,
      kind: z.literal('local'),
      service: slugSchema,
      territory: slugSchema,
      dataProvenance: dataProvenanceSchema,
    })
    .strict(),
]);

type GeneratedPageWordCountInput = {
  intro: string;
  sections: readonly { heading: string; body: string }[];
  faqs: readonly { question: string; answer: string }[];
};

export function calculateGeneratedPageWordCount(page: GeneratedPageWordCountInput): number {
  const prose = [
    page.intro,
    ...page.sections.flatMap((section) => [section.heading, section.body]),
    ...page.faqs.flatMap((faq) => [faq.question, faq.answer]),
  ]
    .join(' ')
    .trim();

  return prose === '' ? 0 : prose.split(/\s+/u).length;
}

export const generatedPageSchema = generatedPageInputSchema.transform((page) => ({
  ...page,
  wordCount: calculateGeneratedPageWordCount(page),
}));

const wordRangeSchema = z
  .object({
    min: z.number().int().positive(),
    max: z.number().int().positive(),
  })
  .strict()
  .refine((range) => range.max >= range.min, 'Maximum word count must be at least the minimum.');

export const generationConfigSchema = z
  .object({
    perplexityConcurrency: z.number().int().positive(),
    perplexityTimeoutMs: z.number().int().positive(),
    openaiConcurrency: z.number().int().positive(),
    models: z
      .object({
        perplexity: z.object({ environment: z.string().min(1), default: z.string().min(1) }).strict(),
        openai: z.object({ environment: z.string().min(1), default: z.string().min(1) }).strict(),
      })
      .strict(),
    wordRanges: z
      .object({
        service: wordRangeSchema,
        region: wordRangeSchema,
        city: wordRangeSchema,
        local: wordRangeSchema,
      })
      .strict(),
  })
  .strict();

export const researchPolicySchema = z
  .object({
    factBudget: z
      .object({
        min: z.number().int().min(4),
        max: z.number().int().min(4),
      })
      .strict()
      .refine(({ min, max }) => max >= min, 'Maximum fact count must be at least the minimum.'),
    approvedSources: z.array(approvedSourceSchema).min(1),
    allowedTopics: z.array(z.string().min(10)).min(1),
    excludedTopics: z.array(z.string().min(10)).min(1),
    municipalScopePolicy: z.string().min(20),
    aidPolicy: z.string().min(20),
    currentCodePolicy: z.string().min(20),
  })
  .strict()
  .superRefine(({ approvedSources }, context) => {
    const seen = new Set<string>();
    approvedSources.forEach(({ url }, index) => {
      if (seen.has(url)) {
        context.addIssue({
          code: 'custom',
          path: ['approvedSources', index, 'url'],
          message: 'Approved source URLs must be unique within a research policy.',
        });
      }
      seen.add(url);
    });
  });

export const researchJobSchema = z
  .object({
    id: z.string().min(2),
    kind: z.enum(['service', 'region', 'city']),
    slug: slugSchema,
    researchPolicy: researchPolicySchema.optional(),
  })
  .strict();

const writingJobFields = {
  id: z.string().min(2),
  wordRange: wordRangeSchema,
};

export const writingJobSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...writingJobFields,
      kind: z.literal('service'),
      service: slugSchema,
      territory: z.null(),
    })
    .strict(),
  z
    .object({
      ...writingJobFields,
      kind: z.literal('region'),
      service: z.null(),
      territory: slugSchema,
    })
    .strict(),
  z
    .object({
      ...writingJobFields,
      kind: z.literal('city'),
      service: z.null(),
      territory: slugSchema,
    })
    .strict(),
  z
    .object({
      ...writingJobFields,
      kind: z.literal('local'),
      service: slugSchema,
      territory: slugSchema,
    })
    .strict(),
]);

export type Fact = z.infer<typeof factSchema>;
export type Dossier = z.infer<typeof dossierSchema>;
export type MunicipalProfile = z.infer<typeof municipalProfileSchema>;
export type DataProvenance = z.infer<typeof dataProvenanceSchema>;
export type GeneratedPageInput = z.input<typeof generatedPageSchema>;
export type GeneratedPage = z.output<typeof generatedPageSchema>;
export type Manifest = z.infer<typeof manifestSchema>;
export type GenerationConfig = z.infer<typeof generationConfigSchema>;
export type ApprovedSource = z.infer<typeof approvedSourceSchema>;
export type ResearchPolicy = z.infer<typeof researchPolicySchema>;
export type ResearchJob = z.infer<typeof researchJobSchema>;
export type WritingJob = z.infer<typeof writingJobSchema>;
export type WritingContext = {
  dossiers: readonly Dossier[];
  municipalProfile?: MunicipalProfile;
};
