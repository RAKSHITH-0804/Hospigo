/** The Pharmacy page opens on the tab named in the address (?tab=medicines), so a Back link returns to the tab a person came from. */
export const PHARMACY_TAB_PARAM = 'tab';

/** The Medicines list, at the box that sets GST for several medicines at once (Pharmacy Admin). */
export const MISSING_GST_HREF = '/app/pharmacy?tab=medicines#missing-gst';

export const pharmacyTabHref = (tab: string): string =>
  `/app/pharmacy?${PHARMACY_TAB_PARAM}=${encodeURIComponent(tab)}`;
