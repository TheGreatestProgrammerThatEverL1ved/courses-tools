export type ThemePreference = 'system' | 'light' | 'dark';
export const themeStorageKey = 'neural-network-lab.theme';

// Початкове значення виставляє синхронний head-script із vite.config.ts.
// DOM зберігає вибір і між unmount/mount; document store тут не використовується.
export function getThemePreference(): ThemePreference {
  const value = document.documentElement.dataset.theme;
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function setThemePreference(preference: ThemePreference): void {
  document.documentElement.dataset.theme = preference;
  try { localStorage.setItem(themeStorageKey, preference); }
  catch { /* Вибір діє в поточній сторінці навіть без дозволу на збереження. */ }
}
