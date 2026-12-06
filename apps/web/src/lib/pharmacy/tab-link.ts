/** The Pharmacy page opens on the tab named in the address (?tab=medicines), so a Back link returns to the tab a person came from. */
export const PHARMACY_TAB_PARAM = 'tab';

export const pharmacyTabHref = (tab: string): string =>
  `/app/pharmacy?${PHARMACY_TAB_PARAM}=${encodeURIComponent(tab)}`;
