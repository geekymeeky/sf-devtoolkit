// Object describes cached per org in IndexedDB with a time-to-live, shared by Query
// autocomplete and the Metadata explorer.
import * as storage from './storage.js';
import * as sfClient from './sfClient.js';

export const DESCRIBE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Describe an object, from the cache when it's younger than the TTL.
 * @returns {Promise<{data: object, fetchedAt: number, fromCache: boolean}>}
 */
export async function getDescribe(org, name, { force = false, now = Date.now() } = {}) {
  if (!force) {
    const cached = await storage.getSObjectDescribeCache(org.id, name);
    if (cached?.data && now - cached.fetchedAt < DESCRIBE_TTL_MS) {
      return { data: cached.data, fetchedAt: cached.fetchedAt, fromCache: true };
    }
  }
  const data = await sfClient.describeSObject(org, name);
  await storage.setSObjectDescribeCache(org.id, name, data);
  return { data, fetchedAt: now, fromCache: false };
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function formatAge(ms) {
  if (ms < 60000) return 'just now';
  if (ms < 3600000) return `${Math.round(ms / 60000)} min ago`;
  if (ms < 86400000) return `${Math.round(ms / 3600000)} h ago`;
  return `${Math.round(ms / 86400000)} days ago`;
}

/** "in 5 min", "in 3 h", or "expired". */
export function formatExpiry(fetchedAt, now = Date.now()) {
  const left = fetchedAt + DESCRIBE_TTL_MS - now;
  if (left <= 0) return 'expired';
  if (left < 3600000) return `in ${Math.max(1, Math.round(left / 60000))} min`;
  return `in ${Math.round(left / 3600000)} h`;
}
