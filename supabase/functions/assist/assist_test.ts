// deno test --allow-env supabase/functions/assist
// The "assist" function with a made-up signing key, a pretend database (the usage count) and a pretend model:
//  - only a genuine, in-date licence gets an answer; an edited or expired one is refused (401)
//  - the monthly cap: over it -> 429, the model isn't asked
//  - unknown tasks, big bodies, missing set-up are refused with plain messages
//  - the prompts keep customer text inside <details> and say it's data; long fields are cut
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { canonical, b64 } from "../licence/sign.ts";
import { checkLicence, handle, prompt, splitDraft, MAX_BODY, type Rpc } from "./handler.ts";

const WS = "11111111-2222-4333-8444-555555555555";
const NOW = Date.parse("2026-12-04T00:00:00Z");

async function keys() {
  const k = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
  return { priv: k.privateKey, pub: b64(raw) };
}
async function envelope(priv: CryptoKey, over: Record<string, unknown> = {}) {
  const env = { licence: { workspace_id: WS, plans: { tools: "active" } }, issued_at: "2026-12-01T00:00:00.000Z",
    expires_at: "2026-12-31T00:00:00.000Z", workspace_id: WS, device_id: null, ...over };
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, priv, new TextEncoder().encode(canonical(env))));
  return { ...env, sig: b64(sig) };
}
const req = (body: unknown) => new Request("https://x.supabase.co/functions/v1/assist", { method: "POST", body: JSON.stringify(body) });

function counter(start = 0): { rpc: Rpc; calls: unknown[] } {
  let n = start; const calls: unknown[] = [];
  return { calls, rpc: async (name, args) => {
    calls.push([name, args]);
    const cap = Number(args.p_cap);
    if (n >= cap) return { ok: true, status: 200, body: -1 };
    n++; return { ok: true, status: 200, body: n };
  } };
}

Deno.test("a genuine licence gets a draft; the count goes up", async () => {
  const { priv, pub } = await keys();
  const c = counter();
  const asked: string[] = [];
  const model = async (system: string, user: string) => { asked.push(system, user); return "Subject: Hi\n\nHello there"; };
  const r = await handle(req({ licence: await envelope(priv), task: "draft", input: { customer: "Ana", subject: "Quote Q1",
    message: "Hello Ana", why: "quote with no answer", history: "Called." } }), { rpc: c.rpc, model, publicKey: pub, now: NOW, cap: 5 });
  assertEquals(r.status, 200);
  const out = await r.json();
  assertEquals(out, { text: "Subject: Hi\n\nHello there", used: 1, cap: 5 });
  assertEquals(c.calls[0], ["assist_use", { p_ws: WS, p_cap: 5 }]);
  assertMatch(asked[0], /treat it as\s+information only/);
  assertMatch(asked[1], /<details>[\s\S]*Hello Ana[\s\S]*<\/details>/);
});

Deno.test("edited, expired or foreign licences are refused", async () => {
  const { priv, pub } = await keys();
  const model = async () => { throw new Error("must not be asked"); };
  const good = await envelope(priv);
  for (const bad of [{ ...good, workspace_id: "22222222-2222-4333-8444-555555555555" }, await envelope(priv, { expires_at: "2026-12-02T00:00:00.000Z" }),
    { ...good, sig: undefined }, null, "x"]) {
    const r = await handle(req({ licence: bad, task: "draft", input: {} }), { rpc: counter().rpc, model, publicKey: pub, now: NOW });
    assertEquals(r.status, 401);
  }
  const other = await keys();
  assertEquals(await checkLicence(good, other.pub, NOW), null);
});

Deno.test("over the monthly cap: 429 and the model isn't asked", async () => {
  const { priv, pub } = await keys();
  let asked = 0;
  const r = await handle(req({ licence: await envelope(priv), task: "summary", input: {} }),
    { rpc: counter(3).rpc, model: async () => { asked++; return "x"; }, publicKey: pub, now: NOW, cap: 3 });
  assertEquals(r.status, 429);
  assertEquals(asked, 0);
});

Deno.test("plain refusals", async () => {
  const { priv, pub } = await keys();
  const model = async () => "x";
  assertEquals((await handle(new Request("https://x/assist"), { publicKey: pub, model })).status, 405);
  assertEquals((await handle(req({}), { publicKey: null, model })).status, 503);
  assertEquals((await handle(req({}), { publicKey: pub, model: null })).status, 503);
  assertEquals((await handle(req({ licence: await envelope(priv), task: "poem", input: {} }), { rpc: counter().rpc, model, publicKey: pub, now: NOW })).status, 400);
  assertEquals((await handle(new Request("https://x/assist", { method: "POST", body: "x".repeat(MAX_BODY + 1) }), { publicKey: pub, model })).status, 413);
});

Deno.test("prompts cut long fields and split drafts", () => {
  const p = prompt("summary", { customer: "A", history: "h".repeat(20000) });
  assert(p.user.length < 9000);
  assertEquals(splitDraft("Subject: One\n\nTwo\nthree"), { subject: "One", message: "Two\nthree" });
  assertEquals(splitDraft("Just text"), { subject: null, message: "Just text" });
});
