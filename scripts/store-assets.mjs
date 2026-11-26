// Generates Chrome Web Store assets from the built extension running against the fake
// org in e2e/shim.js (no real data): five 1280×800 screenshots and the 440×280 tile.
//   npm run store:assets   →  docs/store/*.png
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}docs/store`;
const port = 4179;
const base = `http://localhost:${port}`;
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
mkdirSync(out, { recursive: true });

const server = spawn(process.execPath, ['e2e/server.mjs'], {
  cwd: root,
  env: { ...process.env, PORT: String(port) },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise(resolve => server.stdout.once('data', resolve));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const shot = name => page.screenshot({ path: `${out}/${name}.png` });

try {
  // 1. Query grid
  await page.goto(`${base}/app.html#/query`);
  await page.getByRole('button', { name: /^Run/ }).click();
  await page.locator('table.results-table tbody tr').first().waitFor();
  await shot('1-query-grid');

  // 2. Debug log analyzer
  await page.goto(`${base}/app.html#/logs`);
  await page.getByText('Execute Anonymous').click();
  await page.locator('.log-analysis').waitFor();
  await shot('2-log-analyzer');

  // 3. Record panel on a Salesforce page
  await page.goto(`${base}/sfpage.html`);
  await page.locator('#sf-devtoolkit-host').waitFor({ state: 'attached' });
  await page.keyboard.press('Alt+Shift+KeyF');
  await page.waitForFunction(() => /^\d+$/.test(document.getElementById('sf-devtoolkit-host')?.dataset.panel || ''));
  await shot('3-record-panel');

  // 4. Command palette
  await page.goto(`${base}/app.html#/query`);
  await page.locator('.sidebar').waitFor();
  await page.keyboard.press(`${MOD}+k`);
  await page.keyboard.type('acc');
  await page.waitForTimeout(200);
  await shot('4-command-palette');

  // 5. Production confirmation
  await page.goto(`${base}/app.html?org=prod1#/query`);
  await page
    .getByRole('textbox', { name: 'SOQL editor' })
    .fill('SELECT Id, Name, Industry, AnnualRevenue, Owner.Name\nFROM Account\nORDER BY CreatedDate DESC\nLIMIT 50');
  await page.getByRole('button', { name: /^Run/ }).click();
  const cell = page.locator('table.results-table tbody tr[data-index="0"] td').nth(2);
  await cell.dblclick();
  const input = page.locator('table.results-table tbody input[type="text"]');
  await input.fill('Globex Holdings');
  await input.press('Enter');
  await page.getByRole('button', { name: /Commit Changes/ }).click();
  await page.getByRole('alertdialog').waitFor();
  await page.getByRole('alertdialog').getByRole('textbox').fill('Acme Prod');
  await shot('5-production-confirmation');

  // Small promo tile, 440×280
  const icon = readFileSync(`${root}icons/icon128.png`).toString('base64');
  await page.setViewportSize({ width: 440, height: 280 });
  await page.setContent(`<!doctype html><html><body style="margin:0">
    <div style="width:440px;height:280px;box-sizing:border-box;padding:36px;background:#111318;color:#e6e8ec;
      font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;display:flex;flex-direction:column;justify-content:space-between">
      <div style="display:flex;align-items:center;gap:14px">
        <img src="data:image/png;base64,${icon}" width="56" height="56" style="border-radius:12px">
        <div><div style="font-size:24px;font-weight:700;letter-spacing:-0.3px">DevToolkit</div>
        <div style="font-size:14px;color:#9aa1ad">for Salesforce</div></div>
      </div>
      <div style="font-size:19px;line-height:1.35;font-weight:600">SOQL, logs, metadata and<br>records — local-first.</div>
      <div style="display:flex;gap:8px;font-size:12px;color:#9aa1ad">
        <span style="border:1px solid #2a2e37;border-radius:999px;padding:3px 10px">No backend</span>
        <span style="border:1px solid #2a2e37;border-radius:999px;padding:3px 10px">Production guardrails</span>
        <span style="border:1px solid #2a2e37;border-radius:999px;padding:3px 10px">Keyboard-first</span>
      </div>
    </div></body></html>`);
  await shot('tile-440x280');
  console.log(`Store assets written to ${out}`);
} finally {
  await browser.close();
  server.kill();
}
