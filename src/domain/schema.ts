import { z } from 'zod';

const slugSchema = z.string().regex(/^[a-z0-9-]+$/);

export const sectionSchema = z
  .object({
    heading: z.string().min(2),
    body: z.string().min(80),
  })
  .strict();

export const sourceSchema = z
  .object({
    label: z.string().min(2),
    url: z.url(),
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
    partnerUrl: z.url(),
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

export type Service = z.infer<typeof serviceSchema>;
export type Territory = z.infer<typeof territorySchema>;
export type LocalPage = z.infer<typeof localPageSchema>;
