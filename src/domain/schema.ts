import { z } from 'zod';
import {
  generatedPageSchema,
  researchPolicySchema,
  type GeneratedPage,
} from '../../pipeline/domain/schema';

const slugSchema = z.string().regex(/^[a-z0-9-]+$/);
const httpsUrlSchema = z.url().refine((value) => new URL(value).protocol === 'https:', {
  message: 'Source URL must use HTTPS.',
});

export const sectionSchema = z
  .object({
    heading: z.string().min(2),
    body: z.string().min(80),
  })
  .strict();

export const sourceSchema = z
  .object({
    label: z.string().min(2),
    url: httpsUrlSchema,
  })
  .strict();

export const localSourceSchema = sourceSchema
  .extend({
    consultedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();

export const serviceSchema = z
  .object({
    slug: slugSchema,
    name: z.string().min(2),
    category: z.string().min(2),
    summary: z.string().min(40),
    partnerUrl: httpsUrlSchema,
    synonyms: z.array(z.string().min(2)).min(1),
    legacyDomains: z.array(z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/)).min(1),
    researchPolicy: researchPolicySchema.optional(),
    sections: z.array(sectionSchema).min(3),
    sources: z.array(sourceSchema).default([]),
  })
  .strict();

export const territorySchema = z
  .object({
    slug: slugSchema,
    name: z.string().min(2),
    kind: z.enum(['region', 'city']),
  })
  .strict();

export const localPageSchema = z
  .object({
    service: slugSchema,
    territory: slugSchema,
    title: z.string().min(10),
    intro: z.string().min(80),
    sections: z.array(sectionSchema).min(3),
    sourceUrls: z.array(localSourceSchema).min(2),
  })
  .strict();

const persistedGeneratedPageFieldsSchema = z.looseObject({
  wordCount: z.number().int().nonnegative(),
});

export const persistedGeneratedPageSchema = persistedGeneratedPageFieldsSchema.transform(
  (candidate, context): GeneratedPage => {
    const { wordCount, ...input } = candidate;
    const parsed = generatedPageSchema.safeParse(input);

    if (!parsed.success) {
      context.addIssue({
        code: 'custom',
        message: `Invalid generated page: ${parsed.error.issues.map(({ message }) => message).join('; ')}`,
      });
      return z.NEVER;
    }

    for (const [index, source] of parsed.data.sources.entries()) {
      if (!httpsUrlSchema.safeParse(source.url).success) {
        context.addIssue({
          code: 'custom',
          path: ['sources', index, 'url'],
          message: 'Generated source URL must use HTTPS.',
        });
        return z.NEVER;
      }
    }

    if (parsed.data.wordCount !== wordCount) {
      context.addIssue({
        code: 'custom',
        path: ['wordCount'],
        message: 'Generated page word count does not match its visible content.',
      });
      return z.NEVER;
    }

    return parsed.data;
  },
);

export type Service = z.infer<typeof serviceSchema>;
export type Territory = z.infer<typeof territorySchema>;
export type LocalPage = z.infer<typeof localPageSchema>;
export type PersistedGeneratedPage = z.infer<typeof persistedGeneratedPageSchema>;
