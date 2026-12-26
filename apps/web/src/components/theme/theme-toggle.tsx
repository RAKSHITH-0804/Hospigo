'use client';

import { Moon, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { staffCopy } from '@/config/staff-copy';
import type { Theme } from '@/config/theme';
import { chooseTheme, currentTheme, subscribeTheme } from '@/lib/theme/theme';

/** The server cannot know the choice of this device, so it renders the light button. */
const serverTheme = (): Theme => 'light';

/** One switch between light and dark. Its name says what pressing it does. */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, serverTheme);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? staffCopy.theme.toDark : staffCopy.theme.toLight;
  const Icon = next === 'dark' ? Moon : Sun;

  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={label}
      title={label}
      onClick={() => chooseTheme(next)}
    >
      <Icon aria-hidden="true" className="theme-toggle-icon" />
    </button>
  );
}
