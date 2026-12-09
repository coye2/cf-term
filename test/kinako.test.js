import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import vm from 'node:vm';
import { createPrinter } from '../output.js';
import {
  cleanAppName, cleanRepo, cleanWorkerName, normalizeSettings, promptLabel, publicConfig, scriptName,
} from '../config.js';
import { DEFAULT_THEME, THEMES, themeCss } from '../themes.js';
import worker, { KEEP, buildDeployMeta, renderPage } from '../worker.js';

const HOST = 'https://cfterm.example.workers.dev/';
const ENV = {
  TERM_KEY: 'test-key',
  CF_API_TOKEN: 'token',
  CF_ACCOUNT_ID: 'abc123abc123abc123abc123abc123ab',
};

function channel(c) {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}
function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = channel((n >> 16) & 255);
  const g = channel((n >> 8) & 255);
  const b = channel(n & 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const L1 = lum(a);
  const L2 = lum(b);
  const hi = Math.max(L1, L2);
  const lo = Math.min(L1, L2);
  return (hi + 0.05) / (lo + 0.05);
}

// Same walker gh-deploy uses on module source. A match that is not a relative
// import fails a self-update, because the phone uploads modules with no bundler.
const IMPORT_RE = /(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|^\s*import\s*["']([^"']+)["']/gm;

function importSpecs(source) {
  const specs = [];
  for (const match of source.matchAll(IMPORT_RE)) specs.push(match[1] || match[2] || match[3]);
  return specs;
}

test('install config has defaults and rejects personal or unsafe values', () => {
  const cfg = publicConfig({}, HOST);
  assert.equal(cfg.appName, 'kinako');
  assert.equal(cfg.workerName, 'cfterm');
  assert.equal(cfg.selfRepo, '');
  assert.equal(cfg.defaultTheme, 'kinako');
  assert.ok(cfg.themes.includes('paper'));

  const named = publicConfig({ APP_NAME: 'Café', WORKER_NAME: 'pocket', SELF_REPO: 'you/kinako' }, 'https://term.example.com/');
  assert.equal(named.appName, 'Café');
  assert.equal(named.workerName, 'pocket');
  assert.equal(named.selfRepo, 'you/kinako');

  assert.equal(cleanAppName('<script>'), '');
  assert.equal(cleanAppName('a&b'), '');
  assert.equal(cleanWorkerName('Not A Name'), '');
  assert.equal(cleanRepo('https://github.com/you/kinako'), '');
  assert.equal(scriptName({}, 'https://pocket.example.workers.dev/'), 'pocket');
  assert.equal(scriptName({ WORKER_NAME: 'edge' }, 'https://pocket.example.workers.dev/'), 'edge');
  assert.equal(scriptName({ WORKER_NAME: 'Bad Name' }, 'https://term.example.com/'), 'cfterm');
});

test('device settings normalize and the prompt keeps a chevron', () => {
  const bounds = publicConfig({}, HOST);
  assert.deepEqual(normalizeSettings(null, bounds), { theme: 'kinako', prompt: '', history: 300 });
  assert.equal(normalizeSettings({ theme: 'Paper', history: 5, prompt: '  hi  ' }, bounds).theme, 'paper');
  assert.equal(normalizeSettings({ history: 5 }, bounds).history, 20);
  assert.equal(normalizeSettings({ history: 9000 }, bounds).history, 2000);
  assert.equal(normalizeSettings({ prompt: 'x'.repeat(80) }, bounds).prompt.length, 32);
  assert.equal(promptLabel('', 'kinako'), 'kinako>');
  assert.equal(promptLabel('edge>', 'kinako'), 'edge>');
  assert.equal(promptLabel('C:\\', 'kinako'), 'C:\\>');
});

test('every theme keeps the original kinako colors and stays readable', () => {
  assert.equal(DEFAULT_THEME, 'kinako');
  assert.equal(THEMES.kinako.bg, '#16171e');
  assert.equal(THEMES.kinako.fg, '#f4eadf');
  assert.equal(THEMES.kinako.acc, '#e8a55a');
  assert.equal(THEMES.kinako.bar, '#1c1d25');
  assert.equal(THEMES.kinako.onAcc, '#2a1a10');
  const css = themeCss();
  assert.match(css, /:root,\[data-theme="kinako"\]\{color-scheme:dark;--bg:#16171e/);
  assert.match(css, /\[data-theme="paper"\]\{color-scheme:light/);
  for (const [name, theme] of Object.entries(THEMES)) {
    const pairs = [
      ['fg', theme.fg, theme.bg],
      ['acc', theme.acc, theme.bg],
      ['cmd', theme.cmd, theme.bg],
      ['ok', theme.ok, theme.bg],
      ['err', theme.err, theme.bg],
      ['onAcc', theme.onAcc, theme.acc],
    ];
    for (const [label, a, b] of pairs) {
      const ratio = contrast(a, b);
      assert.ok(ratio >= 4.5, name + ' ' + label + ' contrast ' + ratio.toFixed(2));
    }
    assert.ok(contrast(theme.dim, theme.bg) >= 3.5, name + ' dim');
  }
});

test('rendered page carries config, themes, and parses as script', () => {
  const html = renderPage({ APP_NAME: 'Café', SELF_REPO: 'you/kinako' }, 'https://pocket.example.workers.dev/');
  for (const token of ['__THEME_CSS__', '__CFG_JSON__', '__APP_NAME__', '__THEME_COLOR__', '__NORMALIZE_SETTINGS__', '__PROMPT_LABEL__', '__CREATE_PRINTER__']) {
    assert.equal(html.includes(token), false, token);
  }
  assert.match(html, /<title>Café<\/title>/);
  assert.match(html, /data-theme/);
  assert.match(html, /--bg:#16171e/);
  assert.match(html, /\[data-theme="phosphor"\]/);
  assert.match(html, /you\/kinako/);
  assert.match(html, /gh-deploy/);
  const unsafe = renderPage({ APP_NAME: '<script>alert(1)</script>' }, HOST);
  assert.equal(unsafe.includes('<script>alert'), false);
  assert.match(unsafe, /<title>kinako<\/title>/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(scripts.length >= 2);
  for (const source of scripts) new vm.Script(source);
});

test('self-update still targets cfterm and keeps secrets', () => {
  const wrangler = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(wrangler, /"name": "cfterm"/);
  assert.equal(wrangler.includes('coye'), false);
  assert.equal(wrangler.includes('pwr97'), false);
  assert.ok(KEEP.includes('secret_text'));
  assert.ok(KEEP.includes('plain_text'));
  const plain = buildDeployMeta({ name: 'demo', code: 'export default {}' });
  assert.deepEqual(plain.meta.keep_bindings, KEEP);
  assert.equal(plain.meta.main_module, 'worker.js');
  const fromConfig = buildDeployMeta({ name: 'cfterm', modules: [{ name: 'worker.js', content: '' }], bindings: [] });
  assert.deepEqual(fromConfig.meta.keep_bindings, ['secret_text']);
  assert.deepEqual(fromConfig.meta.bindings, []);

  const workerSrc = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  const pageSrc = readFileSync(new URL('../page.js', import.meta.url), 'utf8');
  const specs = importSpecs(workerSrc);
  assert.deepEqual(specs, [
    './page.js', './config.js', './themes.js', './output.js',
    './icon-favicon.js', './icon-apple-touch.js', './icon-192.js', './icon-512.js',
  ]);
  for (const spec of specs) statSync(new URL('../' + spec.slice(2), import.meta.url));
  assert.deepEqual(importSpecs(pageSrc), []);
  assert.equal(workerSrc.includes("from './icons.js'"), false);
  assert.match(readFileSync(new URL('../worker.js', import.meta.url), 'utf8'), /kinako-v2/);
  assert.match(workerSrc, /caches\.delete/);
});

test('icon bytes stay off the startup module', async () => {
  const startupFiles = ['worker.js', 'page.js', 'config.js', 'themes.js', 'output.js'];
  const startupBytes = startupFiles.reduce((n, file) => n + statSync(new URL('../' + file, import.meta.url)).size, 0);
  const iconFiles = ['icon-favicon.js', 'icon-apple-touch.js', 'icon-192.js', 'icon-512.js'];
  const iconBytes = iconFiles.reduce((n, file) => n + statSync(new URL('../' + file, import.meta.url)).size, 0);
  const faviconBytes = statSync(new URL('../icon-favicon.js', import.meta.url)).size;
  // The old entry statically imported icons.js: 392373 bytes, 295531 gzipped.
  assert.ok(iconBytes > 390000, 'icon payload is the cost that moved: ' + iconBytes);
  assert.ok(faviconBytes < 12000, 'favicon module is ' + faviconBytes);
  assert.ok(startupBytes < iconBytes, 'startup ' + startupBytes + ' icon ' + iconBytes);

  const startupGzip = gzipSync(Buffer.concat(startupFiles.map(file => readFileSync(new URL('../' + file, import.meta.url))))).length;
  const t0 = performance.now();
  await import('../icon-favicon.js');
  const faviconMs = performance.now() - t0;
  const t1 = performance.now();
  const big = await import('../icon-512.js');
  const icon512Ms = performance.now() - t1;
  assert.equal(big.base64.slice(0, 8), 'iVBORw0K');
  console.log(JSON.stringify({
    startupBytes, startupGzip, iconBytes, faviconBytes,
    faviconEvalMs: +faviconMs.toFixed(2),
    icon512EvalMs: +icon512Ms.toFixed(2),
    previousIconsBytes: 392373,
    previousIconsGzip: 295531,
    previousIconsEvalMs: 3.4,
  }));
});

test('listing lines forces one layout per batch', async () => {
  function harness() {
    let layouts = 0;
    const doc = {
      createElement() {
        return { className: '', textContent: '', appendChild() {} };
      },
      createDocumentFragment() {
        const frag = { childNodes: [], appendChild(node) { frag.childNodes.push(node); return node; } };
        return frag;
      },
    };
    const out = {
      ownerDocument: doc,
      childNodes: [],
      appendChild(node) { out.childNodes.push(node); return node; },
      get scrollHeight() { layouts += 1; return 100; },
      set scrollTop(_value) {},
      set textContent(_value) { out.childNodes = []; },
    };
    return { out, layouts: () => layouts };
  }

  const lines = 200;
  const batched = harness();
  const printer = createPrinter(batched.out);
  for (let i = 0; i < lines; i++) printer.print('row ' + i, i === 0 ? 'dim' : '');
  assert.equal(batched.layouts(), 0);
  await Promise.resolve();
  assert.equal(batched.layouts(), 1);
  assert.equal(batched.out.childNodes[0].childNodes.length, lines);

  const unbatched = harness();
  for (let i = 0; i < lines; i++) {
    const node = unbatched.out.ownerDocument.createElement('div');
    node.textContent = 'row ' + i;
    unbatched.out.appendChild(node);
    unbatched.out.scrollTop = unbatched.out.scrollHeight;
  }
  assert.equal(unbatched.layouts(), lines);
});

test('pages, icons, and auth hints do not assume one account', async () => {
  const page = await worker.fetch(new Request(HOST), {});
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const html = await page.text();
  assert.match(html, /<title>kinako<\/title>/);
  assert.equal(html.includes('coye'), false);
  assert.equal(html.includes('pwr97'), false);

  const manifest = await worker.fetch(new Request('https://pocket.example.workers.dev/manifest.webmanifest'), { APP_NAME: 'pocket' });
  const manifestJson = await manifest.json();
  assert.equal(manifestJson.name, 'pocket');
  assert.equal(manifestJson.theme_color, THEMES.kinako.bg);

  const icon = await worker.fetch(new Request(HOST + 'favicon.png'), {});
  const bytes = new Uint8Array(await icon.arrayBuffer());
  assert.equal(bytes[0], 0x89);
  assert.equal(bytes[1], 0x50);
  assert.equal(bytes[2], 0x4e);
  assert.equal(bytes[3], 0x47);

  const svg = await worker.fetch(new Request(HOST + 'icon.svg'), {});
  assert.match(await svg.text(), /<svg/);

  const sw = await worker.fetch(new Request(HOST + 'sw.js'), {});
  assert.match(await sw.text(), /kinako-v2/);

  const setup = await worker.fetch(new Request(HOST + 'api/ping', { method: 'POST', body: '{}' }), {});
  assert.equal(setup.status, 500);

  const missingGh = await worker.fetch(new Request('https://pocket.example.workers.dev/api/gh', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-term-key': ENV.TERM_KEY }, body: '{}',
  }), ENV);
  assert.equal(missingGh.status, 400);
  assert.match((await missingGh.json()).error, /secret pocket GH_TOKEN/);

  const named = await worker.fetch(new Request('https://term.example.com/api/assets-upload', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-term-key': ENV.TERM_KEY }, body: '{}',
  }), { ...ENV, WORKER_NAME: 'edge' });
  assert.match((await named.json()).error, /secret edge GH_TOKEN/);

  const ping = await worker.fetch(new Request(HOST + 'api/ping', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-term-key': ENV.TERM_KEY }, body: '{}',
  }), ENV);
  assert.equal(ping.status, 200);
  const body = await ping.json();
  assert.equal(body.ok, true);
  assert.equal(body.account, ENV.CF_ACCOUNT_ID);

  const denied = await worker.fetch(new Request(HOST + 'api/ping', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-term-key': 'nope' }, body: '{}',
  }), ENV);
  assert.equal(denied.status, 401);

  const getApi = await worker.fetch(new Request(HOST + 'api/ping'), ENV);
  assert.equal(getApi.status, 405);
});
