import { useState } from 'react';
import { getThemePreference, setThemePreference } from './theme.ts';
import type { ThemePreference } from './theme.ts';

export function ThemeControl() {
  const [preference, setPreference] = useState(getThemePreference);
  return <label className="theme-control">
    <span>Тема</span>
    <select value={preference} onChange={event => {
      const next = event.target.value as ThemePreference;
      setThemePreference(next);
      setPreference(next);
    }}>
      <option value="system">Системна</option>
      <option value="light">Світла</option>
      <option value="dark">Темна</option>
    </select>
  </label>;
}
