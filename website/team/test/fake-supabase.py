"""A small stand-in for Supabase's REST layer (PostgREST) on a local test database, run through psql, for testing the
Bookings screens end to end. Serves website/team too, with config.js pointing here. Test data only."""
import base64, json, os, re, subprocess, sys
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qsl
DB = sys.argv[1]; ROOT = sys.argv[2]; PORT = int(sys.argv[3])
def q(s): return "'" + str(s).replace("'", "''") + "'"
def run(uid, sql, ip='203.0.113.7'):
    # signed in: the person's role and id; no session (the public booking page): the anon role, no id
    hdr = q(json.dumps({'x-forwarded-for': ip}))
    pre = (f"set role authenticated; select set_config('request.jwt.claim.sub', {q(uid)}, false); select set_config('request.jwt.claims', {q(json.dumps({'sub': uid, 'aal': 'aal2'}))}, false);" if uid
           else "set role anon; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claims', '{}', false);") + f" select set_config('request.headers', {hdr}, false);"
    p = subprocess.run(['psql', '-d', DB, '-At', '-v', 'ON_ERROR_STOP=1', '-c', pre + " select '@@OUT@@';" + sql], capture_output=True, text=True)
    if p.returncode:
        msg = re.search(r'ERROR:\s+(.*)', p.stderr); hint = re.search(r'HINT:\s+(.*)', p.stderr)
        return None, {'message': msg.group(1) if msg else p.stderr, 'hint': hint.group(1) if hint else None, 'code': 'P0001'}
    out = p.stdout.split('@@OUT@@', 1)[-1].strip()
    return (out or 'null'), None
class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Access-Control-Allow-Headers', '*'); self.send_header('Access-Control-Allow-Methods', '*'); super().end_headers()
    def do_OPTIONS(self): self.send_response(204); self.end_headers()
    def uid(self):
        a = self.headers.get('Authorization', '')
        try: return json.loads(base64.urlsafe_b64decode(a.split('.')[1] + '==')).get('sub')
        except Exception: return None
    def out(self, code, body):
        b = body.encode() if isinstance(body, str) else json.dumps(body).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        u = urlparse(self.path)
        if u.path.endswith('/config.js'):
            b = f'window.RIYESER_TEAM = {{ supabaseUrl: "http://127.0.0.1:{PORT}", supabaseKey: "test" }};'.encode()
            self.send_response(200); self.send_header('Content-Type', 'text/javascript'); self.end_headers(); self.wfile.write(b); return
        m = re.match(r'/rest/v1/(\w+)$', u.path)
        if not m: return super().do_GET()
        t = m.group(1); sel = '*'; where = []; order = ''; limit = ''
        for k, v in parse_qsl(u.query):
            if k == 'select': sel = v
            elif k == 'order': c, *d = v.split('.'); order = f' order by {c} {"desc" if "desc" in d else "asc"}'
            elif k == 'limit': limit = f' limit {int(v)}'
            else:
                op, val = v.split('.', 1); where.append(f"{k} {dict(eq='=', gte='>=', lte='<=', gt='>', lt='<')[op]} {q(val)}")
        cols = sel
        if 'workspaces(' in sel:
            inner = re.search(r'workspaces\(([^)]*)\)', sel).group(1)
            cols = re.sub(r',?\s*workspaces\([^)]*\)', '', sel) + ", (select json_build_object(" + ','.join(f"{q(c.strip())}, w.{c.strip()}" for c in inner.split(',')) + ") from public.workspaces w where w.id = workspace_id) as workspaces"
        sql = f"select coalesce(json_agg(x), '[]') from (select {cols} from public.{t}{' where ' + ' and '.join(where) if where else ''}{order}{limit}) x;"
        r, e = run(self.uid(), sql); self.out(400 if e else 200, e or r)
    def do_POST(self):
        u = urlparse(self.path); m = re.match(r'/rest/v1/rpc/(\w+)$', u.path)
        if not m: return self.out(404, {'message': 'not found'})
        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')
        args = ', '.join(f"{k} => {'null' if v is None else q(json.dumps(v) if isinstance(v, (dict, list)) else (str(v).lower() if isinstance(v, bool) else v))}" for k, v in body.items())
        r, e = run(self.uid(), f"select to_json(public.{m.group(1)}({args}));", self.headers.get('X-Test-IP') or '203.0.113.7'); self.out(400 if e else 200, e or r)
ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
