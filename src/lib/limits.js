// @ts-check
// Org limits: turning /limits into sorted rows, keeping a small local trend while the
// Limits panel is open, and spotting certificates that expire soon.

/** Friendly labels for the limits people look at most. Others show their API name. */
export const LIMIT_LABELS = {
  DailyApiRequests: 'API requests (24 h)',
  DailyAsyncApexExecutions: 'Async Apex executions (24 h)',
  DailyBulkV2QueryJobs: 'Bulk 2.0 query jobs (24 h)',
  DailyBulkApiBatches: 'Bulk API batches (24 h)',
  DataStorageMB: 'Data storage (MB)',
  FileStorageMB: 'File storage (MB)',
  SingleEmail: 'Single emails (24 h)',
  MassEmail: 'Mass emails (24 h)',
  DailyStreamingApiEvents: 'Streaming events (24 h)',
  HourlyPublishedPlatformEvents: 'Platform events published (1 h)',
  DailyWorkflowEmails: 'Workflow emails (24 h)',
  ConcurrentAsyncGetReportInstances: 'Async report runs (concurrent)',
};

/**
 * @param {Record<string, {Max: number, Remaining: number}>} limits
 * @returns {{name: string, label: string, max: number, used: number, remaining: number, pct: number}[]}
 *   highest usage first; limits with Max 0 are dropped
 */
export function summarizeLimits(limits) {
  return Object.entries(limits || {})
    .filter(([, v]) => v && typeof v.Max === 'number' && v.Max > 0)
    .map(([name, v]) => {
      const used = Math.max(0, v.Max - v.Remaining);
      return {
        name,
        label: LIMIT_LABELS[name] || name,
        max: v.Max,
        used,
        remaining: v.Remaining,
        pct: Math.round((used / v.Max) * 1000) / 10,
      };
    })
    .sort((a, b) => b.pct - a.pct || a.label.localeCompare(b.label));
}

/** Severity for a usage percentage. */
export const limitLevel = pct => (pct >= 90 ? 'danger' : pct >= 75 ? 'warn' : 'ok');

/**
 * Append a sample ({t, v: {name: used}}) and keep the newest `max`.
 * Only the names in `track` are kept, to stay small.
 * @param {object[]} samples
 * @param {object} limits
 * @param {{now?: number, max?: number, track?: string[]}} [opts]
 */
export function pushSample(samples, limits, opts = {}) {
  const { now = Date.now(), max = 240, track } = opts;
  const v = {};
  for (const [name, l] of Object.entries(limits || {})) {
    if (track && !track.includes(name)) continue;
    if (l && l.Max > 0) v[name] = l.Max - l.Remaining;
  }
  return [...(samples || []), { t: now, v }].slice(-max);
}

/** Points for one limit's sparkline: [{t, used}]. */
export const series = (samples, name) =>
  (samples || []).filter(s => s.v[name] !== undefined).map(s => ({ t: s.t, used: s.v[name] }));

/** SVG path for a sparkline in a w×h box. */
export function sparkPath(points, w = 120, h = 24, max) {
  if (points.length < 2) return '';
  const t0 = points[0].t;
  const span = points[points.length - 1].t - t0 || 1;
  const top = max || Math.max(...points.map(p => p.used), 1);
  return points
    .map((p, i) => {
      const x = ((p.t - t0) / span) * w;
      const y = h - (p.used / top) * h;
      return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/**
 * Certificates expiring within `days` (or already expired), soonest first.
 * @param {{DeveloperName?: string, MasterLabel?: string, ExpirationDate: string}[]} certs
 */
export function expiringCertificates(certs, { now = Date.now(), days = 60 } = {}) {
  const horizon = now + days * 86400000;
  return (certs || [])
    .filter(c => c.ExpirationDate && Date.parse(c.ExpirationDate) <= horizon)
    .map(c => ({
      ...c,
      daysLeft: Math.floor((Date.parse(c.ExpirationDate) - now) / 86400000),
    }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
}
