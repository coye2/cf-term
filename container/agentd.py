#!/usr/bin/env python3
"""kinako agent door: lets the kinako Worker run commands for your AI agents.
Only the Worker can reach this port, and every request must carry the box's secret (HOME_KEY)."""
import json, os, subprocess, hmac
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

SECRET = os.environ.get('HOME_KEY', '')
HOME = '/root'
MAX = 200_000

def clip(s):
    s = s if isinstance(s, str) else s.decode('utf-8', 'replace')
    return s if len(s) <= MAX else s[:MAX] + f'\n… ({len(s) - MAX} more characters cut)'

def path(p):
    p = os.path.expanduser(str(p or ''))
    return p if os.path.isabs(p) else os.path.join(HOME, p)

def run(a):
    cmd = str(a.get('command') or '')
    if not cmd: return {'error': 'command is empty'}
    t = max(1, min(int(a.get('timeout') or 120), 600))
    try:
        r = subprocess.run(['bash', '-lc', cmd], cwd=path(a.get('cwd') or HOME), capture_output=True, timeout=t,
                           env={**os.environ, 'TERM': 'dumb', 'PAGER': 'cat', 'GIT_PAGER': 'cat', 'DEBIAN_FRONTEND': 'noninteractive'})
        return {'exit_code': r.returncode, 'stdout': clip(r.stdout), 'stderr': clip(r.stderr)}
    except subprocess.TimeoutExpired as e:
        return {'exit_code': None, 'stdout': clip(e.stdout or b''), 'stderr': clip(e.stderr or b''), 'error': f'stopped after {t} s'}

def read(a):
    p = path(a.get('path'))
    with open(p, 'rb') as f: data = f.read(MAX + 1)
    return {'path': p, 'content': clip(data)}

def write(a):
    p = path(a.get('path'))
    os.makedirs(os.path.dirname(p) or '/', exist_ok=True)
    with open(p, 'a' if a.get('append') else 'w') as f: f.write(str(a.get('content') or ''))
    return {'path': p, 'bytes': len(str(a.get('content') or '').encode())}

def tmux(*args):
    return subprocess.run(['tmux', *args], capture_output=True, text=True, timeout=10)

def screen(a):
    r = tmux('capture-pane', '-p', '-J', '-t', 'main', '-S', str(-max(0, min(int(a.get('scrollback') or 0), 2000))))
    return {'screen': clip(r.stdout.rstrip('\n'))} if r.returncode == 0 else {'error': 'no open shell session yet (open shell in kinako first)'}

def type_(a):
    text = str(a.get('text') or '')
    keys = a.get('keys')
    if tmux('has-session', '-t', 'main').returncode != 0: return {'error': 'no open shell session yet (open shell in kinako first)'}
    if text: tmux('send-keys', '-t', 'main', '-l', text)
    if keys: tmux('send-keys', '-t', 'main', *[str(k) for k in keys][:50])
    if a.get('enter', True) and not keys: tmux('send-keys', '-t', 'main', 'Enter')
    return {'ok': True}

def save(a):
    return run({'command': 'kinako-save', 'timeout': 300})

def history(a):
    # The whole shell scrollback (up to 20,000 lines), for kinako's Copy all key.
    r = tmux('capture-pane', '-p', '-J', '-t', 'main', '-S', '-20000')
    if r.returncode != 0: return {'error': 'no open shell session yet (open shell in kinako first)'}
    text = r.stdout.rstrip('\n')
    return {'text': text[-2_000_000:]}

# ---- send-to-pc: files picked on the phone come in pieces, wait here (outside the saved home folder),
# and are pulled down by the PC with a private batch link, then deleted when the PC confirms it has them.
import re, shutil
XFER = '/var/kinako-xfer'
BATCH = re.compile(r'^[0-9a-f]{32}$')

def xname(n):
    n = os.path.basename(str(n or '')).strip()
    n = re.sub(r'[^\w .()+-]', '_', n)[:200]
    return n if n and n not in ('.', '..') and not n.startswith('.') else ''

def xdir(b):
    if not BATCH.match(str(b or '')): raise ValueError('bad batch')
    return os.path.join(XFER, b)

def xmeta(d, n):
    try:
        with open(os.path.join(d, '.' + n + '.json')) as f: return json.load(f)
    except Exception: return None

def xlist(b):
    d = xdir(b)
    if not os.path.isdir(d): return {'missing': True, 'files': [], 'done': False}
    files = []
    for n in sorted(os.listdir(d)):
        if n.startswith('.'): continue
        m = xmeta(d, n) or {}
        size = os.path.getsize(os.path.join(d, n))
        files.append({'name': n, 'size': size, 'total': m.get('total', 0), 'ready': size == m.get('total', -1)})
    return {'files': files, 'done': os.path.exists(os.path.join(d, '.done'))}

