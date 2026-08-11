import { describe, expect, it } from 'vitest';
import { getServices } from '../src/domain/content';
import { buildPartnerUrl } from '../src/domain/redirect';
import { GET } from '../src/pages/soumission/[service]';

describe('buildPartnerUrl', () => {
  it('preserves partner query parameters while forcing the jb campaign', () => {
    const service = {
      ...getServices()[0],
      partnerUrl: 'https://example.test/form?slug=toiture&utm_source=infolettre&utm_campaign=old',
    };

    const url = buildPartnerUrl(service);

    expect(url.toString()).toBe(
      'https://example.test/form?slug=toiture&utm_source=infolettre&utm_campaign=jb',
    );
  });

  it('preserves hash fragments while adding the campaign', () => {
    const service = {
      ...getServices()[0],
      partnerUrl: 'https://example.test/form?slug=accueil#p-0',
    };

    expect(buildPartnerUrl(service).toString()).toBe(
      'https://example.test/form?slug=accueil&utm_campaign=jb#p-0',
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
