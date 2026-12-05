// @ts-check
// Ordering for org lists (Orgs panel, org switcher, popup).

/** Favorites first, then most recently used (or by name). */
export function sortOrgs(list, by = 'recent') {
  return [...list].sort((a, b) => {
    if (!!b.favorite !== !!a.favorite) return b.favorite ? 1 : -1;
    if (by === 'recent') {
      const d = (b.lastUsedAt || 0) - (a.lastUsedAt || 0);
      if (d) return d;
    }
    return String(a.label || '').localeCompare(String(b.label || ''));
  });
}
