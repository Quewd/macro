/**
 * Quewd's own ad and analytics tracking IDs, set at build time. An unset ID
 * keeps that provider off: nothing loads and nothing is sent.
 */
function configured(value: string | undefined): string | undefined {
  const id = value?.trim();
  return id ? id : undefined;
}

/** GA4 measurement ID (`G-...`). */
export const GA_ID = configured(import.meta.env.VITE_GA_ID);
/** Google Tag Manager container (`GTM-...`). */
export const GTM_ID = configured(import.meta.env.VITE_GTM_ID);
/** Google Ads account (`AW-...`). */
export const GOOGLE_ADS_ID = configured(import.meta.env.VITE_GOOGLE_ADS_ID);

/** Meta Pixel ID. */
export const META_PIXEL_ID = configured(import.meta.env.VITE_META_PIXEL_ID);

/** Whether the gtag snippet (GA or Ads) is loaded. */
export const gtagConfigured = (): boolean =>
  GA_ID !== undefined || GOOGLE_ADS_ID !== undefined;
