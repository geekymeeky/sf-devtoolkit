// src/app/appearance.js
// Applies appearance settings (theme, density, motion) to <html>. Shared by the app
// shell, Settings, and the popup so they always agree.

const THEMES = ['dark', 'light', 'ocean', 'forest', 'sunset'];
let systemQuery = null;
let systemListener = null;

function resolveTheme(theme) {
  if (theme === 'system') {
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  if (theme === 'linear') return 'dark'; // removed in 1.4
  return THEMES.includes(theme) ? theme : 'dark';
}

export function applyAppearance(settings = {}) {
  const root = document.documentElement;
  const theme = resolveTheme(settings.theme || 'dark');
  [...root.classList].forEach(c => {
    if (c.startsWith('theme-') || c.startsWith('density-')) root.classList.remove(c);
  });
  root.classList.add('theme-' + theme);
  root.classList.add('density-' + (settings.density === 'compact' ? 'compact' : 'comfortable'));
  root.classList.toggle('reduce-motion', !!settings.reduceMotion);
  root.style.colorScheme = theme === 'light' ? 'light' : 'dark';

  // Follow OS changes live when the theme is "system".
  if (systemQuery && systemListener) systemQuery.removeEventListener('change', systemListener);
  systemQuery = systemListener = null;
  if (settings.theme === 'system' && window.matchMedia) {
    systemQuery = window.matchMedia('(prefers-color-scheme: light)');
    systemListener = () => applyAppearance(settings);
    systemQuery.addEventListener('change', systemListener);
  }
}

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD = isMac ? '⌘' : 'Ctrl';
export const ALT = isMac ? '⌥' : 'Alt';
