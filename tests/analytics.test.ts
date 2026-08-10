import { afterEach, describe, expect, it, vi } from 'vitest';

type TrackCtaClick = (context: {
  service: string;
  territory?: string;
  pageType: string;
}) => void;

async function loadTrackCtaClick(): Promise<TrackCtaClick> {
  const moduleUrl = new URL('../src/domain/analytics.ts', import.meta.url).href;
  const analytics = await import(moduleUrl).catch(() => ({ trackCtaClick: undefined }));

  expect(analytics.trackCtaClick).toBeTypeOf('function');
  return analytics.trackCtaClick as TrackCtaClick;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('trackCtaClick', () => {
  it('does nothing when no analytics identifier is configured', async () => {
    vi.stubEnv('PUBLIC_ANALYTICS_ID', '');
    const dispatchEvent = vi.fn();
    vi.stubGlobal('dispatchEvent', dispatchEvent);

    const trackCtaClick = await loadTrackCtaClick();
    trackCtaClick({ service: 'toiture', territory: 'montreal', pageType: 'local-service' });

    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it('emits one vendor-neutral browser event with normalized CTA context', async () => {
    vi.stubEnv('PUBLIC_ANALYTICS_ID', 'maiselio-production');
    const dispatchEvent = vi.fn();
    vi.stubGlobal('dispatchEvent', dispatchEvent);

    const trackCtaClick = await loadTrackCtaClick();
    trackCtaClick({ service: 'toiture', territory: 'montreal', pageType: 'local-service' });

    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    const event = dispatchEvent.mock.calls[0][0] as CustomEvent;
    expect(event.type).toBe('maiselio:analytics');
    expect(event.detail).toEqual({
      analyticsId: 'maiselio-production',
      event: 'cta_click',
      service: 'toiture',
      territory: 'montreal',
      pageType: 'local-service',
    });
  });
});
