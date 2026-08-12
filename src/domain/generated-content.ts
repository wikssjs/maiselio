import type { GeneratedPage } from '../../pipeline/domain/schema';
import { persistedGeneratedPageSchema } from './schema';

type GeneratedServicePage = Extract<GeneratedPage, { kind: 'service' }>;
type GeneratedRegionPage = Extract<GeneratedPage, { kind: 'region' }>;
type GeneratedCityPage = Extract<GeneratedPage, { kind: 'city' }>;
type GeneratedLocalPage = Extract<GeneratedPage, { kind: 'local' }>;

export interface GeneratedContentRepository {
  getGeneratedService(slug: string): GeneratedServicePage | undefined;
  getGeneratedRegion(slug: string): GeneratedRegionPage | undefined;
  getGeneratedCity(slug: string): GeneratedCityPage | undefined;
  getGeneratedLocalPage(service: string, territory: string): GeneratedLocalPage | undefined;
  getGeneratedLocalPages(): readonly GeneratedLocalPage[];
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function outputPath(path: string): string {
  const normalized = path.replaceAll('\\', '/');
  const marker = '/pipeline/generated/';
  const markerIndex = normalized.lastIndexOf(marker);
  if (markerIndex < 0) throw new Error(`Generated content path is outside pipeline/generated: "${path}".`);
  return normalized.slice(markerIndex + marker.length);
}

function assertPageIdentity(path: string, page: GeneratedPage): void {
  const relativePath = outputPath(path);
  const serviceMatch = /^services\/([a-z0-9-]+)\.json$/u.exec(relativePath);
  const regionMatch = /^regions\/([a-z0-9-]+)\.json$/u.exec(relativePath);
  const cityMatch = /^cities\/([a-z0-9-]+)\.json$/u.exec(relativePath);
  const localMatch = /^local-pages\/([a-z0-9-]+)--([a-z0-9-]+)\.json$/u.exec(relativePath);

  const valid =
    (serviceMatch &&
      page.kind === 'service' &&
      page.id === `service:${serviceMatch[1]}` &&
      page.service === serviceMatch[1]) ||
    (regionMatch &&
      page.kind === 'region' &&
      page.id === `region:${regionMatch[1]}` &&
      page.territory === regionMatch[1]) ||
    (cityMatch &&
      page.kind === 'city' &&
      page.id === `city:${cityMatch[1]}` &&
      page.territory === cityMatch[1]) ||
    (localMatch &&
      page.kind === 'local' &&
      page.id === `local:${localMatch[1]}:${localMatch[2]}` &&
      page.service === localMatch[1] &&
      page.territory === localMatch[2]);

  if (!valid) throw new Error(`Generated content identity does not match output path "${relativePath}".`);
}

export function createGeneratedContentRepository(documents: Readonly<Record<string, unknown>>): GeneratedContentRepository {
  const services = new Map<string, GeneratedServicePage>();
  const regions = new Map<string, GeneratedRegionPage>();
  const cities = new Map<string, GeneratedCityPage>();
  const localPages = new Map<string, GeneratedLocalPage>();

  for (const [path, candidate] of Object.entries(documents)) {
    const page = deepFreeze(persistedGeneratedPageSchema.parse(candidate));
    assertPageIdentity(path, page);

    if (page.kind === 'service') services.set(page.service, page);
    else if (page.kind === 'region') regions.set(page.territory, page);
    else if (page.kind === 'city') cities.set(page.territory, page);
    else localPages.set(`${page.service}:${page.territory}`, page);
  }

  return Object.freeze({
    getGeneratedService: (slug: string) => services.get(slug),
    getGeneratedRegion: (slug: string) => regions.get(slug),
    getGeneratedCity: (slug: string) => cities.get(slug),
    getGeneratedLocalPage: (service: string, territory: string) => localPages.get(`${service}:${territory}`),
    getGeneratedLocalPages: () => [...localPages.values()],
  });
}

const generatedDocuments = import.meta.glob('../../pipeline/generated/**/*.json', {
  eager: true,
  import: 'default',
});

const generatedContent = createGeneratedContentRepository(generatedDocuments);

export const getGeneratedService = generatedContent.getGeneratedService;
export const getGeneratedRegion = generatedContent.getGeneratedRegion;
export const getGeneratedCity = generatedContent.getGeneratedCity;
export const getGeneratedLocalPage = generatedContent.getGeneratedLocalPage;
export const getGeneratedLocalPages = generatedContent.getGeneratedLocalPages;
