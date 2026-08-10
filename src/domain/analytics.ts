export interface CtaClickContext {
  service: string;
  territory?: string;
  pageType: string;
}

interface AnalyticsEventDetail extends CtaClickContext {
  analyticsId: string;
  event: 'cta_click';
}

/**
 * Emits a vendor-neutral browser event for an optional analytics adapter.
 * Without a public identifier, this function deliberately has no side effect.
 */
export function trackCtaClick(context: CtaClickContext): void {
  const analyticsId = import.meta.env.PUBLIC_ANALYTICS_ID?.trim();

  if (!analyticsId || typeof globalThis.dispatchEvent !== 'function') {
    return;
  }

  const detail: AnalyticsEventDetail = {
    analyticsId,
    event: 'cta_click',
    service: context.service,
    pageType: context.pageType,
    ...(context.territory ? { territory: context.territory } : {}),
  };

  globalThis.dispatchEvent(new CustomEvent<AnalyticsEventDetail>('maiselio:analytics', { detail }));
}
