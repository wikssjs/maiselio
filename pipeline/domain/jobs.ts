import services from '../config/services.json';
import territories from '../config/territories.json';
import {
  generationConfigSchema,
  researchJobSchema,
  type GenerationConfig,
  type ResearchJob,
  type WritingJob,
  writingJobSchema,
} from './schema';

type LocalPageInput = {
  service: string;
  territory: string;
};

function getConfig(config: unknown): GenerationConfig {
  return generationConfigSchema.parse(config);
}

export function buildResearchJobs(config: unknown): ResearchJob[] {
  getConfig(config);

  return [
    ...services.map((slug) => ({ id: `service:${slug}`, kind: 'service' as const, slug })),
    ...territories.regions.map((slug) => ({ id: `region:${slug}`, kind: 'region' as const, slug })),
    ...territories.cities.map((slug) => ({ id: `city:${slug}`, kind: 'city' as const, slug })),
  ].map((job) => researchJobSchema.parse(job));
}

export function buildWritingJobs(config: unknown, localPages: readonly LocalPageInput[]): WritingJob[] {
  const { wordRanges } = getConfig(config);

  return [
    ...services.map((service) => ({
      id: `service:${service}`,
      kind: 'service' as const,
      service,
      territory: null,
      wordRange: wordRanges.service,
    })),
    ...territories.regions.map((territory) => ({
      id: `region:${territory}`,
      kind: 'region' as const,
      service: null,
      territory,
      wordRange: wordRanges.region,
    })),
    ...territories.cities.map((territory) => ({
      id: `city:${territory}`,
      kind: 'city' as const,
      service: null,
      territory,
      wordRange: wordRanges.city,
    })),
    ...localPages.map(({ service, territory }) => ({
      id: `local:${service}:${territory}`,
      kind: 'local' as const,
      service,
      territory,
      wordRange: wordRanges.local,
    })),
  ].map((job) => writingJobSchema.parse(job));
}
