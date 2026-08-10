import type { APIRoute } from 'astro';
import { getService } from '../../domain/content';
import { buildPartnerUrl } from '../../domain/redirect';

export const prerender = false;

export const GET: APIRoute = ({ params }) => {
  const service = getService(params.service ?? '');

  if (!service) {
    return new Response(null, { status: 404 });
  }

  return Response.redirect(buildPartnerUrl(service), 302);
};
