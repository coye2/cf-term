import { HTML } from './page.js';
import {
  escapeHtml, githubTokenError, publicConfig, normalizeSettings, promptLabel, scriptName,
} from './config.js';
import { themeClientMeta, themeCss } from './themes.js';
import { createPrinter } from './output.js';

// kinako — a phone-first Cloudflare terminal.
// Deploy with Wrangler, or from a running kinako: gh-deploy <owner>/<repo>
// Secrets (kept across every deploy): CF_API_TOKEN, CF_ACCOUNT_ID, TERM_KEY, optional GH_TOKEN.
// Optional plain-text vars, set in wrangler.jsonc so deploys keep them: APP_NAME, WORKER_NAME, SELF_REPO.

const API = 'https://api.cloudflare.com/client/v4';
const GH_UA = 'kinako';
// When the terminal redeploys a Worker, keep its existing secrets and bindings.
export const KEEP = ['plain_text', 'secret_text', 'kv_namespace', 'r2_bucket', 'd1', 'durable_object_namespace', 'service', 'queue', 'analytics_engine'];

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function timingSafeEqual(a, b) {
  // Workers provide crypto.subtle.timingSafeEqual. A byte compare covers runtimes that only hash.
  if (typeof crypto.subtle.timingSafeEqual === 'function') return crypto.subtle.timingSafeEqual(a, b);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function same(a, b) {
  const e = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', e.encode(a)), crypto.subtle.digest('SHA-256', e.encode(b))]);
  return timingSafeEqual(x, y);
}

async function cfProxy(d, env) {
  let path = String(d.path || '/');
  if (!path.startsWith('/')) path = '/' + path;
  path = path.replaceAll('{acct}', env.CF_ACCOUNT_ID);
  const method = String(d.method || 'GET').toUpperCase();
  const headers = { authorization: 'Bearer ' + env.CF_API_TOKEN };
  let body;
  if (d.body != null && method !== 'GET' && method !== 'HEAD') { body = String(d.body); headers['content-type'] = d.contentType || 'application/json'; }
  const r = await fetch(API + path, { method, headers, body });
  return json({ status: r.status, contentType: r.headers.get('content-type'), body: await r.text() });
}

async function ghProxy(d, env, requestUrl) {
  if (!env.GH_TOKEN) return json({ error: githubTokenError(scriptName(env, requestUrl), false) }, 400);
  let path = String(d.path || '/');
  if (!path.startsWith('/')) path = '/' + path;
  const method = String(d.method || 'GET').toUpperCase();
  const headers = {
    authorization: 'Bearer ' + env.GH_TOKEN, 'user-agent': GH_UA, 'x-github-api-version': '2022-11-28',
    accept: d.raw ? 'application/vnd.github.raw' : 'application/vnd.github+json'
  };
  let body;
  if (d.body != null && method !== 'GET' && method !== 'HEAD') { body = String(d.body); headers['content-type'] = 'application/json'; }
  const r = await fetch('https://api.github.com' + path, { method, headers, body });
  return json({ status: r.status, body: await r.text() });
}

const MOD_TYPE = n => /\.(m?js)$/.test(n) ? 'application/javascript+module' : /\.cjs$/.test(n) ? 'application/javascript'
  : /\.wasm$/.test(n) ? 'application/wasm' : /\.json$/.test(n) ? 'application/json' : 'text/plain';

// Metadata for a Worker upload. gh-deploy sends bindings and keeps secrets;
// a plain code deploy keeps every binding type in KEEP.
export function buildDeployMeta(d) {
  const modules = Array.isArray(d.modules) ? d.modules : [{ name: 'worker.js', content: String(d.code || '') }];
  const main = d.main || modules[0].name;
  const meta = { main_module: main, compatibility_date: d.compatibility_date || '2025-06-01' };
  if (Array.isArray(d.bindings)) { meta.bindings = d.bindings; meta.keep_bindings = ['secret_text']; }
  else meta.keep_bindings = KEEP;
  if (Array.isArray(d.compatibility_flags)) meta.compatibility_flags = d.compatibility_flags;
  if (d.migrations) meta.migrations = d.migrations;
  if (d.observability) meta.observability = d.observability;
  if (d.placement) meta.placement = d.placement;
  if (d.assets && d.assets.jwt) meta.assets = { jwt: String(d.assets.jwt), config: d.assets.config || {} };
  return { meta, modules, main };
}

async function deploy(d, env) {
  const name = String(d.name || '');
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(name)) return json({ error: 'Worker names use lowercase letters, digits and dashes only' }, 400);
  const { meta, modules } = buildDeployMeta(d);
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  for (const m of modules) {
    const data = m.base64 ? Uint8Array.from(atob(m.base64), c => c.charCodeAt(0)) : String(m.content ?? '');
    fd.append(m.name, new Blob([data], { type: MOD_TYPE(m.name) }), m.name);
  }
  const code = modules.map(m => m.content || m.base64 || '').join('');
  const base = `${API}/accounts/${env.CF_ACCOUNT_ID}/workers`;
  const auth = { authorization: 'Bearer ' + env.CF_API_TOKEN };
  const r = await fetch(`${base}/scripts/${name}`, { method: 'PUT', headers: auth, body: fd });
  const up = await r.json().catch(() => ({ success: false, errors: [{ message: 'HTTP ' + r.status }] }));
  if (!up.success) return json({ error: (up.errors || []).map(e => e.message).join('; ') || 'upload failed', details: up }, 400);
  let url = null;
  if (d.workers_dev !== false) try {
    await fetch(`${base}/scripts/${name}/subdomain`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ enabled: true }) });
    const s = await (await fetch(`${base}/subdomain`, { headers: auth })).json();
    if (s.success && s.result && s.result.subdomain) url = `https://${name}.${s.result.subdomain}.workers.dev`;
  } catch {}
  return json({ ok: true, name, url, size: code.length });
}

