// Serves the built extension (dist/) with the test shim injected, so pages that expect
// chrome.* APIs run in a plain browser.
//   /app.html, /popup.html  - extension pages with the shim
//   /sfpage.html            - a fake Lightning record page running the content script
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const port = Number(process.env.PORT || 4178);
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const inject = html => html.replace('<head>', '<head>\n<script src="/shim.js"></script>');

async function sfPage() {
  const manifest = JSON.parse(await readFile(join(dist, 'manifest.json'), 'utf8'));
  const cs = manifest.content_scripts[0].js[0];
  const field = (api, label, value) =>
    `<div data-target-selection-name="sfdc:RecordField.Account.${api}" style="margin:8px 0"><span class="test-id__field-label">${label}</span><div>${value}</div></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><script src="/shim.js"></script></head>
<body style="margin:0;font-family:Arial;background:#f3f3f3">
<div style="height:48px;background:#fff;border-bottom:1px solid #ddd;padding:0 16px;line-height:48px">Account: Globex</div>
<div id="record" style="margin:16px;padding:16px;background:#fff">${field('Name', 'Account Name', 'Globex')}${field('Industry', 'Industry', 'Technology')}</div>
<script type="module">history.replaceState(null,'','/lightning/r/Account/0015g00000AbCdE/view'); import('/${cs}');</script>
</body></html>`;
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let body;
    let type = 'text/html';
    if (url.pathname === '/shim.js') {
      body = await readFile(join(root, 'e2e/shim.js'));
      type = types['.js'];
    } else if (url.pathname === '/app.html' || url.pathname === '/popup.html') {
      const name = url.pathname.slice(1, -5);
      body = inject(await readFile(join(dist, `src/${name}/${name}.html`), 'utf8'));
    } else if (url.pathname === '/sfpage.html' || url.pathname.startsWith('/lightning/')) {
      body = await sfPage();
    } else {
      const file = normalize(join(dist, url.pathname));
      if (!file.startsWith(dist)) throw Object.assign(new Error('forbidden'), { code: 'ENOENT' });
      body = await readFile(file);
      type = types[extname(file)] || 'application/octet-stream';
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 500);
    res.end(String(e.message));
  }
}).listen(port, () => console.log(`e2e server on http://localhost:${port}`));
