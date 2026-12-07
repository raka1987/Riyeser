// deno test supabase/functions/two-step-email — "Email me a code" against a pretend database, Resend and mailbox.
//  - not set up (no sender): 503, nothing asked of the database
//  - Resend: the person's own sign-in asks first; then the service role gets the code; the email holds it; "sent" recorded
//  - SMTP when only a mailbox is set up
//  - the database refuses (no password, too many, turned off): its words, nothing sent, the service role never asked
//  - sending fails: 502, "failed" recorded; the answer never holds the code or the full address
//  - no sign-in: 401; ping says which sender
import { assert, assertEquals, assertFalse, assertMatch } from "jsr:@std/assert@1";
import { handle, type Mail, masked, type Rpc } from "./handler.ts";

const URL_ = "https://x.supabase.co/functions/v1/two-step-email";
function world(o: { env?: Record<string, string>; refuse?: string; resendDown?: boolean } = {}) {
  const asMe: string[] = []; const svc: [string, Record<string, unknown>][] = []; const mails: Mail[] = []; const resend: Record<string, unknown>[] = [];
  const deps = {
    env: (k: string) => (o.env ?? { RESEND_API_KEY: "re_test", EMAIL_FROM: "info@riyeser.com" })[k],
    rpcAs: (req: Request): Rpc => async (name) => {
      asMe.push(`${name} ${req.headers.get("Authorization")}`);
      return o.refuse ? { ok: false, status: 400, body: { message: o.refuse } } : { ok: true, status: 200, body: { request: 41 } };
    },
    rpcService: (async (name, args) => { svc.push([name, args]); return name === "two_step_email_issue" ? { ok: true, status: 200, body: { to: "sam@sampletrading.example", code: "482913", minutes: 10 } } : { ok: true, status: 204, body: null }; }) as Rpc,
    fetch: (async (_u: string | URL | Request, init?: RequestInit) => { resend.push(JSON.parse(String(init?.body))); return new Response("{}", { status: o.resendDown ? 500 : 200 }); }) as typeof fetch,
    smtp: async (m: Mail) => { mails.push(m); },
  };
  const send = (auth = "Bearer user-token") => handle(new Request(`${URL_}/send`, { method: "POST", headers: auth ? { Authorization: auth } : {} }), deps);
  return { asMe, svc, mails, resend, send, deps };
}

Deno.test("not set up: nothing happens", async () => {
  const w = world({ env: {} }); const r = await w.send();
  assertEquals(r.status, 503); assertMatch((await r.json()).error, /aren't set up yet/);
  assertEquals(w.asMe.length + w.svc.length, 0);
});
Deno.test("Resend: the person asks, the service role gets the code, it's sent at once", async () => {
  const w = world(); const r = await w.send(); const b = await r.json();
  assertEquals(r.status, 200); assertEquals(b, { ok: true, to: "s•••@sampletrading.example" });
  assertEquals(w.asMe, ["two_step_email_request Bearer user-token"]);
  assertEquals(w.svc.map((x) => x[0]), ["two_step_email_issue", "two_step_email_sent"]);
  assertEquals(w.svc[1][1], { request: 41, sent: true });
  assertEquals(w.resend.length, 1); assertEquals(w.resend[0].to, ["sam@sampletrading.example"]);
  assertMatch(String(w.resend[0].subject), /^482913 is your Riyeser sign-in code$/); assertMatch(String(w.resend[0].text), /482 913/);
  assertEquals(w.resend[0].from, "Riyeser <info@riyeser.com>");
  assertFalse(JSON.stringify(b).includes("482913"));
});
Deno.test("SMTP when only a mailbox is set up", async () => {
  const w = world({ env: { SMTP_USER: "info@riyeser.com", SMTP_PASSWORD: "x" } }); const r = await w.send();
  assertEquals(r.status, 200); assertEquals(w.mails.length, 1); assertEquals(w.resend.length, 0); assertEquals(w.mails[0].from, "Riyeser <info@riyeser.com>");
});
Deno.test("the database refuses: its words, nothing sent", async () => {
  const w = world({ refuse: "Three codes have been sent in the last hour. Wait a while, or use your app or a backup code." }); const r = await w.send();
  assertEquals(r.status, 400); assertMatch((await r.json()).error, /^Three codes/);
  assertEquals(w.svc.length, 0); assertEquals(w.resend.length, 0);
});
Deno.test("sending fails: 502 and recorded as failed", async () => {
  const w = world({ resendDown: true }); const r = await w.send(); const b = await r.json();
  assertEquals(r.status, 502); assertEquals(w.svc[1][1], { request: 41, sent: false }); assert(!JSON.stringify(b).includes("482913"));
});
Deno.test("no sign-in; ping; masked", async () => {
  const w = world(); assertEquals((await w.send("")).status, 401); assertEquals(w.asMe.length, 0);
  const p = await (await handle(new Request(`${URL_}/ping`), w.deps)).json(); assertEquals(p.sender, "resend"); assert(p.ok);
  assertEquals(masked("priya@x.test"), "p•••@x.test");
});
