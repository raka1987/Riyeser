// The "two-step-email" Edge Function (index.ts serves this): "Can't use your app? Email me a code" for two-step sign-in,
// sent at once (the email outbox only goes every 10 minutes, too slow for a sign-in code).
//
//   GET  /functions/v1/two-step-email/ping   -> { ok, version, sender: "resend" | "smtp" | null }   (no sign-in)
//   POST /functions/v1/two-step-email/send   (the person's own Supabase sign-in, after their password)
//                                            -> { ok: true, to: "s•••@example.com" } or { error }
//
// How (website/team/team-chat.sql on module/desk-assistant, "Easier two-step"):
//   1. two_step_email_request() AS THE PERSON: the database checks everything with their real sign-in (password used,
//      authenticator app on, the business allows email codes, sending is switched on, not just after a password reset,
//      one a minute, three an hour) and hands back only a request number.
//   2. two_step_email_issue(request) with the service role: the 6-number code and the address (once, within 2 minutes).
//      Only a SHA-256 of the code is kept; the person types it on the same sign-in within 10 minutes.
//   3. The email goes now: Resend (RESEND_API_KEY and EMAIL_FROM) or a mailbox over SMTP (SMTP_USER and SMTP_PASSWORD,
//      e.g. info@riyeser.com on Namecheap Private Email; SMTP_HOST / SMTP_PORT default mail.privateemail.com / 465).
//   4. two_step_email_sent(request, ok) with the service role.
// Never logs or returns the code, the address in full, or any secret.
//
// Function secrets (supabase secrets set, or the deploy workflow copies the GitHub secrets of the same names that the
// HQ jobs use): RESEND_API_KEY + EMAIL_FROM, or SMTP_USER + SMTP_PASSWORD (+ SMTP_HOST, SMTP_PORT, EMAIL_FROM).
// Without them: "Email codes aren't set up yet" and nothing is sent. Riyeser only shows the option once the HQ owner
// sets hq_settings 'two_step.email' = 'on' (docs/security/easier-two-step.md on module/desk-assistant).

export type Env = (name: string) => string | undefined;
export type Rpc = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; status: number; body: unknown }>;
export interface Mail { from: string; to: string; subject: string; text: string; html: string }
export interface Deps {
  env?: Env;
  rpcAs?: (req: Request) => Rpc;     // the database as the person who called
  rpcService?: Rpc;                  // the database as the service role
  fetch?: typeof fetch;              // Resend's API (a fake one in the tests)
  smtp?: (mail: Mail, env: Env) => Promise<void>;   // a mailbox over SMTP (a fake one in the tests)
}

export const VERSION = "2026-12-05";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

function rpcWith(apikey: string, auth: string, env: Env): Rpc {
  const url = env("SUPABASE_URL") ?? "";
  return async (name, args) => {
    const r = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: "POST", headers: { apikey, Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify(args),
    });
    let body: unknown = null;
    try { body = await r.json(); } catch { /* not JSON */ }
    return { ok: r.ok, status: r.status, body };
  };
}
const defaultRpcAs = (env: Env) => (req: Request): Rpc =>
  rpcWith(req.headers.get("apikey") || env("SUPABASE_ANON_KEY") || "", req.headers.get("Authorization") ?? "", env);
const defaultRpcService = (env: Env): Rpc => { const k = env("SUPABASE_SERVICE_ROLE_KEY") ?? ""; return rpcWith(k, `Bearer ${k}`, env); };

