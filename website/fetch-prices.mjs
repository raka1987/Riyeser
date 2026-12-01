// Fetches the public price list (the newest prices published in HQ, Products & Pricing) into price-manifest.json,
// which prices.mjs reads, so the website shows what new buyers are charged (FIX-02). Publish website runs it before
// building; run it yourself to refresh the copy in the repository:
//   node website/fetch-prices.mjs            (needs internet; reads the database address from team/config.js)
// It only replaces the file when the answer passes the same checks prices.mjs makes; anything wrong -> exit 1.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkManifest } from './prices.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const cfg = readFileSync(join(ROOT, 'team', 'config.js'), 'utf8');
const url = process.env.PRICES_SUPABASE_URL || (cfg.match(/supabaseUrl:\s*"([^"]+)"/) || [])[1];   // the override is for tests
const key = (cfg.match(/supabaseKey:\s*"([^"]+)"/) || [])[1];
if (!url || !key) { console.error('team/config.js has no Supabase address and key'); process.exit(1); }
const res = await fetch(`${url}/rest/v1/rpc/published_prices`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{}' });
if (!res.ok) { console.error(`published_prices: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`); process.exit(1); }
const m = await res.json();
const problems = checkManifest(m);
if (problems.length) { console.error(`The price list from the database isn't usable:\n- ${problems.join('\n- ')}`); process.exit(1); }
writeFileSync(join(ROOT, 'price-manifest.json'), JSON.stringify(m, null, 2) + '\n');
// Phase 4: which products HQ lists on the website (published_catalogue: product ids and listed/hidden only)
const cr = await fetch(`${url}/rest/v1/rpc/published_catalogue`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{}' });
if (cr.ok) {
  const c = await cr.json();
  const okC = c && c.schema === 1 && Array.isArray(c.products) && c.products.every((x) => /^[a-z0-9-]{1,40}$/.test(x.id) && ['listed', 'hidden'].includes(x.listing));
  if (!okC) { console.error('The product listing from the database isn\'t usable.'); process.exit(1); }
  writeFileSync(join(ROOT, 'catalogue-manifest.json'), JSON.stringify({ schema: 1, generated_at: c.generated_at, products: c.products }, null, 2) + '\n');
  console.log(`catalogue-manifest.json: ${c.products.filter((x) => x.listing === 'hidden').length} product(s) hidden by HQ.`);
} else if (cr.status === 404) console.log('published_catalogue isn\'t in the database yet (run Update the Riyeser Link database): every product stays listed.');
else { console.error(`published_catalogue: HTTP ${cr.status}`); process.exit(1); }
console.log(`price-manifest.json: version ${m.version} (published ${m.published_at}): Pro Tools US$${m.plans.pro.list} (founding US$${m.plans.pro.founding}), Business Suite US$${m.plans.business.list} (founding US$${m.plans.business.founding})`);
