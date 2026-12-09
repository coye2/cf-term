import { themeClientMeta } from './themes.js';

// Deploy-time and on-device settings for kinako.
// Deploy-time values come from Worker vars (APP_NAME, WORKER_NAME, SELF_REPO).
// On-device values (theme, prompt, history) live in the browser and are normalized here.
// normalizeSettings and promptLabel are injected into the page, so they must not
// close over module bindings — every limit is passed in.

export const DEFAULT_APP_NAME = 'kinako';
export const DEFAULT_WORKER_NAME = 'cfterm';
export const HISTORY_DEFAULT = 300;
export const HISTORY_MIN = 20;
export const HISTORY_MAX = 2000;
export const PROMPT_MAX = 32;
export const APP_NAME_MAX = 40;

export function cleanAppName(value) {
  const t = String(value ?? '').replace(/[\r\n\t]/g, ' ').trim();
  if (!t || t.length > APP_NAME_MAX) return '';
  if (/[<>&"'`]/.test(t)) return '';
  return t;
}

export function cleanWorkerName(value) {
  const t = String(value ?? '').trim();
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(t)) return '';
  return t;
}

export function cleanRepo(value) {
  const t = String(value ?? '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(t)) return '';
  return t;
}

// The script name used in hints such as `secret <name> GH_TOKEN`.
// WORKER_NAME wins (custom domains). Otherwise the workers.dev label is the script name.
export function scriptName(env, requestUrl) {
  const configured = cleanWorkerName(env && env.WORKER_NAME);
  if (configured) return configured;
  try {
    const host = new URL(requestUrl).hostname;
    if (host.endsWith('.workers.dev')) {
      const fromHost = cleanWorkerName(host.split('.')[0]);
      if (fromHost) return fromHost;
    }
  } catch { /* missing or invalid URL */ }
  return DEFAULT_WORKER_NAME;
}

export function githubTokenError(workerName, short) {
  const cmd = 'secret ' + workerName + ' GH_TOKEN';
  if (short) return 'No GitHub token yet. In this terminal run: ' + cmd;
  return 'No GitHub token yet. In this terminal run: ' + cmd + '  (then paste a GitHub token)';
}

export function publicConfig(env, requestUrl, themeMeta) {
  const themes = themeMeta || themeClientMeta();
  return {
    appName: cleanAppName(env && env.APP_NAME) || DEFAULT_APP_NAME,
    workerName: scriptName(env, requestUrl),
    selfRepo: cleanRepo(env && env.SELF_REPO) || '',
    defaultTheme: themes.defaultTheme,
    themes: themes.themes,
    themeColors: themes.themeColors,
    historyDefault: HISTORY_DEFAULT,
    historyMin: HISTORY_MIN,
    historyMax: HISTORY_MAX,
    promptMax: PROMPT_MAX,
  };
}

export function normalizeSettings(raw, bounds) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const themes = Array.isArray(bounds.themes) ? bounds.themes : [];
  const requested = typeof src.theme === 'string' ? src.theme.trim().toLowerCase() : '';
  const theme = themes.includes(requested) ? requested : bounds.defaultTheme;
  let prompt = typeof src.prompt === 'string' ? src.prompt.trim() : '';
  const promptMax = bounds.promptMax || 32;
  if (prompt.length > promptMax) prompt = prompt.slice(0, promptMax);
  let history = Math.floor(Number(src.history));
  const historyDefault = bounds.historyDefault || 300;
  const historyMin = bounds.historyMin || 20;
  const historyMax = bounds.historyMax || 2000;
  if (!Number.isFinite(history)) history = historyDefault;
  if (history < historyMin) history = historyMin;
  if (history > historyMax) history = historyMax;
  return { theme: theme, prompt: prompt, history: history };
}

export function promptLabel(prompt, appName) {
  const fallback = appName || 'kinako';
  const raw = String(prompt || fallback).trim() || fallback;
  return raw.endsWith('>') ? raw : raw + '>';
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
