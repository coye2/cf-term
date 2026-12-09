// Color themes. `kinako` matches the original terminal colors.
// themeCss() is injected into the page. Theme choice is stored on the device.

export const DEFAULT_THEME = 'kinako';

export const THEMES = {
  kinako: {
    label: 'Kinako',
    scheme: 'dark',
    bg: '#16171e',
    fg: '#f4eadf',
    dim: '#9a948c',
    ok: '#9ad49f',
    err: '#ff8b7b',
    acc: '#e8a55a',
    cmd: '#f6cf98',
    bar: '#1c1d25',
    line: '#2b2d37',
    btn: '#23252e',
    btnBorder: '#3a3d4a',
    onAcc: '#2a1a10',
  },
  midnight: {
    label: 'Midnight',
    scheme: 'dark',
    bg: '#0e141c',
    fg: '#e7eef8',
    dim: '#8ea0b8',
    ok: '#7ddeaf',
    err: '#ff9b90',
    acc: '#9ecbff',
    cmd: '#c5d8f2',
    bar: '#121a24',
    line: '#243246',
    btn: '#1a2533',
    btnBorder: '#33475f',
    onAcc: '#0c1824',
  },
  paper: {
    label: 'Paper',
    scheme: 'light',
    bg: '#f6f1e6',
    fg: '#2c261e',
    dim: '#5e564c',
    ok: '#1b7a42',
    err: '#b42318',
    acc: '#a15d12',
    cmd: '#6d4b12',
    bar: '#ebe4d6',
    line: '#d9cfbe',
    btn: '#e3d9c8',
    btnBorder: '#cbbfaa',
    onAcc: '#fffaf2',
  },
  phosphor: {
    label: 'Phosphor',
    scheme: 'dark',
    bg: '#0c120f',
    fg: '#d8ffe6',
    dim: '#7eae8c',
    ok: '#b6ff9a',
    err: '#ffb0a1',
    acc: '#6dffb0',
    cmd: '#a8ffc0',
    bar: '#101915',
    line: '#1e3d2e',
    btn: '#17261e',
    btnBorder: '#2c5340',
    onAcc: '#052116',
  },
  dusk: {
    label: 'Dusk',
    scheme: 'dark',
    bg: '#191320',
    fg: '#f6eefb',
    dim: '#b09cbd',
    ok: '#8ee0b4',
    err: '#ff9bb0',
    acc: '#e2b6ff',
    cmd: '#f3d4ff',
    bar: '#21182b',
    line: '#3c2e4c',
    btn: '#2a2136',
    btnBorder: '#513d66',
    onAcc: '#1c1024',
  },
};

const CSS_VARS = [
  ['bg', 'bg'],
  ['fg', 'fg'],
  ['dim', 'dim'],
  ['ok', 'ok'],
  ['err', 'err'],
  ['acc', 'acc'],
  ['cmd', 'cmd'],
  ['bar', 'bar'],
  ['line', 'line'],
  ['btn', 'btn'],
  ['btnBorder', 'btn-border'],
  ['onAcc', 'on-acc'],
];

export function themeNames() {
  return Object.keys(THEMES);
}

export function themeClientMeta() {
  const themeColors = {};
  for (const [name, theme] of Object.entries(THEMES)) themeColors[name] = theme.bg;
  return { defaultTheme: DEFAULT_THEME, themes: themeNames(), themeColors };
}

export function themeCss() {
  return Object.entries(THEMES).map(([name, theme]) => {
    const sel = name === DEFAULT_THEME ? `:root,[data-theme="${name}"]` : `[data-theme="${name}"]`;
    const body = [`color-scheme:${theme.scheme}`, ...CSS_VARS.map(([key, css]) => `--${css}:${theme[key]}`)].join(';');
    return `${sel}{${body}}`;
  }).join('\n');
}
