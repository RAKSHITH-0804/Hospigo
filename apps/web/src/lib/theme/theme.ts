import { themeConfig, type Theme } from '@/config/theme';

/**
 * The script of the root layout. It runs before the first paint, so a dark screen never flashes
 * light: the stored choice, else the device setting, goes on <html>. It also keeps the page in step
 * with a choice made in another tab, and with the device while nothing is stored. It is a plain
 * string because it must run before any bundle.
 */
export function themeInitScript(): string {
  const { storageKey, attribute, darkQuery } = themeConfig;
  return `(function () {
  var key = ${JSON.stringify(storageKey)};
  var media = window.matchMedia ? window.matchMedia(${JSON.stringify(darkQuery)}) : null;
  function stored() {
    try {
      var value = window.localStorage.getItem(key);
      return value === 'light' || value === 'dark' ? value : null;
    } catch (error) {
      return null;
    }
  }
  function apply() {
    var theme = stored() || (media && media.matches ? 'dark' : 'light');
    document.documentElement.setAttribute(${JSON.stringify(attribute)}, theme);
  }
  apply();
  window.addEventListener('storage', function (event) {
    if (event.key === null || event.key === key) apply();
  });
  if (media && media.addEventListener) {
    media.addEventListener('change', function () {
      if (!stored()) apply();
    });
  }
})();`;
}

/** The theme on the page now. */
export function currentTheme(): Theme {
  return document.documentElement.getAttribute(themeConfig.attribute) === 'dark' ? 'dark' : 'light';
}

/** Shows the theme at once and remembers it on this device. */
export function chooseTheme(theme: Theme): void {
  document.documentElement.setAttribute(themeConfig.attribute, theme);
  try {
    window.localStorage.setItem(themeConfig.storageKey, theme);
  } catch {
    // Private mode or a full store: the choice then lasts until the page is loaded again.
  }
}

/** Calls back whenever the theme on <html> changes (this tab's switch, another tab or the device). */
export function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [themeConfig.attribute],
  });
  return () => observer.disconnect();
}
