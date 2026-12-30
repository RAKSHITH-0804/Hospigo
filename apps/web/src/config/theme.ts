/**
 * Light and dark theme settings. The stored value is only the word "light" or "dark" (a screen
 * preference, nothing about a person or a patient); with none stored the device setting applies.
 */
export const themeConfig = {
  storageKey: 'hospigo.theme',
  /** Set on <html>; the dark tokens in app/tokens.css select on it. */
  attribute: 'data-theme',
  darkQuery: '(prefers-color-scheme: dark)',
} as const;

export type Theme = 'light' | 'dark';