/** Which way email goes: Resend first (as the HQ jobs do), then a mailbox over SMTP, else none. */
export function sender(env: Env): "resend" | "smtp" | null {
  if ((env("RESEND_API_KEY") ?? "").trim() && (env("EMAIL_FROM") ?? "").trim()) return "resend";
  if ((env("SMTP_USER") ?? "").trim() && (env("SMTP_PASSWORD") ?? "").trim()) return "smtp";
  return null;
}
const fromOf = (env: Env) => {
  const f = ((env("EMAIL_FROM") ?? "").trim() || (env("SMTP_USER") ?? "").trim());
  return f.includes("<") ? f : `Riyeser <${f}>`;
};
/** s•••@example.com: enough to know which mailbox to look in. */
export const masked = (a: string) => { const [u, d] = String(a).split("@"); return d ? `${u.slice(0, 1)}•••@${d}` : "your email"; };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** The email: the code in the subject too, so a phone's notification shows it. Plain words; no links to click. */
export function message(to: string, code: string, minutes: number, from: string): Mail {
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  const text = `Your Riyeser sign-in code is ${spaced}.\n\nType it on the screen where you asked for it. It works once, for ${minutes} minutes.\n\n`
    + `Didn't ask for it? Someone may know your password. Change your password now (Settings → Sign-in and security), and tell your business's owner.\n\nRiyeser`;
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#1f2937;max-width:480px">`
    + `<p>Your Riyeser sign-in code is</p><p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:8px 0 16px">${esc(spaced)}</p>`
    + `<p>Type it on the screen where you asked for it. It works once, for ${minutes} minutes.</p>`
    + `<p style="color:#6b7280">Didn't ask for it? Someone may know your password. Change your password now (Settings → Sign-in and security), and tell your business's owner.</p><p>Riyeser</p></div>`;
  return { from, to, subject: `${code} is your Riyeser sign-in code`, text, html };
}

async function sendResend(mail: Mail, env: Env, f: typeof fetch, key: string) {
  const r = await f("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ from: mail.from, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
}
async function sendSmtp(mail: Mail, env: Env) {
  const nodemailer = (await import("npm:nodemailer@6.9.16")).default;
  const port = Number(env("SMTP_PORT") || 465);
  const t = nodemailer.createTransport({ host: env("SMTP_HOST") || "mail.privateemail.com", port, secure: port === 465,
    auth: { user: env("SMTP_USER"), pass: env("SMTP_PASSWORD") }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  await t.sendMail(mail);
}

const errText = (b: unknown) => {
  const m = b && typeof b === "object" ? String((b as Record<string, unknown>).message ?? "") : "";
  return m && m.length < 300 ? m : "That didn't work. Try again, or use your app or a backup code.";
};

export async function handle(req: Request, deps: Deps = {}): Promise<Response> {
  const env: Env = deps.env ?? ((k) => Deno.env.get(k));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  if (req.method === "GET" && path.endsWith("/ping")) return json(200, { ok: true, version: VERSION, sender: sender(env) });
  if (req.method !== "POST" || !path.endsWith("/send")) return json(404, { error: "Not found" });
  if (!/^Bearer\s+\S+/.test(req.headers.get("Authorization") ?? "")) return json(401, { error: "Sign in with your password first." });
  const via = sender(env);
  if (!via) return json(503, { error: "Email codes aren't set up yet. Use your app or a backup code." });

  // 1. as the person: every check, with their own sign-in
  const asMe = (deps.rpcAs ?? defaultRpcAs(env))(req);
  const r1 = await asMe("two_step_email_request", {});
  const request = r1.ok && r1.body && typeof r1.body === "object" ? Number((r1.body as Record<string, unknown>).request) : NaN;
  if (!r1.ok || !Number.isInteger(request)) return json(r1.status === 401 ? 401 : 400, { error: errText(r1.body) });
  // 2. the service role: the code and the address
  const svc = deps.rpcService ?? defaultRpcService(env);
  const r2 = await svc("two_step_email_issue", { request });
  const issued = (r2.body ?? {}) as Record<string, unknown>;
  const to = String(issued.to ?? ""); const code = String(issued.code ?? "");
  if (!r2.ok || !/^[^@\s]+@[^@\s]+$/.test(to) || !/^\d{6}$/.test(code)) return json(500, { error: "That didn't work. Try again, or use your app or a backup code." });
  // 3. send now
  let sent = true;
  try {
    const mail = message(to, code, Number(issued.minutes) || 10, fromOf(env));
    if (via === "resend") await sendResend(mail, env, deps.fetch ?? fetch, `riyeser-2step-${request}`);
    else await (deps.smtp ?? sendSmtp)(mail, env);
  } catch (e) {
    sent = false;
    console.log(`two-step email ${request}: not sent (${via}: ${String((e as Error)?.message ?? e).slice(0, 80).replace(/[^\w .:-]/g, "")})`);
  }
  await svc("two_step_email_sent", { request, sent }).catch(() => null);
  return sent ? json(200, { ok: true, to: masked(to) }) : json(502, { error: "The email couldn't be sent just now. Try again in a minute, or use your app or a backup code." });
}
