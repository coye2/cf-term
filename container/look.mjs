#!/usr/bin/env node
// look: open a web app in headless Chromium and report what a person would hit.
//   look <folder|file.html|url> [--click "Text or CSS"]... [--width 390] [--wait 1500] [--shot /tmp/look.png]
// Serves a folder itself (its public/ or dist/ if present). Prints page errors, console errors,
// failed requests, the visible text, buttons, and layout overflow, then saves a screenshot.
const { chromium } = await import(process.env.LOOK_PW || '/usr/local/lib/node_modules/playwright-core/index.mjs');
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const args = process.argv.slice(2); const opt = { clicks: [], width: 390, wait: 1500, shot: '/tmp/look.png' }; let target;
for (let i = 0; i < args.length; i++) { const a = args[i];
  if (a === '--click') opt.clicks.push(args[++i]); else if (a === '--width') opt.width = +args[++i];
  else if (a === '--wait') opt.wait = +args[++i]; else if (a === '--shot') opt.shot = args[++i]; else target = a; }
if (!target) { console.log('usage: look <folder|file.html|url> [--click "Start"] [--width 390]'); process.exit(1); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
let server, url = target;
if (!/^https?:\/\//.test(target)) {
  let root = path.resolve(target), entry = 'index.html';
  if (fs.statSync(root).isFile()) { entry = path.basename(root); root = path.dirname(root); }
  else for (const sub of ['dist', 'public', 'build', 'www']) if (fs.existsSync(path.join(root, sub, 'index.html'))) { root = path.join(root, sub); break; }
  server = http.createServer((q, s) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    let f = path.join(root, p); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, entry);
    s.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + server.address().port + '/' + (entry === 'index.html' ? '' : entry);
}
const out = []; const say = s => out.push(s);
const browser = await chromium.launch({ executablePath: process.env.LOOK_CHROME || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: opt.width, height: Math.round(opt.width * 2.16) }, deviceScaleFactor: 1, hasTouch: opt.width < 700 });
const errors = [], failed = [];
page.on('pageerror', e => errors.push('error: ' + String(e.stack || e).split('\n').slice(0, 3).join(' | ')));
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text().slice(0, 300)); });
page.on('requestfailed', r => failed.push(r.url().replace(url, '/') + ' (' + (r.failure()?.errorText || 'failed') + ')'));
page.on('response', r => { if (r.status() >= 400) failed.push(r.url().replace(url, '/') + ' (' + r.status() + ')'); });
const summary = async label => {
  const info = await page.evaluate(() => {
    const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
    const W = innerWidth, wide = [...document.querySelectorAll('body *')].filter(e => vis(e) && e.getBoundingClientRect().right > W + 2).slice(0, 6).map(e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''));
    const btns = [...document.querySelectorAll('button,[role=button],a[href]')].filter(vis).slice(0, 30).map(b => (b.innerText || b.getAttribute('aria-label') || b.title || '').trim().replace(/\s+/g, ' ').slice(0, 30)).filter(Boolean);
    return { title: document.title, text: document.body.innerText.replace(/\n{2,}/g, '\n').slice(0, 900), btns, wide, scrollW: document.documentElement.scrollWidth, W };
  });
  say('== ' + label + ' · ' + info.title);
  say('visible text: ' + (info.text.trim() || '(nothing visible)').replace(/\n/g, ' / '));
  say('buttons: ' + (info.btns.join(' · ') || 'none'));
  if (info.scrollW > info.W + 2) say('LAYOUT: page is ' + info.scrollW + 'px wide on a ' + info.W + 'px screen; too wide: ' + info.wide.join(', '));
};
try {
  await page.goto(url, { waitUntil: 'load', timeout: 20000 }); await page.waitForTimeout(opt.wait);
  await summary('opened ' + target);
  for (const c of opt.clicks) {
    const loc = /^[#.\[]|^[a-z]+[#.\[]/.test(c) ? page.locator(c).first() : page.getByText(c, { exact: false }).first();
    try { await loc.click({ timeout: 4000 }); await page.waitForTimeout(800); await summary('after clicking ' + c); }
    catch (e) { say('CLICK FAILED: ' + c + ' (' + String(e.message).split('\n')[0] + ')'); break; }
  }
  await page.screenshot({ path: opt.shot });
} catch (e) { say('COULD NOT OPEN: ' + String(e.message).split('\n')[0]); }
say(errors.length ? 'PROBLEMS (' + errors.length + '):\n- ' + [...new Set(errors)].slice(0, 12).join('\n- ') : 'no errors in the console');
if (failed.length) say('FAILED REQUESTS:\n- ' + [...new Set(failed)].slice(0, 10).join('\n- '));
say('screenshot: ' + opt.shot);
console.log(out.join('\n'));
await browser.close(); server?.close();
process.exit(errors.some(e => e.startsWith('error')) ? 2 : 0);
