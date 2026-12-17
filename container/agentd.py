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

ACTIONS = {'run': run, 'read': read, 'write': write, 'screen': screen, 'type': type_, 'save': save, 'history': history}

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b)))
        self.end_headers(); self.wfile.write(b)
    def do_GET(self): self.reply(200, {'ok': True})
    def do_POST(self):
        if not SECRET or not hmac.compare_digest(self.headers.get('x-box-key', ''), SECRET): return self.reply(401, {'error': 'unauthorized'})
        fn = ACTIONS.get(self.path.strip('/'))
        if not fn: return self.reply(404, {'error': 'unknown action'})
        try:
            n = int(self.headers.get('content-length') or 0)
            a = json.loads(self.rfile.read(n) or b'{}')
            self.reply(200, fn(a))
        except Exception as e:
            self.reply(200, {'error': f'{type(e).__name__}: {e}'})

ThreadingHTTPServer(('0.0.0.0', 7682), H).serve_forever()
