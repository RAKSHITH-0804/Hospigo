'use client';

import { Moon, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { staffCopy } from '@/config/staff-copy';
import type { Theme } from '@/config/theme';
import { chooseTheme, currentTheme, subscribeTheme } from '@/lib/theme/theme';
import { cn } from '@/lib/utils';

/** The server cannot know the choice of this device, so it renders the light button. */
const serverTheme = (): Theme => 'light';

/** One switch between light and dark, drawn as sun | moon with the theme in use lifted. */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, serverTheme);
  const dark = theme === 'dark';
  const next: Theme = dark ? 'light' : 'dark';

  return (
    <button
      type="button"
      className="theme-toggle"
      role="switch"
      aria-checked={dark}
      aria-label={staffCopy.theme.darkMode}
      title={dark ? staffCopy.theme.toLight : staffCopy.theme.toDark}
      onClick={() => chooseTheme(next)}
    >
      <span className="theme-toggle-track" aria-hidden="true">
        <span className={cn('theme-toggle-side', !dark && 'is-on')}>
          <Sun className="theme-toggle-icon" />
        </span>
        <span className={cn('theme-toggle-side', dark && 'is-on')}>
          <Moon className="theme-toggle-icon" />
        </span>
      </span>
    </button>
  );
}
