// Generates Chrome Web Store assets from the built extension running against the fake
// org in e2e/shim.js (no real data): five 1280×800 screenshots, the 440×280 tile, the
// 1400×560 marquee and a short walkthrough video.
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

  // 4. Finding a record from ⌘K: a name search, then a pasted Id over its results.
  await page.goto(`${base}/app.html#/query`);
  await page.locator('.sidebar').waitFor();
  await page.keyboard.press(`${MOD}+k`);
  await page.keyboard.type('globex');
  await page.locator('.command-palette-item', { hasText: 'Search records for' }).click();
  await page.locator('table.results-table thead', { hasText: 'Object' }).waitFor();
  await page.waitForTimeout(300);
  await shot('4-find-records');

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
      <div style="font-size:19px;line-height:1.35;font-weight:600">Find any record in seconds.<br>Query, debug and deploy.</div>
      <div style="display:flex;gap:8px;font-size:12px;color:#9aa1ad;white-space:nowrap">
        <span style="border:1px solid #2a2e37;border-radius:999px;padding:3px 10px">Find with ⌘K</span>
        <span style="border:1px solid #2a2e37;border-radius:999px;padding:3px 10px">No backend</span>
        <span style="border:1px solid #2a2e37;border-radius:999px;padding:3px 10px">Production guardrails</span>
      </div>
    </div></body></html>`);
  await shot('tile-440x280');

  // Marquee promo tile, 1400×560: the message on the left, the ⌘K record search on the right.
  const finder = readFileSync(`${out}/4-find-records.png`).toString('base64');
  const chip = 'border:1px solid #2a2e37;border-radius:999px;padding:6px 16px';
  await page.setViewportSize({ width: 1400, height: 560 });
  await page.setContent(`<!doctype html><html><body style="margin:0">
    <div style="width:1400px;height:560px;box-sizing:border-box;padding:64px 0 64px 72px;overflow:hidden;
      background:radial-gradient(circle at 78% 40%,#1e2340 0,#111318 60%);color:#e6e8ec;position:relative;
      font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
      <div style="width:560px;height:100%;display:flex;flex-direction:column;justify-content:space-between">
        <div style="display:flex;align-items:center;gap:18px">
          <img src="data:image/png;base64,${icon}" width="72" height="72" style="border-radius:16px">
          <div><div style="font-size:34px;font-weight:700;letter-spacing:-0.5px">DevToolkit</div>
          <div style="font-size:18px;color:#9aa1ad">for Salesforce</div></div>
        </div>
        <div>
          <div style="font-size:44px;line-height:1.15;font-weight:700;letter-spacing:-0.8px">Find any record<br>in seconds.</div>
          <div style="margin-top:16px;font-size:21px;line-height:1.45;color:#b4bac5">Paste an Id or type a name in ⌘K.<br>Then query, debug, test and deploy.</div>
        </div>
        <div style="display:flex;gap:10px;font-size:15px;color:#9aa1ad;white-space:nowrap">
          <span style="${chip}">No backend</span><span style="${chip}">No tracking</span>
          <span style="${chip}">Production guardrails</span>
        </div>
      </div>
      <img src="data:image/png;base64,${finder}" style="position:absolute;left:700px;top:70px;width:840px;
        border-radius:12px;border:1px solid #2a2e37;box-shadow:0 24px 60px rgba(0,0,0,.55)">
    </div></body></html>`);
  await shot('marquee-1400x560');
  // 30-second walkthrough video (upload it to YouTube for the store listing).
  if (!process.argv.includes('--no-video')) {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      recordVideo: { dir: `${out}/video-tmp`, size: { width: 1280, height: 800 } },
    });
    const v = await ctx.newPage();
    const pause = ms => v.waitForTimeout(ms);
    await v.goto(`${base}/app.html#/query`);
    await v.locator('.sidebar').waitFor();
    await pause(1200);
    const ed = v.getByRole('textbox', { name: 'SOQL editor' });
    await ed.click();
    await v.keyboard.press(`${MOD}+a`);
    await v.keyboard.type('SELECT Id, Name, Industry, AnnualRevenue FROM Account LIMIT 200', { delay: 25 });
    await v.getByRole('button', { name: /^Run/ }).click();
    await pause(2500);
    await v.keyboard.press(`${MOD}+k`);
    await v.keyboard.type('0015g00000AAAAAAA0', { delay: 30 });
    await pause(900);
    await v.keyboard.press('Enter');
    await pause(2500);
    await v.keyboard.press(`${MOD}+k`);
    await v.keyboard.type('apex tests', { delay: 60 });
    await v.keyboard.press('Enter');
    await v.getByText('2 test classes').click();
    await v.getByRole('button', { name: /Run 2 selected/ }).click();
    await v.locator('.tests-progress', { hasText: 'Done' }).waitFor({ timeout: 15000 });
    await pause(2500);
    await v.goto(`${base}/app.html#/schema/Account`);
    await pause(3000);
    await v.goto(`${base}/app.html#/logs`);
    await v.getByText('Execute Anonymous').click();
    await pause(3500);
    await v.goto(`${base}/sfpage.html`);
    await v.locator('#sf-devtoolkit-host').waitFor({ state: 'attached' });
    await pause(800);
    await v.keyboard.press('Alt+Shift+KeyK');
    await pause(500);
    await v.keyboard.type('sharing', { delay: 80 });
    await pause(1800);
    await v.keyboard.press('Escape');
    await v.keyboard.press('Alt+Shift+KeyF');
    await pause(3500);
    const video = v.video();
    await ctx.close();
    const { renameSync, rmSync } = await import('node:fs');
    renameSync(await video.path(), `${out}/promo.webm`);
    rmSync(`${out}/video-tmp`, { recursive: true, force: true });
  }
  console.log(`Store assets written to ${out}`);
} finally {
  await browser.close();
  server.kill();
}
