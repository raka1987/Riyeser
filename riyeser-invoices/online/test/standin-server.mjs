// Test only: a stand-in for Riyeser online (Supabase): sign-in with an optional two-step code, and /rest/v1/rpc/*
// calls run as the signed-in person on a real PostgreSQL holding invoices-online.sql.
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';

const SIGS = {
  inv_my_businesses: () => 'public.inv_my_businesses()',
  inv_pull: () => "public.inv_pull((:'args'::jsonb->>'ws')::uuid, (:'args'::jsonb->>'since')::bigint, coalesce((:'args'::jsonb->>'max_items')::int, 1000))",
  inv_push: () => "public.inv_push((:'args'::jsonb->>'ws')::uuid, :'args'::jsonb->>'device', :'args'::jsonb->'records', coalesce(:'args'::jsonb->'settings', '[]'))",
  inv_create_business: () => "public.inv_create_business(:'args'::jsonb->>'name', coalesce(:'args'::jsonb->>'your_name', ''))",
  inv_team: () => "public.inv_team((:'args'::jsonb->>'ws')::uuid)",
  inv_accept_invite: () => "public.inv_accept_invite((:'args'::jsonb->>'ws')::uuid)",
  inv_invite: () => "public.inv_invite((:'args'::jsonb->>'ws')::uuid, :'args'::jsonb->>'email', coalesce(:'args'::jsonb->>'name', ''), :'args'::jsonb->>'role')",
  inv_cancel_invite: () => "public.inv_cancel_invite((:'args'::jsonb->>'ws')::uuid, :'args'::jsonb->>'email')",
  inv_set_user: () => "public.inv_set_user((:'args'::jsonb->>'ws')::uuid, (:'args'::jsonb->>'person')::uuid, :'args'::jsonb->>'role', :'args'::jsonb->>'name')",
  inv_remove_user: () => "public.inv_remove_user((:'args'::jsonb->>'ws')::uuid, (:'args'::jsonb->>'person')::uuid)",
  inv_set_plan: () => "public.inv_set_plan((:'args'::jsonb->>'ws')::uuid, :'args'::jsonb->>'plan', coalesce((:'args'::jsonb->>'extra_users')::int, 0))",
  inv_reserve_numbers: () => "public.inv_reserve_numbers((:'args'::jsonb->>'ws')::uuid, :'args'::jsonb->>'series', (:'args'::jsonb->>'how_many')::int, coalesce((:'args'::jsonb->>'at_least')::int, 1))",
};
const tok = (o) => `x.${Buffer.from(JSON.stringify(o)).toString('base64url')}.y`;
const claims = (t) => { try { return JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString()); } catch { return null; } };

export function standin({ pg, db, users }) {
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const url = new URL(req.url, 'http://x');
    const send = (status, o) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const bearer = claims((req.headers.authorization || '').replace('Bearer ', ''));
    if (url.pathname === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'password') {
        const u = users.find((x) => x.email === body.email && x.password === body.password);
        if (!u) return send(400, { error_description: 'Invalid login credentials' });
        return send(200, { access_token: tok({ sub: u.id, aal: 'aal1' }), refresh_token: `r-${u.id}`, expires_in: 3600, user: { id: u.id, email: u.email, factors: u.totp ? [{ id: 'f1', status: 'verified', factor_type: 'totp' }] : [] } });
      }
      const id = String(body.refresh_token || '').slice(2); const u = users.find((x) => x.id === id);
      return u ? send(200, { access_token: tok({ sub: u.id, aal: 'aal2' }), refresh_token: `r-${u.id}`, expires_in: 3600, user: { id: u.id, email: u.email } }) : send(400, { error: 'bad refresh' });
    }
    if (/^\/auth\/v1\/factors\/.+\/challenge$/.test(url.pathname)) return send(200, { id: 'c1' });
    if (/^\/auth\/v1\/factors\/.+\/verify$/.test(url.pathname)) {
      if (body.code !== '123456') return send(400, { msg: 'Invalid TOTP code entered' });
      return send(200, { access_token: tok({ sub: bearer.sub, aal: 'aal2' }), refresh_token: `r-${bearer.sub}`, expires_in: 3600, user: { id: bearer.sub } });
    }
    const m = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname);
    if (m && SIGS[m[1]]) {
      if (!bearer?.sub) return send(401, { message: 'JWT required' });
      calls.push(m[1]);
      const sql = `begin; set local role authenticated; select set_config('request.jwt.claims', :'claims', true);\nselect ${SIGS[m[1]]()};\ncommit;\n`;
      try {
        const out = execFileSync('psql', [...pg.split(' '), '-d', db, '-v', 'ON_ERROR_STOP=1', '-qtA', '-v', `claims=${JSON.stringify({ sub: bearer.sub, role: 'authenticated' })}`, '-v', `args=${JSON.stringify(body)}`], { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
        return send(200, JSON.parse(out.trim().split('\n').filter(Boolean).pop()));
      } catch (e) { return send(400, { message: String(e.stderr || e.message).replace(/^.*ERROR:\s*/s, '').split('\n')[0] }); }
    }
    send(404, { message: 'not found' });
  });
  return { server, calls };
}