// Upload a batch of static files straight from GitHub to Cloudflare (base64, as the API wants).
// GitHub's blob API already returns base64, so files pass through without re-encoding.
const ASSET_TYPE = p => {
  const e = (p.split('.').pop() || '').toLowerCase();
  return ({ html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
    webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', wasm: 'application/wasm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf',
    otf: 'font/otf', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm',
    txt: 'text/plain', xml: 'application/xml', pdf: 'application/pdf', zip: 'application/zip' })[e] || 'application/octet-stream';
};
async function assetsUpload(d, env, requestUrl) {
  if (!env.GH_TOKEN) return json({ error: githubTokenError(scriptName(env, requestUrl), true) }, 400);
  const files = Array.isArray(d.files) ? d.files.slice(0, 12) : [];
  if (!d.jwt || !files.length || !/^[\w.-]+\/[\w.-]+$/.test(String(d.repo || ''))) return json({ error: 'bad assets-upload request' }, 400);
  const gh = { authorization: 'Bearer ' + env.GH_TOKEN, 'user-agent': GH_UA, 'x-github-api-version': '2022-11-28', accept: 'application/vnd.github+json' };
  const fd = new FormData();
  await Promise.all(files.map(async f => {
    if (!/^[0-9a-f]{40,64}$/.test(f.sha) || !/^[0-9a-f]{32}$/.test(f.hash)) throw new Error('bad file entry');
    const r = await fetch(`https://api.github.com/repos/${d.repo}/git/blobs/${f.sha}`, { headers: gh });
    if (!r.ok) throw new Error('GitHub ' + r.status + ' for ' + f.path);
    const b = await r.json();
    fd.append(f.hash, new File([String(b.content || '').replaceAll('\n', '')], f.hash, { type: ASSET_TYPE(String(f.path || '')) }));
  }));
  const r = await fetch(`${API}/accounts/${env.CF_ACCOUNT_ID}/workers/assets/upload?base64=true`, { method: 'POST', headers: { authorization: 'Bearer ' + d.jwt }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) return json({ error: 'Cloudflare upload failed (' + r.status + '): ' + ((j.errors || []).map(e => e.message).join('; ') || ''), details: j }, 400);
  return json({ ok: true, status: r.status, jwt: j.result && j.result.jwt || null });
}

async function doFetch(d) {
  const url = String(d.url || '');
  if (!/^https?:\/\//i.test(url)) return json({ error: 'url must start with http:// or https://' }, 400);
  const method = String(d.method || 'GET').toUpperCase();
  const init = { method, headers: d.headers || {}, redirect: 'follow' };
  if (d.body != null && method !== 'GET' && method !== 'HEAD') init.body = String(d.body);
  const r = await fetch(url, init);
  const t = await r.text();
  return json({ status: r.status, statusText: r.statusText, headers: Object.fromEntries(r.headers), body: t.slice(0, 200000) });
}

// Each icon is its own module so a page view or an API call does not evaluate the PNG bytes.
const ICONS = {
  '/favicon.png': () => import('./icon-favicon.js'),
  '/apple-touch-icon.png': () => import('./icon-apple-touch.js'),
  '/icon-192.png': () => import('./icon-192.js'),
  '/icon-512.png': () => import('./icon-512.js'),
};

function pngBytes(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

export function renderPage(env, requestUrl) {
  const cfg = publicConfig(env, requestUrl, themeClientMeta());
  const embedded = JSON.stringify(cfg).replace(/</g, '\\u003c');
  return HTML
    .replaceAll('__THEME_CSS__', themeCss())
    .replaceAll('__CFG_JSON__', embedded)
    .replaceAll('__APP_NAME__', escapeHtml(cfg.appName))
    .replaceAll('__THEME_COLOR__', cfg.themeColors[cfg.defaultTheme])
    .replaceAll('__NORMALIZE_SETTINGS__', normalizeSettings.toString())
    .replaceAll('__PROMPT_LABEL__', promptLabel.toString())
    .replaceAll('__CREATE_PRINTER__', createPrinter.toString());
}

function manifest(cfg) {
  const bg = cfg.themeColors[cfg.defaultTheme] || '#16171e';
  return JSON.stringify({
    name: cfg.appName,
    short_name: cfg.appName,
    description: 'A Cloudflare terminal',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: bg,
    theme_color: bg,
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  });
}

const SW = "const C='kinako-v2';\nself.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['/','/manifest.webmanifest','/icon-192.png','/apple-touch-icon.png'])));self.skipWaiting()});\nself.addEventListener('activate',e=>e.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>k!==C).map(k=>caches.delete(k)));await self.clients.claim()})()));\nself.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/'))return;\ne.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(C).then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('/'))))});";
const ICON = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 512 512\"><rect width=\"512\" height=\"512\" rx=\"112\" fill=\"#0b0f14\"/><path d=\"M130 170l110 86-110 86\" fill=\"none\" stroke=\"#f6821f\" stroke-width=\"44\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M270 352h120\" stroke=\"#d6e2ee\" stroke-width=\"44\" stroke-linecap=\"round\"/></svg>";

export default {
  async fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (p === '/manifest.webmanifest') {
      const cfg = publicConfig(env, req.url, themeClientMeta());
      return new Response(manifest(cfg), { headers: { 'content-type': 'application/manifest+json' } });
    }
    if (p === '/sw.js') return new Response(SW, { headers: { 'content-type': 'text/javascript', 'cache-control': 'no-cache' } });
    if (ICONS[p]) {
      const mod = await ICONS[p]();
      return new Response(pngBytes(mod.base64), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=604800' } });
    }
    if (p === '/icon.svg') return new Response(ICON, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
    if (p.startsWith('/api/')) {
      if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
      if (!env.TERM_KEY || !env.CF_API_TOKEN || !env.CF_ACCOUNT_ID)
        return json({ error: 'Setup not finished: add TERM_KEY, CF_API_TOKEN and CF_ACCOUNT_ID under this Worker\'s Settings → Variables and Secrets' }, 500);
      if (!(await same(req.headers.get('x-term-key') || '', env.TERM_KEY))) { await sleep(800); return json({ error: 'unauthorized' }, 401); }
      let d; try { d = await req.json(); } catch { return json({ error: 'bad request body' }, 400); }
      try {
        if (p === '/api/ping') return json({ ok: true, account: env.CF_ACCOUNT_ID });
        if (p === '/api/cf') return await cfProxy(d, env);
        if (p === '/api/deploy') return await deploy(d, env);
        if (p === '/api/fetch') return await doFetch(d);
        if (p === '/api/gh') return await ghProxy(d, env, req.url);
        if (p === '/api/assets-upload') return await assetsUpload(d, env, req.url);
      } catch (e) { return json({ error: String((e && e.message) || e) }, 500); }
      return json({ error: 'unknown endpoint' }, 404);
    }
    return new Response(renderPage(env, req.url), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' } });
  }
};