def xpending():
    if not os.path.isdir(XFER): return False
    return any(os.listdir(os.path.join(XFER, b)) for b in os.listdir(XFER) if os.path.isdir(os.path.join(XFER, b)))

ACTIONS = {'run': run, 'read': read, 'write': write, 'screen': screen, 'type': type_, 'save': save, 'history': history}

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b)))
        self.end_headers(); self.wfile.write(b)
    def authed(self):
        return SECRET and hmac.compare_digest(self.headers.get('x-box-key', ''), SECRET)
    def do_GET(self):
        if not self.path.startswith('/xfer/'): return self.reply(200, {'ok': True})
        if not self.authed(): return self.reply(401, {'error': 'unauthorized'})
        from urllib.parse import urlparse, parse_qs
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == '/xfer/list': return self.reply(200, xlist(q.get('batch')))
            if u.path == '/xfer/pending': return self.reply(200, {'pending': xpending()})
            if u.path == '/xfer/file':
                d, n = xdir(q.get('batch')), xname(q.get('name'))
                f = os.path.join(d, n)
                if not n or not os.path.isfile(f): return self.reply(404, {'error': 'no such file'})
                size = os.path.getsize(f)
                self.send_response(200); self.send_header('content-type', 'application/octet-stream')
                self.send_header('content-length', str(size)); self.end_headers()
                with open(f, 'rb') as fh: shutil.copyfileobj(fh, self.wfile, 1 << 20)
                return
        except ValueError as e: return self.reply(400, {'error': str(e)})
        self.reply(404, {'error': 'unknown'})
    def xfer_post(self):
        b = self.headers.get('x-batch', '')
        d = xdir(b)
        act = self.path.split('?')[0]
        if act == '/xfer/open':
            os.makedirs(d, exist_ok=True); return self.reply(200, {'ok': True})
        if act == '/xfer/done':
            if os.path.isdir(d): open(os.path.join(d, '.done'), 'w').close()
            return self.reply(200, {'ok': True})
        from urllib.parse import unquote
        n = xname(unquote(self.headers.get('x-name') or ''))
        if not n: return self.reply(400, {'error': 'bad file name'})
        if act == '/xfer/got':
            for x in (os.path.join(d, n), os.path.join(d, '.' + n + '.json')):
                try: os.remove(x)
                except FileNotFoundError: pass
            if os.path.exists(os.path.join(d, '.done')) and not [x for x in os.listdir(d) if not x.startswith('.')]:
                shutil.rmtree(d, ignore_errors=True)
            return self.reply(200, {'ok': True})
        if act == '/xfer/chunk':
            if not os.path.isdir(d): return self.reply(410, {'error': 'this transfer is gone (the box restarted)'})
            off, total = int(self.headers.get('x-offset') or 0), int(self.headers.get('x-total') or 0)
            length = int(self.headers.get('content-length') or 0)
            f = os.path.join(d, n)
            if off == 0:
                if shutil.disk_usage(XFER).free < total + (256 << 20):
                    self.rfile.read(length); return self.reply(507, {'error': 'no-space', 'disk': shutil.disk_usage(XFER).total})
                with open(os.path.join(d, '.' + n + '.json'), 'w') as m: json.dump({'total': total}, m)
                open(f, 'wb').close()
            if os.path.getsize(f) != off:
                self.rfile.read(length); return self.reply(409, {'error': 'out of order', 'have': os.path.getsize(f)})
            with open(f, 'r+b') as fh:
                fh.seek(off); left = length
                while left > 0:
                    buf = self.rfile.read(min(left, 1 << 20))
                    if not buf: break
                    fh.write(buf); left -= len(buf)
            return self.reply(200, {'have': os.path.getsize(f)})
        self.reply(404, {'error': 'unknown'})
    def do_POST(self):
        if not self.authed(): return self.reply(401, {'error': 'unauthorized'})
        if self.path.startswith('/xfer/'):
            try: return self.xfer_post()
            except ValueError as e: return self.reply(400, {'error': str(e)})
        fn = ACTIONS.get(self.path.strip('/'))
        if not fn: return self.reply(404, {'error': 'unknown action'})
        try:
            n = int(self.headers.get('content-length') or 0)
            a = json.loads(self.rfile.read(n) or b'{}')
            self.reply(200, fn(a))
        except Exception as e:
            self.reply(200, {'error': f'{type(e).__name__}: {e}'})

ThreadingHTTPServer(('0.0.0.0', 7682), H).serve_forever()
