import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getServices } from '../src/domain/content';
import { buildPartnerUrl } from '../src/domain/redirect';
import { GET } from '../src/pages/soumission/[service]';

describe('buildPartnerUrl', () => {
  it('preserves partner query parameters while forcing the opaque source and jb campaign', () => {
    const service = {
      ...getServices()[0],
      partnerUrl: 'https://example.test/form?slug=toiture&utm_source=infolettre&utm_campaign=old',
    };

    const url = buildPartnerUrl(service);

    expect(url.toString()).toBe(
      'https://example.test/form?slug=toiture&utm_source=jb01&utm_campaign=jb',
    );
  });

  it('preserves hash fragments while adding the campaign', () => {
    const service = {
      ...getServices()[0],
      partnerUrl: 'https://example.test/form?slug=accueil#p-0',
    };

    expect(buildPartnerUrl(service).toString()).toBe(
      'https://example.test/form?slug=accueil&utm_source=jb01&utm_campaign=jb#p-0',
    );
  });
});

describe('GET /soumission/[service]', () => {
  it('redirects every known service to its configured partner URL', async () => {
    for (const service of getServices()) {
      const response = await GET({ params: { service: service.slug } } as never);

      expect(response.status).toBe(302);
      expect(response.headers.get('Location')).toBe(buildPartnerUrl(service).toString());
      expect(new URL(response.headers.get('Location')!).hostname).toBe('soumissionrenovation.ca');
    }
  });

  it('returns 404 for an unknown service', async () => {
    const response = await GET({ params: { service: 'inconnu' } } as never);

    expect(response.status).toBe(404);
  });
});

describe('Cloudflare Pages redirects', () => {
  it('publishes one exact 302 redirect for every configured service', () => {
    const rules = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8')
      .trim()
      .split(/\r?\n/u);
    const services = getServices();

    expect(rules).toHaveLength(services.length);
    expect(rules).toEqual(
      services.map(
        (service) => `/soumission/${service.slug}/ ${buildPartnerUrl(service).toString()} 302`,
      ),
    );
  });
});
