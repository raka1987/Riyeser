# Growth scoreboard

One row a week (Wednesdays). Real numbers come first: they come only from Riyeser HQ, through files the owner adds to
`ops/agents/growth/hq/`. GitHub counts are **estimates after taking out our own tests**, and include the owner testing
the Download buttons and bots. They are never customers.

## Weekly rows

| Week to | Real downloads (HQ) | New installs (HQ) | Downloads per install | Site visits (HQ) | Sign-ups / payments (HQ) | GitHub installer downloads, raw | minus our tests | = possibly real (estimate) | riyeser.com in Google | Listings drafted / submitted / live |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-09 | no HQ numbers yet | no HQ numbers yet | – | no HQ numbers yet | no HQ numbers yet | 1,866 | 1,726 | ~140 | not indexed | 3 / 0 / 0 |

## 2026-12-09 (first run)

**a, b. Real downloads, installs and traffic (HQ):** No new HQ numbers: please add this week's from HQ → Downloads and
HQ → Website traffic (Export CSV) to ops/agents/growth/hq/. (CLAUDE.md says HQ's Downloads page is hidden while
`APPS_ON` is off; the Website traffic export alone is fine until it's back.)

**c. GitHub, an estimate after taking out our own tests** (raka1987/riyeser-downloads, 2 to 9 Dec 2026):
- 19 releases were published this week, with 304 installer files between them. They have 1,866 installer downloads in
  total (versions.json and *.sig.json left out).
- Minus our own tests (raka1987/riyeser workflow desk-assistant-windows.yml, 96 runs since 2 Dec):
  - `central-install` jobs that ran: every Riyeser*-Setup.exe in the latest release at the time, **1,248**
  - `windows` jobs that ran: RiyeserTeam + RiyeserDeskAssistant, 2 each, **174**
  - about 1 download of each installer in each new release's first hour, **304**
  - total **1,726**
- **= about 140 possibly real** (this includes the owner testing the Download buttons and bots). It is not a count of
  customers.
- Limits: GitHub only gives running totals per file, so downloads this week of releases older than 2 Dec (1,737 in total,
  at any time) can't be dated and are left out. Next week's row will use the change in totals since this row.
- Most of these installers are no longer on the website: only Invoices and POS have Download buttons since the 9 Dec
  rebuild.

**d. In Google (WebSearch, 9 Dec 2026):** `site:riyeser.com` returns nothing from riyeser.com, and neither does a search
for "riyeser". riyeser.com does not appear for "POS software Australia small business free trial", "simple invoicing
software Windows sole trader Australia GST" or "free pdf viewer online no upload". Those results are Square, Capterra AU
and GetApp AU lists, Xero, Rounded and Smallpdf. **The site isn't in Google's index yet.** The site's code is ready for a
Google ownership tag (`GOOGLE_SITE_VERIFICATION` in build.mjs). Setting it up in Search Console and submitting
riyeser.com/sitemap.xml is the owner's step (Weekly SEO covers the site side).

**e. Listings:** 3 drafted (Capterra, AlternativeTo, SaaSHub), 0 submitted, 0 live.

**What the real numbers say:** none yet, so nothing can be concluded. The GitHub figure is mostly our own tests, and
Google doesn't know riyeser.com exists yet.
