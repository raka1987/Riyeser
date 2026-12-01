# Outside services: what each needs, and roughly what it costs

Owner's rule (1 Dec 2026): no new outside accounts, paid subscriptions or paid services without the owner's explicit OK.
Riyeser HQ is built on what Riyeser already has: Supabase, GitHub, Cloudflare and Riyeser's own programs. Where an
outside service is needed, HQ only has a **settings record** for it, under **Administration → Outside services**. The
record says what the service is for, what it needs and what it might cost. Nothing is connected until the owner approves
it and the account is set up.

The prices below are estimates for Riyeser's current size (December 2026). Check the provider's own pricing page before
you approve anything.

| Service | What it would do in HQ | Options | Rough cost | What it needs |
|---|---|---|---|---|
| Support email (in and out) | Team inbox, announcements, bounce and unsubscribe tracking (P3-006, P3-009, P3-025) | Postmark, Resend or Amazon SES | US$0–15 a month at low volume; free tiers exist | A sending domain (for example `mail.riyeser.com`) with SPF, DKIM and DMARC records in Cloudflare, an inbound webhook secret in Supabase, and the owner's choice of provider |
| AI insights | Suggestions from account figures, each showing its evidence (P3-002) | Anthropic API (Claude) | Usage-based; set a hard monthly cap first, for example US$20 | An API key in Supabase secrets, a spending cap, and the owner's rules on what data it may read (account figures only) |
| Website search performance | Search Console figures and broken-link reports in Website management (P3-028) | Google Search Console | Free | riyeser.com verified in Search Console (a DNS record), plus a read-only service account |
| Ad spend import | Cost per sign-up in Marketing & acquisition (P3-005) | Google Ads or Meta Ads exports | Free to import; the ads cost whatever you spend | A monthly CSV export (simplest) or API access, plus the owner's choice of attribution: first-touch or last-touch, and over how many days |
| Provider costs import | Cost per product in Profitability (P3-008) | Supabase, Cloudflare, GitHub and PayPal invoices | Free | Monthly invoices or CSV exports, plus the owner's rule for splitting shared costs |
| Live chat on riyeser.com | Customers chat with support (P3-024) | Built into Riyeser Link (free), or a provider such as Crisp | Built in: free. A provider: from about US$25 a month | The owner's choice. Built in uses Riyeser Link, which Riyeser already runs. |
| Point-in-time recovery | Brings the recovery point down from 6 hours to minutes | Supabase add-on | Check the Supabase pricing page; it's a paid add-on on the Pro plan | Only worth it once many paying customers rely on Riyeser. The 6-hourly backups cover the current target (ops/RUNBOOK.md). |
| Staging Edge Functions | PayPal sandbox, download and licence checks on staging (P3-021) | Riyeser's own functions, deployed to the staging project | Free on the staging project's plan | `SUPABASE_ACCESS_TOKEN`, plus PayPal **sandbox** keys only. Never live keys on staging. |

## Built without outside services (no cost)

These use only what Riyeser already has:

- **Records:** incidents and the public status page (riyeser.com/status/), known issues, bugs and releases, tasks and
  handover, privacy requests, restore requests, suppliers and policies, feedback and requests.
- **Pages:** notifications, Backups & recovery, and Sandbox & status.

The records live in the Riyeser Link database (`hq_records`), and every change is in the HQ history.

## Still waiting on an owner decision (no cost, but a policy)

- How long each kind of record is kept (retention), with legal advice for each country.
- What usage information the programs may send, with consent: product, version, a pseudonymous install ID. This is
  needed for Customer health, Downloads & adoption, and the Product catalogue's "versions in use".
- Referral and partner terms, and commission rates.
- Targets to track on Targets & calendar.
