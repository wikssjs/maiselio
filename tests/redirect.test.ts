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
});

describe('GET /soumission/[service]', () => {
  it('redirects a known service to its partner URL', async () => {
    const response = await GET({ params: { service: 'toiture' } } as never);

    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe(
      'https://partenaires.maiselio.ca/toiture?utm_campaign=jb',
    );
  });

  it('returns 404 for an unknown service', async () => {
    const response = await GET({ params: { service: 'inconnu' } } as never);

    expect(response.status).toBe(404);
  });
});
