import type { Service } from './schema';

export function buildPartnerUrl(service: Service): URL {
  const target = new URL(service.partnerUrl);
  target.searchParams.set('utm_source', 'jb01');
  target.searchParams.set('utm_campaign', 'jb');
  return target;
}
