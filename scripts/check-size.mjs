// Bundle budget check (run after `npm run build`; CI runs it on every PR).
// Fails when a chunk grows past its budget, so size increases are a visible decision.
// Budgets are in KB (1000 bytes, like Vite's report). See docs/PLAN.md, "Principles".
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const assets = fileURLToPath(new URL('../dist/assets/', import.meta.url));

const BUDGETS = [
  // App start: everything the app page loads before any lazy panel.
  { name: 'app entry', match: /^app-.*\.js$/, raw: 180, gzip: 60 },
  // React + ReactDOM, shared by the popup and the app.
  { name: 'vendor (React)', match: /^vendor-.*\.js$/, raw: 200, gzip: 65 },
  // Official Anthropic SDK: loaded only when the opt-in AI assistant sends a request.
  { name: 'Anthropic SDK (AI only)', match: /^anthropic-sdk-.*\.js$/, raw: 400, gzip: 90 },
  // Runs on every Salesforce page, so it stays small. 2.1 moved the palette and record
  // panel out (they load on first use), taking it from 40 KB to about 23 KB; 2.3 dropped
  // the in-page menu, taking it to about 18 KB.
  { name: 'content script', match: /^content\.js-.*\.js$/, raw: 22, gzip: 9 },
  // In-page modules loaded on first use (Alt+Shift+K, Alt+Shift+F). Not app code.
  { name: 'content, on demand', match: /^(palette|recordPanel)-.*\.js$/, raw: 20, gzip: 8, each: true },
  { name: 'service worker', match: /^background\.js-.*\.js$/, raw: 20, gzip: 8 },
  { name: 'popup', match: /^popup-.*\.js$/, raw: 20, gzip: 8 },
  // Each lazily loaded panel and shared module.
  { name: 'other chunk', match: /\.js$/, raw: 100, gzip: 32, each: true },
];
// All JavaScript the app can load (entry + every lazy chunk, excluding React). Raised from
// 450 / 135 for 2.0: the new panels (tests, security, schema, flows, events) load only when
// opened, so they cost nothing at start. The app entry budget above is what users feel.
// Raised on purpose in 2.1 (441.6 → ~546 KB raw): Code search, Limits, the field wizard,
// the query builder, compare, XLSX and the data-loader checks, all lazy chunks. The app
// entry grew ~14 KB (137.5 → 151.4, still under its own budget).
// Raised from 560/190 in 2.2 for the welcome screen, release checklist and cross-panel links.
// Lowered to 580/195 in 2.3 "Less" (about 566/190 after the cuts), so growth is a decision
// again. The goal in docs/PRODUCT-REVIEW.md §7 is back to 560/190.
const TOTAL = { raw: 580, gzip: 195 };

let files;
try {
  files = readdirSync(assets).filter(f => f.endsWith('.js'));
} catch {
  console.error('dist/assets not found. Run `npm run build` first.');
  process.exit(1);
}

const kb = n => n / 1000;
const rows = [];
let failed = false;
const claimed = new Set();
let totalRaw = 0;
let totalGzip = 0;

for (const b of BUDGETS) {
  for (const f of files.filter(f => b.match.test(f) && !claimed.has(f))) {
    claimed.add(f);
    const buf = readFileSync(assets + f);
    const raw = kb(statSync(assets + f).size);
    const gz = kb(gzipSync(buf, { level: 9 }).length);
    const over = raw > b.raw || gz > b.gzip;
    if (over) failed = true;
    if (!/^(vendor|anthropic-sdk|content\.js|palette-|recordPanel-|background\.js|popup)/.test(f)) {
      totalRaw += raw;
      totalGzip += gz;
    }
    rows.push({ chunk: f, kind: b.name, raw, gz, budget: `${b.raw} / ${b.gzip}`, ok: !over });
  }
}

const pad = (s, n) => String(s).padEnd(n);
const num = n => n.toFixed(1).padStart(7);
console.log(pad('chunk', 38) + pad('kind', 16) + '    raw KB  gzip KB   budget');
for (const r of rows.sort((a, b) => b.raw - a.raw)) {
  console.log(`${pad(r.chunk, 38)}${pad(r.kind, 16)}${num(r.raw)}  ${num(r.gz)}   ${r.budget}${r.ok ? '' : '  ✗ OVER'}`);
}
const totalOver = totalRaw > TOTAL.raw || totalGzip > TOTAL.gzip;
if (totalOver) failed = true;
console.log(
  `\nApp total (entry + lazy chunks): ${totalRaw.toFixed(1)} KB raw / ${totalGzip.toFixed(1)} KB gzip ` +
    `(budget ${TOTAL.raw} / ${TOTAL.gzip})${totalOver ? '  ✗ OVER' : ''}`
);
if (failed) {
  console.error('\nBundle budget exceeded. Shrink the change, lazy-load it, or raise the budget on purpose.');
  process.exit(1);
}
console.log('Bundle budget OK.');
