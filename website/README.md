# riyeser.com

The Riyeser website: a home page, a page per product (Riyeser Invoices and Riyeser POS), Pricing, Terms, a 404 page
and the status page, plus the account page (/account/), Riyeser HQ (/hq/) and Invoices online (/invoices/).

- **Products**: `content/products.mjs` is the one list the site is built from (menu, home, `products/<id>.html`,
  `pricing.html`, the sitemap). Add a product there; launch it with `status: 'available'`.
- **Edit**: page text and layout live in `build.mjs`; styling in `assets/site-new.css` (shared colours in
  `tokens.json`, written to `assets/tokens.css` by `node website/tokens.mjs`); screenshots in `assets/inv/` and
  `assets/pos/`; product icons in `assets/icons/`. `content/versions.mjs` holds the release written to `versions.json`.
- **Logo**: the wordmark ("Riyeser." with the swoosh) is `assets/logo-wordmark.svg`; the header and footer draw it inline.
  Emails use `assets/logo-wordmark.png`. The site icon is `assets/favicon.svg` (and the .ico/.png sizes next to it).
- **Old addresses**: every page of the old site is listed in `old-addresses.json` and forwards to its new page or the home page.
- **Search engines**: set `GOOGLE_SITE_VERIFICATION` / `BING_SITE_VERIFICATION` when building (or put the codes in
  `VERIFY` in `build.mjs`) to add the ownership tags to the home page.
- **Contact address** used on the site: info@riyeser.com (`EMAIL` in `build.mjs`).

## Building and publishing

- `node website/build-combined.mjs` builds riyeser.com into `website/public`: this website at `/` (`build.mjs`), the
  account page at `/account/` (from `website/team`, with forwarding copies at `/link/` and `/team/`), Riyeser HQ at
  `/hq/` and Invoices online at `/invoices/`. It's the only build that is published.
- `node website/check-release.mjs` (or `npm run check` in website/) checks the combined build before it's published: the
  routes, every local link and file in every page, size budgets, and (with `REQUIRE_MINIFY=1`, as Publish website runs
  it) that scripts and styles are minified. Run `npm ci` in website/ first so terser and csso are installed.
- **Publish**: Actions → *Publish website* → *Run workflow* (the workflow lives on `main`; it builds this folder from
  `module/desk-assistant`). Its *target* is this code repository's Pages (`code-repo`, for now) or the public
  `riyeser-downloads` repository's `gh-pages` branch (`downloads-repo`: `docs/GOING-PRIVATE.md` on `main`).
- **Use riyeser.com**: at your domain registrar add `A` records for `@` → 185.199.108.153, 185.199.109.153,
  185.199.110.153, 185.199.111.153 and a `CNAME` for `www` → `raka1987.github.io`; then in Settings → Pages enter
  `riyeser.com` and tick *Enforce HTTPS*.
- **Download buttons** point to `https://github.com/raka1987/riyeser-downloads/releases/latest/download/<file>` (the
  public downloads repository); each release must include `RiyeserInvoices-Setup.exe` and `RiyeserPOS-Setup.exe`.
- Browser checks of the whole built site: `test-site-audit.js` (every page at six widths) and `test-mobile.js` (phone
  width and 200% zoom). Serve `website/public` on port 8090 (or set `SITE_URL`) and run them with node.
