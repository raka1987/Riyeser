/* Riyeser Link Chat (formerly Riyeser Team): chat for a business. Channels, direct messages, live updates and unread counts.
   Served at riyeser.com/account/ and, unchanged, at its old address riyeser.com/team/ (older desktop apps and links).
   Runs on its own Supabase project (config.js, database in team-chat.sql). With ?demo, or before it's
   set up, it runs on sample data in this browser only, so anyone can try it. */
(() => {
  'use strict';
  // Owner, 9 Dec 2026: "delete all other apps besides Invoices and POS". Riyeser Link Chat's chat, calls, desk phones
  // (Riyeser Link Office), ring groups, the booking page and website connections were deleted from this file (they're
  // in git history). What's left: logging in and signing up, the customer portal, and the account's own pages.
  // Owner, 9 Dec 2026: "remove apps, we're going to start fresh, all new". While Riyeser is rebuilt, no programs, plans,
  // downloads or billing are shown on the older home (APPS_ON). window.__RIYESER_APPS_ON is for the tests of those
  // screens only (team/test/apps-on.js), set before the page loads.
  const APPS_ON = window.__RIYESER_APPS_ON === true;
  const CFG = window.RIYESER_TEAM || {};
  const CONFIGURED = !!(CFG.supabaseUrl && CFG.supabaseKey);
  const params = new URLSearchParams(location.search);
  // A link from one of our account emails (Supabase): #access_token=…&type=signup (confirm your email), type=recovery
  // (reset your password), or #error_code=otp_expired&error_description=… when the link is old or was used already.
  // Read now: the log-in library takes these out of the address as it signs in.
  const AUTH = (() => { const h = new URLSearchParams(location.hash.replace(/^#/, '')); const type = h.has('access_token') ? (h.get('type') || '') : '';
    return { type, recovery: type === 'recovery', confirmed: ['signup', 'email_change', 'invite'].includes(type),
      error: h.has('access_token') ? '' : (h.get('error_code') || h.get('error') || params.get('error_code') || ''), errorText: h.get('error_description') || params.get('error_description') || '' }; })();
  const DEMO = params.has('demo') || !CONFIGURED;
  const $app = document.getElementById('app');
  // Prices are in US dollars a month per business (the full list is on riyeser.com/pricing.html, from website/prices.mjs).
  // PRICE is the same list as PRICE in website/prices.mjs and riyeser_price() in team-chat.sql (pay-test.js checks they agree).
  // Pricing v4 (1 Dec 2026): two plans. Any program of a plan comes with the whole plan; 5 users included in each, then
  // US$5 a user; POS 2 registers included. Founding price (the first 500 businesses, for their first 12 months), else the list price.
  const PRICE = { plan_pro: 29, plan_business: 49, plan_pro_founding: 15, plan_business_founding: 25, founding_places: 500, users_included: 5, extra_user: 5, tills_included: 2, extra_till: 15, extra_company: 10 };
  const PLANS = [
    { id: 'pro', name: 'Pro Tools', mods: ['basic', 'estimate', 'as_built', 'pro_assets', 'pro_desk', 'pro_sign', 'pro_inspect', 'pro_vault', 'pro_reports', 'pro_fleet', 'pro_compliance', 'pro_automate', 'pro_draw'], has: 'Invoices, Accounting Basics, PDF, Documents and Riyeser Estimate, plus Assets, Inspect, Sign, Vault and 6 more Windows programs (coming soon)' },
    { id: 'business', name: 'Business Suite', mods: ['plus', 'bookings', 'calls', 'payroll', 'pos'], has: 'Accounting Plus, Bookings, Riyeser Link Chat, Payroll and POS' }];
  const planOfMod = (m) => PLANS.find((p) => p.id === m || p.mods.includes(m)) || null;
  const planPrice = (id, founding = true) => PRICE[`plan_${id}${founding ? '_founding' : ''}`];
  const GB = 1073741824;
  const usd = (n) => `US$${n % 1 ? n.toFixed(2) : n}`;
  // One log-in for riyeser.com (owner, 9 Dec 2026: "once logged in it goes to My Apps, from there we choose the application
  // to start but we shouldn't need to log in again"). Invoices online (/invoices/) reads and refreshes this same session.
  // It's kept only until the browser is closed (sessionStorage), unless "Keep me logged in on this device" was ticked
  // (riyeser.remember, 30 days at most); then it's in localStorage. A session older copies kept for good is forgotten.
  const REMEMBER_KEY = 'riyeser.remember';
  const remembered = () => { try { const r = JSON.parse(localStorage.getItem(REMEMBER_KEY) || 'null'); return !!(r && Number(r.until) > Date.now()); } catch { return false; } };
  const rememberMe = (on) => { try { if (on) localStorage.setItem(REMEMBER_KEY, JSON.stringify({ until: Date.now() + 30 * 864e5 })); else localStorage.removeItem(REMEMBER_KEY); } catch { /* private mode */ } };
  const SESSION_STORE = {
    getItem: (k) => { try { if (!remembered()) { localStorage.removeItem(k); return sessionStorage.getItem(k); } return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch { return null; } },
    setItem: (k, v) => { try { if (remembered()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); } else { sessionStorage.setItem(k, v); localStorage.removeItem(k); } } catch { /* private mode */ } },
    removeItem: (k) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch { /* private mode */ } },
  };
  // This page's own folder (/account/; the old /link/ and /team/ forward here), so logging out and the demo stay where they are.
  const HERE = location.pathname.replace(/[^/]*$/, '') || '/account/';
  // Emails (confirm, reset password, change email) come back through /link/, the address Riyeser online already allows;
  // it forwards to /account/ with the query and the log-in tokens.
  const AUTH_RETURN = location.origin + '/link/';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // The Riyeser wordmark (assets/logo-wordmark.svg, the same paths, drawn inline): the letters take the text colour,
  // the swoosh is brand blue (lighter on dark backgrounds, see .wm-sw in the CSS). wordmark(false) when a link around it carries the name.
  const WM_SW = 'M2 29C62 15 172 8 266 11C178 15 78 23 7 41Z';
  const WM_WORD = 'M-0.3 0H20L23.7 -22.8H33.2L40.3 0H61L52.1 -27.1C60 -31.3 65.2 -38.3 66.7 -47.4C69.2 -62.9 60 -72.8 42.6 -72.8H11.7ZM26.4 -38.5 29.3 -56.2H38.4C44.5 -56.2 47.8 -52.7 46.9 -47.4C46 -42 41.5 -38.5 35.4 -38.5ZM65 0H84.6L93.1 -51.6H73.6ZM84 -55.8C89.6 -55.8 94.7 -60 95.6 -65.3C96.5 -70.7 92.8 -74.9 87.2 -74.9C81.5 -74.9 76.5 -70.7 75.6 -65.3C74.7 -60 78.4 -55.8 84 -55.8ZM90.1 20.4H103.4C112.7 20.4 118.2 16.6 123.6 6.5L155 -51.6H134.1L123.8 -29.7C122.2 -26.4 120.7 -23 119.2 -19.6C118.9 -23 118.5 -26.4 118.1 -29.7L115.2 -51.6H95.7L106.9 0L106.5 0.8C104.7 4.3 104 5.6 100.4 5.6H92.6ZM176 1.2C191.1 1.2 200.6 -6.2 204.3 -17.6H186.5C185.5 -14.5 183 -12.5 177.6 -12.5C171.5 -12.5 169.8 -15.1 169.8 -19.6C192.2 -19.9 206.2 -21.8 206.2 -35.6C206.2 -47.4 196 -52.7 183.6 -52.7C166.7 -52.7 154.1 -42.7 151.3 -25.8C148.4 -8.1 158.4 1.2 176 1.2ZM171.2 -31.1C172.2 -35.4 174.5 -39 181.5 -39C185.9 -39 188.4 -37.6 188.4 -35.4C188.4 -33 185.7 -31.5 171.2 -31.1ZM231.1 1.3C247.3 1.3 259 -7.3 259 -18.6C259 -25.5 254.4 -29.4 244.5 -31.2L233.8 -33C231.4 -33.4 230.3 -34.3 230.3 -35.7C230.3 -38 233.1 -39.7 236.8 -39.7C240.7 -39.7 242.9 -37.7 242.6 -34.4H260.4C260.5 -35.3 260.6 -36.3 260.6 -37.1C260.6 -46.6 251.7 -52.6 237.4 -52.6C221.5 -52.6 210.5 -44.9 210.5 -33.6C210.5 -26.3 215.5 -21.5 224.9 -20L234.3 -18.4C237.5 -17.9 238.8 -17 238.8 -15.5C238.8 -13.3 235.8 -11.7 231.9 -11.7C227.8 -11.7 225.5 -13.5 225.6 -16.8H206.5V-16.4C206.5 -5.6 216.6 1.3 231.1 1.3ZM287.5 1.2C302.6 1.2 312.1 -6.2 315.9 -17.6H298C297.1 -14.5 294.5 -12.5 289.2 -12.5C283 -12.5 281.3 -15.1 281.3 -19.6C303.8 -19.9 317.7 -21.8 317.7 -35.6C317.7 -47.4 307.5 -52.7 295.1 -52.7C278.2 -52.7 265.6 -42.7 262.8 -25.8C259.9 -8.1 270 1.2 287.5 1.2ZM282.8 -31.1C283.7 -35.4 286 -39 293.1 -39C297.5 -39 300 -37.6 300 -35.4C300 -33 297.2 -31.5 282.8 -31.1ZM317.7 0H337.3L341.4 -24.7C342.5 -31.6 347.1 -35.9 353.2 -35.9H360.3L362.9 -51.6H358C350.9 -51.6 346.8 -49.1 343.8 -42.2H343.7L345.2 -51.6H326.3ZM369.8 0.9C374.9 0.9 379.6 -3 380.5 -8C381.5 -14.2 377.3 -19.4 371.2 -19.4C366.1 -19.4 361.4 -15.5 360.5 -10.5C359.5 -4.2 363.7 0.9 369.8 0.9Z';
  const wordmark = (named = true) => `<svg class="wm" viewBox="-3 -78 388 121" ${named ? 'role="img" aria-label="Riyeser"' : 'aria-hidden="true"'} focusable="false"><path class="wm-sw" fill="#0b5cff" d="${WM_SW}"/><path fill="currentColor" d="${WM_WORD}"/></svg>`;
  const COLOURS = ['#2563eb', '#15803d', '#b45309', '#9333ea', '#dc2626', '#0e7490', '#be185d', '#4d7c0f', '#7c3aed', '#0f766e'];   // M21: white initials >= 4.5:1
  const colourOf = (id) => COLOURS[[...String(id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % COLOURS.length];
  const initials = (n) => (String(n || '').trim().split(/\s+/).map((w) => (w.match(/[\p{L}\p{N}]/u) || [''])[0]).join('').slice(0, 2) || '?').toUpperCase();   // M9: letters and numbers only
  const av = (id, name, cls = '') => `<span class="av ${cls}" style="background:${colourOf(id)}" aria-hidden="true">${esc(initials(name))}</span>`;
  const plainError = (e) => {
    const m = (e && (e.message || e.error_description || e.msg)) || String(e); const code = String((e && (e.code || e.error_code)) || '');
    if (/Invalid login/i.test(m)) return 'That email or password isn\'t right.';
    if (/Email not confirmed/i.test(m)) return 'Please confirm your email first: open the link we emailed you, then log in.';
    if (/already registered/i.test(m)) return 'There\'s already an account with that email. Log in instead.';
    if (/Password should be/i.test(m)) return 'Choose a password of at least 8 characters.';
    if (/should be different from the old|same_password/i.test(m + ' ' + code)) return 'That\'s the password you have now. Choose a different one.';
    // Supabase's sender stops after a few emails an hour ("email rate limit exceeded"), or can't send at all
    if (/email rate limit|over_email_send_rate_limit|error sending .*email|email_send|smtp/i.test(m + ' ' + code)) return 'We couldn\'t send the email just now. Try again in a few minutes or contact info@riyeser.com';
    if (/over_request_rate_limit|request rate limit|for security purposes, you can only request/i.test(m + ' ' + code)) return 'Too many tries just now. Wait a minute, then try again.';
    if (/friendly name .* already exists|mfa_factor_name_conflict/i.test(m + ' ' + code)) return 'Two-step log-in couldn\'t start just now. Close this box and press Enable two-factor authentication again.';
    if (/Signups not allowed/i.test(m)) return 'New accounts aren\'t open yet. Ask Riyeser to turn on sign-ups.';
    if (/Invalid TOTP|mfa_verification_failed|expired/i.test(m)) return 'That code isn\'t right. Type the 6 numbers your authenticator app shows now (they change every 30 seconds).';
    if (/created_by_fkey|JWT|sub claim/i.test(m)) return 'Your log-in has ended. Log out, then log in again.';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'Can\'t reach Riyeser Link Chat. Check your internet connection and try again.';
    if (/PGRST202|Could not find the function/i.test(m)) return 'This part of Riyeser is still being switched on. Use Get help for now.';
    return m;
  };

  // ------------------------------------------------------------------ the online service (Supabase)
  function onlineBackend() {
    const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, storageKey: 'riyeser.team.session', storage: SESSION_STORE } });
    const ok = ({ data, error }) => { if (error) throw error; return data; };
    const billingRpc = async (fn, args, users, tills) => {
      const r = await sb.rpc(fn, { ...args, users: users || null, tills: tills || 1 });
      if (r.error && /could not find|does not exist|PGRST202/i.test(`${r.error.code || ''} ${r.error.message || ''}`)) return ok(await sb.rpc(fn, args));
      return ok(r);
    };
    let sub = null; let sub2 = null;
    // Parts of this release's team-chat.sql that a database may not have yet: those calls give null and the app hides them.
    const missing = (e) => /PGRST20[25]|42P01|42883|Could not find|schema cache|does not exist/i.test(String((e && (e.message || e.code)) || ''));
    const soft = async (q) => { const r = await q; if (r.error) { if (missing(r.error)) return null; throw r.error; } return r.data; };
    return {
      demo: false,
      async session() { return ok(await sb.auth.getSession()).session || null; },
      // The browser can remember a log-in for an account that was since removed: ask the server, and log out if it's gone.
      // (Asked at the same time as the account's businesses, S4.)
      async stillThere() {
        const { error } = await sb.auth.getUser();
        if (error && [401, 403, 404].includes(error.status)) { await sb.auth.signOut({ scope: 'local' }).catch(() => {}); S.signedOutNote = true; return false; }
        return true;
      },
      onAuth(fn) { sb.auth.onAuthStateChange((ev, s) => fn(ev, s)); },
      // A new password: from the reset link, or Change password. Every other log-in of this account (other devices) ends.
      async setPassword(password) { ok(await sb.auth.updateUser({ password })); await sb.auth.signOut({ scope: 'others' }).catch(() => {}); },
      // Change password asks for the current one: checked with a separate, throwaway log-in so this page's own stays as it is.
      async checkPassword(email, password) {
        const c = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'riyeser.pwcheck' } });
        const r = await c.auth.signInWithPassword({ email, password });
        if (r.error) { if (/Invalid login/i.test(r.error.message || '')) throw new Error('Your current password isn\'t right.'); throw r.error; }
        await c.auth.signOut({ scope: 'local' }).catch(() => {});
      },
      async signIn(email, password) { return ok(await sb.auth.signInWithPassword({ email, password })); },
      async signUp(email, password, details) {
        // details (name, contact, optional business) are kept with the account and used to set it up after the email is confirmed
        return ok(await sb.auth.signUp({ email, password, options: { data: details ? { riyeser_signup: details } : {}, emailRedirectTo: AUTH_RETURN + location.search } }));
      },
      async resetPassword(email) { return ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: AUTH_RETURN })); },
      // Customer experience (2 Dec 2026): sign up first, set up after the email is confirmed (one business, exactly once)
      async resendSignup(email) { return ok(await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: AUTH_RETURN + location.search } })); },   // keeps ?join=CODE
      async publishedPrices() { return ok(await sb.rpc('published_prices')); },
      async provisionSignup() { return ok(await sb.rpc('provision_signup')); },
      async subscription(ws) { return ok(await sb.rpc('my_subscription', { ws })); },
      async products(ws) { return ok(await sb.rpc('my_products', { ws })); },   // "Your products" (programs without Central, 9 Dec 2026)
      async startPlanTrial(ws, plan) { return ok(await sb.rpc('start_plan_trial', { ws, pl: plan })); },
      async emailMeDownload() { return ok(await sb.rpc('email_me_download')); },
      // S3: a help request without logging in (a ticket; the reply comes by email)
      async guestTicket(name, email, topic, subject, message) { return ok(await sb.rpc('guest_ticket', { your_name: name, your_email: email, help_topic: topic, help_subject: subject, message })); },
      async signOut() { if (sub) sb.removeChannel(sub); if (sub2) sb.removeChannel(sub2); rememberMe(false); await sb.auth.signOut(); },
      async teams(uid) {
        const cols = 'id, name, invite_code, company_code, legal_name, tax_number, address, phone, email, country, require_approval';
        // 'kind' (just me / business) arrived later: still works on a database that hasn't been updated yet
        let res = await sb.from('members').select(`role, job_role, display_name, workspaces(${cols}, kind)`).eq('user_id', uid);
        if (res.error) res = await sb.from('members').select(`role, job_role, display_name, workspaces(${cols})`).eq('user_id', uid);
        const rows = ok(res);
        return rows.filter((r) => r.workspaces).map((r) => ({ ...r.workspaces, role: r.role, jobRole: r.job_role, myName: r.display_name }));
      },
      async createTeam(name, you, profile) { return ok(await sb.rpc('create_company', { company_name: name, your_name: you, profile: profile || {} })); },
      async requestJoin(code, you, note) {
        // every code asks to join (owner, 5 Dec 2026): a person's own join code (JOIN-…), a Company ID or a branch code;
        // an owner or admin approves. A wrong code is an answer (status 'invalid'), so the database can count the tries.
        const r = /^\s*JOIN-/i.test(code) ? ok(await sb.rpc('join_with_person_code', { code: code.trim().toUpperCase(), your_name: you }))
          : ok(await sb.rpc('request_join', { code, your_name: you, note: note || '' }));
        if (r && r.status === 'invalid') throw new Error(r.message || 'That code isn\'t working. Check it with the person who gave it to you.');
        return r; },
      async myRequests() { return ok(await sb.rpc('my_join_requests')); },
      async inviteInfo(code) { return soft(sb.rpc('invite_info', { code })); },
      async formerMembers(ws) { return soft(sb.rpc('former_members', { ws })); },
      // S7: just the number waiting, for owners and admins before two-step log-in (null: an older database)
      async requestCount(ws) { return soft(sb.rpc('join_request_count', { ws })); },
      async pendingRequests(ws) {
        const r = ok(await sb.from('join_requests').select('id, display_name, email, branch_id, note, created_at').eq('workspace_id', ws).eq('status', 'pending').order('created_at'));
        return r;
      },
      async decideJoin(id, approve, job, admin, branches) { ok(await sb.rpc('decide_join', { request: id, approve, job_role: job, make_admin: !!admin, branch_ids: branches || [] })); },
      async setAccess(ws, person, job, admin, branches) { ok(await sb.rpc('set_access', { ws, person, job_role: job, make_admin: !!admin, branch_ids: branches || [] })); },
      // people's programs and access, and their join codes (Control centre → People)
      async personAccess(ws) { return ok(await sb.from('members').select('user_id, programs, levels, joined_with').eq('workspace_id', ws)); },
      async personInvites(ws) { return ok(await sb.from('person_invites').select('id, code, display_name, job_role, make_admin, programs, created_at, expires_at, used_by, used_at, cancelled_at, email, sent_count').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(100)); },
      async personInvite(ws, f) { return ok(await sb.rpc('person_invite_create', { ws, display_name: f.name, job_role: f.job, make_admin: !!f.admin, branch_ids: f.branches || [], programs: f.programs, levels: f.levels, extension: f.ext ? parseInt(f.ext, 10) : null })); },
      async personInviteCancel(id) { ok(await sb.rpc('person_invite_cancel', { invite: id })); },
      // Phase 5: email invitations and users per plan
      async personInviteEmail(ws, f) { return ok(await sb.rpc('person_invite_email', { ws, email: f.email, display_name: f.name, job_role: f.job, make_admin: !!f.admin, branch_ids: f.branches || [], programs: f.programs, levels: f.levels, extension: f.ext ? parseInt(f.ext, 10) : null, send: true })); },
      async personInviteResend(id, send) { return ok(await sb.rpc('person_invite_resend', { invite: id, send: send !== false })); },
      // Edit a waiting invitation or join code; a person's name (owner, 7 Dec 2026)
      async personInviteEdit(f) { return ok(await sb.rpc('person_invite_edit', { invite: f.id, display_name: f.name, email: f.email, job_role: f.job, make_admin: !!f.admin, programs: f.programs })); },
      async setMemberName(ws, person, name) { ok(await sb.rpc('member_set_name', { ws, person, display_name: name })); },
      // Your own log-in email: Supabase emails a link to confirm the change
      async changeEmail(email) { ok(await sb.auth.updateUser({ email }, { emailRedirectTo: AUTH_RETURN })); },
      async usersLicences(ws) { return ok(await sb.rpc('users_licences', { ws })); },
      // multi-shop (Control centre → Shops, People → Access): the server gives each person only their shops, costs only if allowed
      async shopsOverview(ws, from, to) { return ok(await sb.rpc('shops_overview', { ws, day_from: from, day_to: to })); },
      async shopsEvents(ws, from, to) { return ok(await sb.rpc('shops_events', { ws, day_from: from, day_to: to })); },
      async shopsStock(ws) { return ok(await sb.rpc('shops_stock', { ws })); },
      async accessOverview(ws) { return ok(await sb.rpc('access_overview', { ws })); },
      // shop linking by code: the codes, the PCs asking to link and the rules (owners, admins, people who manage people)
      async linkOverview(ws) { return ok(await sb.rpc('link_overview', { ws })); },
      async shopsAct(ws, name, a) {
        const map = { shopsAck: ['shops_ack', { ws, key: a.key }],
          siteSave: ['site_save', { ws, site: a.id || null, code: a.code, name: a.name, kind: a.kind, timezone: a.timezone || null, day_end: a.dayEnd, company_name: a.companyName || null, why: a.why }],
          groupSave: ['shop_group_save', { ws, structure: a.structure, pricing: a.pricing, why: a.why }],
          pcJoin: ['site_device_join', { ws, device: a.id, site: a.site, role: a.role, this_pc: false }], pcLeave: ['site_device_remove', { ws, device: a.id, why: a.why }],
          accessRoleSave: ['access_role_save', { ws, role: a.role, perms: a.perms, why: a.why }],
          accessPersonSave: ['access_person_save', { ws, person: a.id, role: a.role, exceptions: a.exceptions || {}, all_shops: !!a.allShops, site_ids: a.sites || [], programs: a.programs, why: a.why }],
          linkCodeNew: ['site_link_code_new', { ws, site: a.site, why: a.why }],
          linkDecide: ['link_request_decide', { ws, request: a.id, accept: !!a.accept, matching: a.accept ? a.matching : null, reason: a.accept ? null : a.reason }],
          linkSettingsSave: ['link_settings_save', { ws, password_on: !!a.passwordOn, password: a.password || null, why: a.why }],
          // invite codes (7 Dec 2026): a one-time code for one branch; emailed with the code itself (only its hash is kept online)
          linkInviteNew: ['link_invite_new', { ws, site: a.site, email: a.email || null }], linkInviteEmail: ['link_invite_email', { ws, invite: a.id, code: a.code, email: a.email }],
          linkInviteCancel: ['link_invite_cancel', { ws, invite: a.id }] }[name];
        if (!map) throw new Error('The Control centre can’t do that from here.');
        const r = ok(await sb.rpc(map[0], map[1]));
        return name === 'pcJoin' ? { handedOver: false, collects: true, site: r && r.site } : r; },
      async invitePreview(token) { return ok(await sb.rpc('invite_preview', { token })); },
      async acceptInvite(token, name) { return ok(await sb.rpc('accept_invite', { token, your_name: name || null })); },
      async setPersonAccess(ws, person, programs, levels) { ok(await sb.rpc('set_person_access', { ws, person, programs, levels })); },
      async removePerson(ws, person) { ok(await sb.from('members').delete().eq('workspace_id', ws).eq('user_id', person)); },
      async updateCompany(ws, profile) { ok(await sb.rpc('update_company', { ws, profile })); },
      // Your own name (in this business) and phone (kept with your account, so Riyeser Support sees the current one)
      async updateMyDetails(ws, uid, name, phone) {
        if (name) ok(await sb.from('members').update({ display_name: name }).eq('workspace_id', ws).eq('user_id', uid));
        const md = ((ok(await sb.auth.getUser()) || {}).user || {}).user_metadata || {};
        const su = md.riyeser_signup && typeof md.riyeser_signup === 'object' ? md.riyeser_signup : {};
        const r = ok(await sb.auth.updateUser({ data: { riyeser_signup: { ...su, you: name || su.you || '', phone: phone || '' } } }));
        return (r && r.user) || null;
      },
      async devices(ws) { return ok(await sb.from('devices').select('id, user_id, device_name, platform, app_version, last_seen').eq('workspace_id', ws).order('last_seen', { ascending: false })); },
      // Control centre → Devices: each PC with the programs it last reported (a database before that part: without them)
      async devicesFull(ws) {
        let r = await sb.from('devices').select('id, user_id, device_name, platform, app_version, linked_at, last_seen, programs, programs_at, retired_at').eq('workspace_id', ws).order('last_seen', { ascending: false });
        if (r.error) r = await sb.from('devices').select('id, user_id, device_name, platform, app_version, linked_at, last_seen').eq('workspace_id', ws).order('last_seen', { ascending: false });
        return ok(r).filter((d) => !d.retired_at);
      },
      async unlinkDevice(id) { ok(await sb.from('devices').delete().eq('id', id)); },
      async aal() { return ok(await sb.auth.mfa.getAuthenticatorAssuranceLevel()); },
      // Two-step log-in off for customers (owner, 7 Dec 2026; team-chat.sql two_step_required()): false = never ask for a code.
      // A database from before the switch (or no answer) keeps the old rules.
      async twoStepRequired() { const r = await sb.rpc('two_step_required'); return r.error ? true : r.data !== false; },
      async factors() { const f = ok(await sb.auth.mfa.listFactors()); return (f.totp || []).filter((x) => x.status === 'verified'); },
      async enrol() {
        // Set-ups that were started and never finished (Later, or the box closed) would block a new one: remove them first.
        const all = ok(await sb.auth.mfa.listFactors()).all || [];
        for (const f of all) if (f.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
        // A name of its own each time (the full time and a random part), so pressing the button again always works
        const name = 'Riyeser ' + new Date().toISOString().replace('T', ' ').slice(0, 19) + ' ' + Math.random().toString(36).slice(2, 7);
        const r = ok(await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: name }));
        // Supabase gives the QR code either as a data: address or as raw SVG text; always hand back something an <img> can show
        const q = String(r.totp.qr_code || '').trim();
        const raw = q.startsWith('<') ? q : (/^data:image\/svg\+xml;[^,]*,\s*</.test(q) ? q.slice(q.indexOf(',') + 1).trim() : '');   // supabase-js adds a data: prefix without encoding the SVG
        const qr = raw ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(raw) : q;
        return { id: r.id, qr, secret: r.totp.secret }; },
      async verifyCode(factorId, code) { ok(await sb.auth.mfa.challengeAndVerify({ factorId, code })); },
      // Management: a fresh code each time (a new challenge and verify on the two-step factor)
      async stepUp(code) {
        const f = ((ok(await sb.auth.mfa.listFactors()).totp) || []).find((x) => x.status === 'verified');
        if (!f) throw new Error('Enable two-factor authentication first (Settings, Login and security).');
        ok(await sb.auth.mfa.challengeAndVerify({ factorId: f.id, code }));
      },
      async unenrol(factorId) { ok(await sb.auth.mfa.unenroll({ factorId })); },
      // Easier two-step log-in (team-chat.sql "Easier two-step"; the emailed code through the two-step-email function)
      async tsStatus() { return ok(await sb.rpc('two_step_status')); },
      async tsTrust(token, label) { return ok(await sb.rpc('two_step_trust_device', { token, label })); },
      async tsUseDevice(token) { return ok(await sb.rpc('two_step_use_device', { token })); },
      async tsDeviceRemove(id) { return ok(await sb.rpc('two_step_device_remove', { device: id || null })); },
      async tsBackupNew() { return ok(await sb.rpc('two_step_backup_new')); },
      async tsUseBackup(code) { return ok(await sb.rpc('two_step_use_backup', { code })); },
      async tsEmailSend() {
        const s = ok(await sb.auth.getSession()).session;
        const r = await fetch(`${CFG.supabaseUrl}/functions/v1/two-step-email/send`, { method: 'POST',
          headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json', ...(s ? { Authorization: `Bearer ${s.access_token}` } : {}) }, body: '{}' });
        let j = {}; try { j = await r.json(); } catch { /* not JSON */ }
        if (!r.ok) throw new Error(j.error || 'The email couldn’t be sent just now. Try again, or use your app or a backup code.');
        return j;
      },
      async tsEmailVerify(code) { return ok(await sb.rpc('two_step_email_verify', { code })); },
      async tsAlerts(ws) { return ok(await sb.rpc('two_step_alerts', { ws })); },
      async tsAlertSeen(ws, id) { ok(await sb.rpc('two_step_alert_seen', { ws, alert: id })); },
      async tsPolicyGet(ws) { return ok(await sb.rpc('two_step_policy_get', { ws })); },
      async tsPolicySet(ws, p) { return ok(await sb.rpc('two_step_policy_set', { ws, admins_required: !!p.required, code_window_hours: Number(p.window), email_codes: !!p.email, why: p.why || '' })); },
      async tsOff() { return ok(await sb.rpc('two_step_off')); },
      async licence(ws) { return ok(await sb.rpc('company_licence', { ws })); },
      async history(ws) { return ok(await sb.from('audit_log').select('id, at, actor, action, details').eq('workspace_id', ws).order('at', { ascending: false }).limit(200)); },
      async newInvite(ws) { return ok(await sb.rpc('new_invite_code', { ws })); },
      async people(ws) { return ok(await sb.from('members').select('user_id, display_name, role, job_role, extension').eq('workspace_id', ws).order('display_name')); },
      // ---- the Link workspace: your look (kept with your account), presence, reactions, pins, files, search
      async savePrefs(p) {
        const u = (ok(await sb.auth.getUser()) || {}).user || {}; const cur = (u.user_metadata || {}).riyeser_prefs;
        const r = ok(await sb.auth.updateUser({ data: { riyeser_prefs: { ...(cur && typeof cur === 'object' ? cur : {}), ...p } } }));
        return (r && r.user) || null;
      },
      async features(ws) { return ok(await sb.rpc('team_features', { ws })) || { calls: false }; },
      async branches(ws) {
        const rows = ok(await sb.from('branches').select('id, name, code, extension, branch_members(user_id)').eq('workspace_id', ws).order('extension'));
        return rows.map((b) => ({ id: b.id, name: b.name, code: b.code, extension: b.extension, people: (b.branch_members || []).map((x) => x.user_id) }));
      },
      async createBranch(ws, name) { return ok(await sb.rpc('create_branch', { ws, branch_name: name })); },
      async newBranchCode(branch) { return ok(await sb.rpc('new_branch_code', { branch })); },
      async setBranchPeople(branch, add, remove) {
        if (add.length) ok(await sb.from('branch_members').insert(add.map((user_id) => ({ branch_id: branch, user_id }))));
        if (remove.length) ok(await sb.from('branch_members').delete().eq('branch_id', branch).in('user_id', remove));
      },
      // Help requests, refunds and activity. These arrived with HQ: on a database that hasn't been updated yet they
      // fail, and the website hides them (touch never shows an error).
      async touch() { try { await sb.rpc('touch_activity'); } catch { /* not there yet */ } },
      async closedBusinesses() { return ok(await sb.rpc('my_closed_businesses')) || []; },
      async myTickets() { return ok(await sb.rpc('my_tickets')) || []; },
      async openTicket(ws, topic, subject, message) { return ok(await sb.rpc('open_ticket', { ws: ws || null, help_topic: topic, help_subject: subject, message })); },
      async ticket(id) { return ok(await sb.rpc('my_ticket', { ticket: id })); },
      async replyTicket(id, message) { ok(await sb.rpc('reply_ticket', { ticket: id, message })); },
      // live chat on a request (support-chat.js): new messages and whether Riyeser Support is there; realtime says when to look
      async supportChat(id, after, typing) { return ok(await sb.rpc('support_chat', { ticket: id, after_id: after || 0, typing: typing == null ? null : !!typing })); },
      // support-chat.js listens for new messages on a help request (o.api.supportLive)
      supportLive(id, fn) { const ch = sb.channel('support-' + id).on('postgres_changes', { event: '*', schema: 'public', table: 'support_live', filter: 'ticket_id=eq.' + id }, () => fn()).subscribe();
        return () => sb.removeChannel(ch); },
      // Report an issue, Still having an issue, Confirm fixed and the rating (newer team-chat.sql)
      async reportIssue(ws, payload) { return ok(await sb.rpc('support_report', { ws, payload })); },
      async stillIssue(id, message) { ok(await sb.rpc('ticket_still_issue', { ticket: id, message: message || '' })); },
      async confirmFixed(id) { ok(await sb.rpc('ticket_confirm_fixed', { ticket: id })); },
      async rateTicket(id, stars, comment) { ok(await sb.rpc('ticket_rate', { ticket: id, stars, comment: comment || null })); },
      async myRefunds(ws) { return ok(await sb.rpc('my_refunds', { ws })) || []; },
      // Paying (the owner): null = this database hasn't had the payments part of team-chat.sql yet (Billing then hides).
      async myBilling(ws) { return soft(sb.rpc('my_billing', { ws })); },
      async billingTestOk() { return !!(await soft(sb.rpc('billing_test_ok'))); },
      // users: {module: users}; tills: POS tills. A database before pricing v2 doesn't take them: asked again without.
      // PAYPAL-LIVE buyNow: "Buy now: start my paid plan today" (only sent when chosen, so an older database still answers)
      async billingQuote(ws, mods, people, period, users, tills, buyNow) { return billingRpc('billing_quote', { ws, mods, people, billing_period: period, ...(buyNow ? { buy_now: true } : {}) }, users, tills); },
      async billingStart(ws, mods, people, period, how, users, tills, buyNow) { return billingRpc('billing_start', { ws, mods, people, billing_period: period, pay_method: how, ...(buyNow ? { buy_now: true } : {}) }, users, tills); },
      // PAYPAL-LIVE: remove a practice (PayPal sandbox) subscription, on Riyeser's side only
      async billingPracticeCancel(ws) { return ok(await sb.rpc('billing_practice_cancel', { ws })); },
      async billingCancelInvoice(ws, ref) { ok(await sb.rpc('billing_cancel_invoice', { ws, invoice_ref: ref })); },
      // The paypal Edge Function (supabase/functions/paypal on main). Its status says whether PayPal is set up.
      async paypal(route, body) {
        // Logged in: always with the person's log-in, status too (OWNER-PAYOFF: the function shows practice mode only to HQ's owner)
        const s = ok(await sb.auth.getSession()).session;
        const r = await fetch(`${CFG.supabaseUrl}/functions/v1/paypal/${route}`, { method: body ? 'POST' : 'GET',
          headers: { apikey: CFG.supabaseKey, ...(s ? { Authorization: `Bearer ${s.access_token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined });
        let j = {}; try { j = await r.json(); } catch { /* not JSON */ }
        if (!r.ok) throw new Error(j.error || 'PayPal isn\'t answering right now. Try again in a minute.');
        return j;
      },
      async paypalStatus() { try { return await this.paypal('status'); } catch { return { ready: false }; } },
      async paypalSubscribe(ws, mods, people, period, users, tills, buyNow) { return this.paypal('subscribe', { ws, modules: mods, people, billing: period, users: users || null, tills: tills || 1, ...(buyNow ? { buy_now: true } : {}) }); },
      async paypalCancel(ws) { return this.paypal('cancel', { ws }); },
      async requestRefund(ws, r) { return ok(await sb.rpc('request_refund', { ws, for_what: r.for_what, period: r.period, invoice_ref: r.invoice_ref,
        amount: r.amount, currency: r.currency, reason_category: r.reason_category, explanation: r.explanation, ticket: null })); },
    };
  }

  // ------------------------------------------------------------------ the demo (sample data, this browser only)
  function demoBackend() {
    const AS = /^u-(me|sam|jordan|alex)$/.test(params.get('as') || '') ? params.get('as') : 'u-me';
    const me = { id: AS, email: AS.slice(2) + '@sample.test' };
    const ws = 'w-demo';
    const ppl = [['u-me', 'You', 'owner', 101, 'owner'], ['u-sam', 'Sam Taylor', 'admin', 102, 'manager'], ['u-jordan', 'Jordan Lee', 'member', 201, 'staff'], ['u-alex', 'Alex Nguyen', 'member', 202, 'sales'],
      ['u-ana', 'Ana Ruiz', 'member', 103, 'bookkeeper']];
    const mfa = { on: true };
    const ago0 = (m) => new Date(Date.now() - m * 60000).toISOString();
    // easier two-step (made up): Sam's laptop is trusted, 7 backup codes left, and Alex logged in with an emailed code
    const demoTs = { via: null, until: null, left: 7, madeAt: ago0(60 * 24 * 12),
      devices: [{ id: 'td-sam-laptop', token: 'demo', label: 'Edge on Windows (office laptop)', created_at: ago0(60 * 24 * 9), expires_at: new Date(Date.now() + 21 * 864e5).toISOString(), last_code_at: ago0(60 * 30), last_used_at: ago0(60 * 26) }],
      recent: [{ kind: 'backup_used', at: ago0(60 * 24 * 5), detail: { left: 7 } }, { kind: 'device_trusted', at: ago0(60 * 24 * 9), detail: {} }, { kind: 'backup_made', at: ago0(60 * 24 * 12), detail: {} }],
      policy: { admins_required: true, code_window_hours: 8, email_codes: true, email_ready: true, updated_at: ago0(60 * 24 * 12), updated_by: 'You', without: [] },
      alerts: [{ id: 701, at: ago0(95), user_id: 'u-alex', name: 'Alex Nguyen', kind: 'email_used' }] };
    const company = { name: 'Sample Plumbing', company_code: 'RIY-7K3M-Q2', legal_name: 'Sample Plumbing Pty Ltd', tax_number: '12 345 678 901', address: '4 Harbour Rd, Suva', phone: '330 1234', email: 'office@sample.test', country: 'Fiji', require_approval: true };
    const reqs = [{ id: 'r1', display_name: 'Mere Vula', email: 'mere@sample.test', branch_id: 'b-lau', note: 'New front desk at Lautoka', created_at: new Date(Date.now() - 25 * 60000).toISOString(), status: 'pending' }];
    const devs = [{ id: 'd1', user_id: 'u-me', device_name: 'Head office PC', platform: 'Windows', app_version: '1.7.0', last_seen: new Date(Date.now() - 2 * 60000).toISOString() },
      { id: 'd2', user_id: 'u-jordan', device_name: 'Lautoka front desk', platform: 'Windows', app_version: '1.7.0', last_seen: new Date(Date.now() - 3 * 3600000).toISOString() }];
    const brs = [{ id: 'b-head', name: 'Head office', code: 'HEA-3071', extension: 100, people: ['u-me', 'u-sam', 'u-ana'] },
      { id: 'b-lau', name: 'Lautoka branch', code: 'LAU-4821', extension: 200, people: ['u-jordan', 'u-alex'] }];
    const now = Date.now(); const ago = (m) => new Date(now - m * 60000).toISOString();
    // the business's history in the demo
    const dhist = []; const dlog = (action, details) => dhist.push({ id: 100 + dhist.length, at: new Date().toISOString(), actor: AS, action, details });
    // a message Riyeser started (from HQ's "Message customer"): it waits for the customer's reply
    const tix = [{ id: 't0', ref: 'T-10230', topic: 'other', subject: 'Welcome to Riyeser', status: 'waiting_customer', who_acts: 'customer', mine: true, from_riyeser: true, business: 'Sample Plumbing',
      created_at: ago(300), updated_at: ago(300), read: '', messages: [{ id: 1, staff: true, mine: false, from: 'Riyeser Support', body: 'Hi! We\'re here if you need a hand setting up Riyeser Central or bringing your customers across. Just reply here.', at: ago(300) }] }];
    const refs = [];
    // Demo file storage and Riyeser Link Chat. sessionStorage 'riyeser.demo.storage': 'nearly' = 85% of the 20 GB, 'full' = 1 MB
    // left, 'off' = Riyeser Link Chat paused (its 30 days over, not paid: chat read-only).
    const demoStore = (() => { let k = ''; try { k = sessionStorage.getItem('riyeser.demo.storage') || ''; } catch { /* private window */ }
      return k === 'full' ? { used: 20 * GB - 1048576, limit: 20 * GB, plus: true } : k === 'nearly' ? { used: 17 * GB, limit: 20 * GB, plus: true }
        : k === 'off' ? { used: 1.2 * GB, limit: 20 * GB, plus: false } : { used: 1.2 * GB, limit: 20 * GB, plus: true }; })();
    // sessionStorage 'riyeser.demo.access' (tests): who starts with fewer apps, e.g. {"u-jordan":{"programs":["invoices"]}}
    const demoAcc = (() => { try { return JSON.parse(sessionStorage.getItem('riyeser.demo.access') || '{}') || {}; } catch { return {}; } })(); const demoInv = [{ id: 'i-1', code: 'JOIN-T8VA-2QHK', display_name: 'Ana Kioa', job_role: 'staff', make_admin: false, programs: ['pos'], created_at: ago(30), expires_at: new Date(Date.now() + 6.9 * 864e5).toISOString() }];
    // Users, counted the way Riyeser's server does (check_seats): Invoices 3, the old plans 5 each; POS cashiers are unlimited
    // (no user); the owner counts; one Bookkeeper free; waiting invitations held
    const planOfProg = (x) => (x === 'invoices' ? 'invoices' : ['accounting-basics', 'estimate', 'asbuilt'].includes(x) ? 'pro' : ['accounting', 'bookings', 'payroll', 'link'].includes(x) ? 'business' : '');
    const demoSeats = () => {
      const open = demoInv.filter((c) => !c.used_at && !c.cancelled_at && new Date(c.expires_at).getTime() > Date.now());
      const holders = ppl.map((q) => ({ kind: 'member', id: q[0], role: q[2], job: q[4], programs: q[2] === 'owner' ? null : (demoAcc[q[0]] || {}).programs || null }))
        .concat(open.map((c) => ({ kind: 'invite', id: c.id, role: c.make_admin ? 'admin' : 'member', job: c.job_role, programs: c.programs || null })));
      const fa = holders.find((h) => h.job === 'bookkeeper' && h.role !== 'owner'); holders.forEach((h) => { h.free = h === fa; });
      const needs = (h, pl) => !h.free && (h.role === 'owner' || !h.programs || h.programs.some((x) => planOfProg(x) === pl));
      return { plans: [['business', 'Business Suite', true, 5], ['pro', 'Pro Tools', false, 5], ['invoices', 'Invoices', false, 3]].map(([pl, name, paid, n]) => ({ plan: pl, name, on: true, paid, included: n, seats: n,
          assigned: holders.filter((h) => h.kind === 'member' && needs(h, pl)).length, reserved: holders.filter((h) => h.kind === 'invite' && needs(h, pl)).length })),
        free_accountant: fa ? { kind: fa.kind, id: fa.id } : null,
        people: holders.filter((h) => h.kind === 'member').map((h) => ({ id: h.id, free: h.free, plans: ['business', 'pro', 'invoices'].filter((pl) => needs(h, pl)) })),
        tills: { included: 2, total: 2 }, devices: 3, extra_user_price: 5, billing: 'monthly' };
    };
    let shopsDemo = null;
    const demoView = () => { const d = demoShops(); if (AS === 'u-me' || !d.accessControl.people.some((p) => p.user_id === AS)) return AS === 'u-me' ? d.shops : { ...d.shops, sites: [], days: [], events: [], stock: [], devices: [], me: { role: 'cashier', perms: {}, all_shops: false, manage: false } };
      const { viewing, ...v } = window.RiyeserCC.shopsAs(d.shops, d.accessControl, AS); return v; };
    const demoShops = () => { if (!shopsDemo) { shopsDemo = window.RiyeserCC.sampleShops(Date.now(), ppl.map((q) => ({ id: q[0], name: q[1], role: q[2] }))); shopsDemo.pcs = devs; } return shopsDemo; };
    return {
      demo: true,
      async session() { return { user: me }; }, async stillThere() { return true; },
      onAuth() {},
      async signIn() { return { user: me }; }, async signUp() { return { user: me }; }, async resetPassword() {},
      async resendSignup() {}, async publishedPrices() { return null; }, async provisionSignup() { return { status: 'member' }; },
      async subscription() { const te = new Date(Date.now() + 74 * 864e5).toISOString().slice(0, 10);
        return { plans: [{ plan: 'business', name: 'Business Suite', status: 'trial', trial_ends: te, days_left: 74 }, { plan: 'pro', name: 'Pro Tools', status: 'available', trial_ends: null, days_left: null }] }; },
      async startPlanTrial(_w, plan) { return { plan, trial_ends: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) }; },
      async products() { const te = new Date(Date.now() + 21 * 864e5).toISOString().slice(0, 10);
        return [{ module: 'invoices', name: 'Invoices', status: 'trial', active: true, trial_ends: te, days_left: 21 }, { module: 'pos', name: 'POS', status: 'available', active: false }]; },
      async emailMeDownload() { return { sent_to: me.email }; },
      async guestTicket() { return { ref: 'T-10250' }; },
      async setPassword() {}, async checkPassword(_e, pw) { if (pw === 'wrong-password') throw new Error('Your current password isn\'t right.'); },
      async signOut() { location.href = HERE; },
      async teams() { return [{ id: ws, ...company, invite_code: 'DEMO1234', role: AS === 'u-me' ? 'owner' : AS === 'u-sam' ? 'admin' : 'member', myName: 'You' }]; },
      async requestJoin(code) { return { status: 'pending', company_name: 'Sample Plumbing', workspace_id: ws, code }; },
      async myRequests() { return []; },
      async pendingRequests() { return reqs.filter((r) => r.status === 'pending'); }, async requestCount() { return reqs.filter((r) => r.status === 'pending').length; },
      async inviteInfo() { return { name: company.name }; }, async formerMembers() { return [{ user_id: 'u-kim', display_name: 'Kim Lee' }]; },
      async decideJoin(id, approve, job, admin, branches) { if (approve && admin && AS !== 'u-me') throw new Error('Only the owner can make someone an admin.');
        const r = reqs.find((x) => x.id === id); r.status = approve ? 'approved' : 'declined';
        if (approve) { const uid = 'u-' + r.display_name.split(' ')[0].toLowerCase(); const b = brs.find((x) => x.id === ((branches && branches[0]) || r.branch_id)) || brs[0];
          const ext = Math.max(b.extension, ...ppl.filter((q) => q[3] > b.extension && q[3] < b.extension + 100).map((q) => q[3])) + 1;
          ppl.push([uid, r.display_name, admin ? 'admin' : 'member', ext, job]); (branches && branches.length ? branches : [b.id]).forEach((bid) => brs.find((x) => x.id === bid).people.push(uid)); } },
      async setAccess(_w, person, job, admin, branches) { const q = ppl.find((x) => x[0] === person);
        if (AS !== 'u-me' && q[2] !== 'owner' && (q[2] === 'admin') !== !!admin) throw new Error('Only the owner can make someone an admin or take it away.');
        if (q[2] !== 'owner') { q[2] = admin ? 'admin' : 'member'; q[4] = job; }
        brs.forEach((b) => { b.people = b.people.filter((u) => u !== person); if (branches.includes(b.id)) b.people.push(person); }); },
      // Add a person / programs and access, on the made-up business only
      async personAccess() { return ppl.map((q) => ({ user_id: q[0], ...(demoAcc[q[0]] || { programs: null, levels: null, joined_with: null }) })); },
      async personInvites() { return demoInv.slice(); },
      async personInvite(_w, f) { const p4 = () => Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[01OI]/g, '7');
        const c = { id: `i-${Date.now()}`, code: `JOIN-${p4()}-${p4()}`, display_name: f.name, job_role: f.job, make_admin: !!f.admin, programs: f.programs, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 7 * 864e5).toISOString() };
        demoInv.unshift(c); return { id: c.id, code: c.code, expires_at: c.expires_at, display_name: c.display_name }; },
      async personInviteCancel(id) { const c = demoInv.find((x) => x.id === id); if (c) c.cancelled_at = new Date().toISOString(); },
      async personInviteEmail(_w, f) { const e = String(f.email || '').toLowerCase(); if (demoInv.some((x) => x.email === e && !x.used_at && !x.cancelled_at)) throw new Error('That email already has an invitation waiting. Use Resend on it instead.');
        const sl = demoSeats(); const full = sl.plans.find((p) => p.on && p.assigned + p.reserved >= p.seats && (!f.programs || f.programs.some((x) => planOfProg(x) === p.plan)));
        if (full && f.job !== 'bookkeeper') throw new Error(full.plan === 'invoices' ? `All ${full.seats} Invoices users are taken. Remove someone or cancel a waiting invitation under Team, or switch Invoices off for this person. For more users, contact Riyeser.` : `All ${full.seats} users on your ${full.name} plan are taken. Remove someone or cancel a waiting invitation under Team. For more users, contact Riyeser.`);
        const c = { id: `i-${Date.now()}`, code: 'MAIL', email: e, sent_count: 1, display_name: f.name, job_role: f.job, make_admin: !!f.admin, programs: f.programs, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 7 * 864e5).toISOString() };
        demoInv.unshift(c); return { id: c.id, email: e, link: 'https://riyeser.com/account/?invite=demo-link-not-real', emailed: true, expires_at: c.expires_at, display_name: c.display_name }; },
      async personInviteEdit(f) { const c = demoInv.find((x) => x.id === f.id); if (!c) throw new Error('That invitation isn’t waiting any more.');
        if (f.email && c.email && f.email !== c.email) { c.cancelled_at = new Date().toISOString(); const n = { ...c, id: `i-${Date.now()}`, email: f.email, display_name: f.name, job_role: f.job, make_admin: !!f.admin, programs: f.programs, cancelled_at: null, sent_count: 1, created_at: new Date().toISOString() };
          demoInv.unshift(n); return { replaced: true, id: n.id, email: n.email }; }
        Object.assign(c, { display_name: f.name, job_role: f.job, make_admin: !!f.admin, programs: f.programs }); return { id: c.id, edited: true }; },
      async setMemberName(_w, person, name) { const q = ppl.find((x) => x[0] === person); if (q) q[1] = name; },
      async changeEmail() {},
      async personInviteResend(id, send) { const c = demoInv.find((x) => x.id === id); if (c && send !== false) c.sent_count = (c.sent_count || 0) + 1; if (c) c.expires_at = new Date(Date.now() + 7 * 864e5).toISOString();
        return { id, link: 'https://riyeser.com/account/?invite=demo-link-not-real', emailed: send !== false, expires_at: c && c.expires_at }; },
      async usersLicences() { return demoSeats(); },
      // multi-shop in the demo: made-up shops, sales and stock (control-centre.js sampleShops), changed in memory only
      // as the person the demo is opened as (?demo&as=u-alex: Alex Nguyen, an area manager at Suva and the kiosk)
      async shopsOverview() { const v = demoView(); return { ...v, events: undefined, stock: undefined }; },
      async shopsEvents() { return demoView().events; }, async shopsStock() { return demoView().stock; },
      async accessOverview() { const d = demoShops(); const v = demoView(); return AS === 'u-me' ? d.accessControl : { ...d.accessControl, me: { ...v.me, owner_level: false },
        people: v.me.manage ? d.accessControl.people : d.accessControl.people.filter((p) => p.user_id === AS), history: v.me.manage ? d.accessControl.history : [] }; },
      async shopsAct(_w, name, a) { return window.RiyeserCC.demoShopsAct(demoShops(), name, a, { me: AS }); },
      async linkOverview() { return AS === 'u-me' ? demoShops().link : null; },
      async invitePreview() { return { status: 'ok', company_name: 'Sample Plumbing', display_name: 'You', email: 'y•••@example.com' }; },
      async acceptInvite() { return { status: 'member', company_name: 'Sample Plumbing' }; },
      async setPersonAccess(_w, person, programs, levels) { demoAcc[person] = { ...(demoAcc[person] || {}), programs, levels }; },
      async removePerson(_w, person) { const i = ppl.findIndex((x) => x[0] === person); if (i >= 0) ppl.splice(i, 1); brs.forEach((b) => { b.people = b.people.filter((u) => u !== person); }); },
      async updateCompany(_w, pr) { Object.assign(company, Object.fromEntries(Object.entries(pr).filter(([, v]) => v !== undefined))); },
      async updateMyDetails(_w, uid, name, phone) { const p = ppl.find((x) => x[0] === uid); if (p && name) p[1] = name;
        me.user_metadata = { ...(me.user_metadata || {}), riyeser_signup: { ...((me.user_metadata || {}).riyeser_signup || {}), you: name, phone } }; return me; },
      async devices() { return devs.slice(); },
      async devicesFull() { const pr = { d1: [['accounting-basics', '3.4.1'], ['bookings', '1.4.2'], ['team', '1.3.1'], ['linkoffice', '1.2.3'], ['pdf', '0.26.0']], d2: [['bookings', '1.4.2'], ['team', '1.3.1'], ['invoices', '1.2.0']] };
        return devs.map((d) => ({ ...d, linked_at: new Date(Date.now() - 90 * 864e5).toISOString(), programs: (pr[d.id] || []).map(([id, version]) => ({ id, version })), programs_at: d.last_seen })); },
      async unlinkDevice(id) { const i = devs.findIndex((d) => d.id === id); if (i >= 0) devs.splice(i, 1); },
      async aal() { return { currentLevel: mfa.on ? 'aal2' : 'aal1', nextLevel: mfa.on ? 'aal2' : 'aal1' }; },
      async twoStepRequired() { return !globalThis.__RIYESER_TWO_STEP_OFF; },   // the demo shows two-step as it is when on
      async factors() { return mfa.on ? [{ id: 'f1', status: 'verified' }] : []; },
      async enrol() { return { id: 'f1', secret: 'JBSWY3DPEHPK3PXP', qr: 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><rect width="21" height="21" fill="#fff"/>' + [...Array(120)].map((_, i) => `<rect x="${(i * 7) % 21}" y="${Math.floor(i * 7 / 21) % 21}" width="1" height="1"/>`).join('') + '<rect x="0" y="0" width="7" height="7" fill="none" stroke="#000"/><rect x="14" y="0" width="7" height="7" fill="none" stroke="#000"/><rect x="0" y="14" width="7" height="7" fill="none" stroke="#000"/></svg>') }; },
      async verifyCode(_f, code) { if (!/^\d{6}$/.test(code)) throw new Error('That code isn\'t right. Check the 6 numbers in your authenticator app.'); mfa.on = true; },
      async stepUp(code) { if (!mfa.on) throw new Error('Enable two-factor authentication first (Settings, Login and security).');
        if (code !== '123456') throw new Error('That code isn\'t right. In the demo, the code is 123456.'); demoTs.via = null; },
      async unenrol() { mfa.on = false; },
      // easier two-step in the demo: made-up trusted devices, backup codes and log-in rules, kept in memory only.
      // The app code is 123456, a backup code demo2-codes (any xxxxx-xxxxx works once), the emailed code 246810.
      async tsStatus() {
        const ts = demoTs; const w = ts.policy.code_window_hours;
        return { app: mfa.on, aal: mfa.on && !ts.via ? 'aal2' : 'aal1', via: ts.via, strict: mfa.on && !ts.via, until: ts.until, password: true,
          rules: { window_hours: w, email_codes: ts.policy.email_codes, required: AS === 'u-me' || AS === 'u-sam' ? ts.policy.admins_required : false },
          can_turn_off: !((AS === 'u-me' || AS === 'u-sam') && ts.policy.admins_required), email_available: ts.policy.email_codes,
          backup: { left: mfa.on ? ts.left : 0, made_at: ts.madeAt }, devices: mfa.on ? ts.devices.map((d) => ({ ...d })) : [], recent: ts.recent.slice() };
      },
      async tsTrust(token, label) {
        const d = demoTs.devices.find((x) => x.token === token);
        if (d) { d.last_code_at = new Date().toISOString(); d.last_used_at = d.last_code_at; return { id: d.id, expires_at: d.expires_at }; }
        const n = { id: 'td-' + Date.now(), token, label, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), last_code_at: new Date().toISOString(), last_used_at: new Date().toISOString() };
        demoTs.devices.unshift(n); demoTs.recent.unshift({ kind: 'device_trusted', at: n.created_at, detail: { label } }); return { id: n.id, expires_at: n.expires_at };
      },
      async tsUseDevice(token) {
        const d = demoTs.devices.find((x) => x.token === token); const w = demoTs.policy.code_window_hours;
        if (!d) return { ok: false, why: 'not_trusted' }; if (!w) return { ok: false, why: 'every_time' };
        const until = new Date(Date.parse(d.last_code_at) + w * 3600e3).toISOString(); if (Date.parse(until) <= Date.now()) return { ok: false, why: 'window' };
        d.last_used_at = new Date().toISOString(); return { ok: true, until, id: d.id };
      },
      async tsDeviceRemove(id) { const n = demoTs.devices.length; demoTs.devices = id ? demoTs.devices.filter((d) => d.id !== id) : []; demoTs.recent.unshift({ kind: 'device_removed', at: new Date().toISOString(), detail: {} }); return n - demoTs.devices.length; },
      async tsBackupNew() { const abc = 'abcdefghjkmnpqrstuvwxyz23456789'; const one = () => [...Array(10)].map(() => abc[Math.floor(Math.random() * abc.length)]).join('').replace(/^(.{5})/, '$1-');
        demoTs.left = 10; demoTs.madeAt = new Date().toISOString(); demoTs.recent.unshift({ kind: 'backup_made', at: demoTs.madeAt, detail: {} }); return { codes: ['demo2-codes', ...[...Array(9)].map(one)], made_at: demoTs.madeAt }; },
      async tsUseBackup(code) { const c = String(code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (c.length !== 10 || !demoTs.left) return { ok: false, error: 'That backup code isn’t right, or it has been used. Each code works once.' };
        demoTs.left -= 1; demoTs.via = 'backup'; demoTs.until = new Date(Date.now() + 12 * 3600e3).toISOString(); demoTs.recent.unshift({ kind: 'backup_used', at: new Date().toISOString(), detail: { left: demoTs.left } });
        return { ok: true, left: demoTs.left, until: demoTs.until }; },
      async tsEmailSend() { if (!demoTs.policy.email_codes) throw new Error('Your business has turned email codes off. Use your app or a backup code.'); return { ok: true, to: `${me.email.slice(0, 1)}•••@${me.email.split('@')[1]}` }; },
      async tsEmailVerify(code) { if (String(code || '').replace(/\D/g, '') !== '246810') return { ok: false, error: 'That code isn’t right. In the demo, the emailed code is 246810.' };
        demoTs.via = 'email'; demoTs.until = new Date(Date.now() + 12 * 3600e3).toISOString(); demoTs.recent.unshift({ kind: 'email_used', at: new Date().toISOString(), detail: {} }); return { ok: true, until: demoTs.until }; },
      async tsAlerts() { return demoTs.alerts.slice(); },
      async tsAlertSeen(_w, id) { demoTs.alerts = demoTs.alerts.filter((a) => a.id !== id); },
      async tsPolicyGet() { return { ...demoTs.policy, can_change: AS === 'u-me', can_change_now: AS === 'u-me' && mfa.on && !demoTs.via }; },
      async tsPolicySet(_w, f) { if (AS !== 'u-me') throw new Error('Only the business’s owner can change the log-in rules.');
        if (demoTs.via || !mfa.on) throw new Error('To change the log-in rules, type a code from your authenticator app first.');
        if (String(f.why || '').trim().length < 3) throw new Error('Say why you’re changing it (a few words). It goes in the history.');
        const was = { ...demoTs.policy }; Object.assign(demoTs.policy, { admins_required: !!f.required, code_window_hours: Number(f.window), email_codes: !!f.email, updated_at: new Date().toISOString(), updated_by: 'You' });
        dlog('two_step.policy', { admins_required: { was: was.admins_required, now: demoTs.policy.admins_required }, code_window_hours: { was: was.code_window_hours, now: demoTs.policy.code_window_hours }, email_codes: { was: was.email_codes, now: demoTs.policy.email_codes }, why: String(f.why).trim() });
        return this.tsPolicyGet(); },
      async tsOff() { if ((AS === 'u-me' || AS === 'u-sam') && demoTs.policy.admins_required) throw new Error('Your business needs two-step log-in for owners and admins, so it stays on. The owner can change that under Security → Log-in rules.');
        mfa.on = false; demoTs.devices = []; demoTs.left = 0; demoTs.via = null; demoTs.recent.unshift({ kind: 'two_step_off', at: new Date().toISOString(), detail: {} }); return { off: true }; },
      async licence() { const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
        return { modules: { basic: { status: 'active', active: true, paid_until: d(200), days_left: 200 }, plus: { status: 'trial', active: true, trial_ends: d(10), days_left: 10 },
          payroll: { status: 'ended', active: false }, pos: { status: 'trial', active: true, trial_ends: d(10), days_left: 10 }, bookings: { status: 'trial', active: true, trial_ends: d(10), days_left: 10 },
          as_built: { status: 'trial', active: true, trial_ends: d(10), days_left: 10 }, calls: { status: 'trial', active: true, trial_ends: d(10), days_left: 10 } },
          seats: { included: 3, extra: 2, used: 4 }, extra_companies: 0, billing: 'monthly', early_bird: true }; },
      async history() { const t = (m) => new Date(Date.now() - m * 60000).toISOString();
        return [...dhist.slice().reverse(), { id: 5, at: t(3), actor: 'u-me', action: 'devices.delete', details: { device_name: 'Lautoka front desk' } },
          { id: 4, at: t(9), actor: 'u-me', action: 'members.update', details: { job_role: { was: 'staff', now: 'bookkeeper' }, user_id: 'u-jordan' } },
          { id: 3, at: t(30), actor: 'u-me', action: 'join_request.approved', details: { display_name: { was: 'Mere Vula', now: 'Mere Vula' } } },
          { id: 2, at: t(1440), actor: 'u-sam', action: 'branches.insert', details: { name: 'Lautoka branch', extension: 200 } },
          { id: 1, at: t(2880), actor: 'u-me', action: 'workspaces.update', details: { phone: { was: '330 0000', now: '330 1234' } } }]; },
      async createTeam() { return ws; }, async joinTeam() { return ws; }, async newInvite() { return 'DEMO' + Math.floor(1000 + Math.random() * 9000); },
      async people() { return ppl.map(([user_id, display_name, role, extension, job_role]) => ({ user_id, display_name, role, extension, job_role: job_role || (role === 'owner' ? 'owner' : 'staff') })); },
      async features() { return { calls: demoStore.plus, link: demoStore.plus, link_status: demoStore.plus ? 'trial' : 'ended', calls_paid: false, trial_days_left: 74 }; },   // the storage knob below turns Riyeser Link Chat off
      async branches() { return brs.map((b) => ({ ...b, people: b.people.slice() })); },
      async createBranch(_w, name) { const ext = Math.max(...brs.map((b) => b.extension)) + 100;
        brs.push({ id: 'b-' + Date.now(), name, code: name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase().padEnd(3, 'B') + '-' + Math.floor(1000 + Math.random() * 9000), extension: ext, people: [] }); },
      async newBranchCode(b) { const x = brs.find((y) => y.id === b); x.code = x.code.slice(0, 4) + Math.floor(1000 + Math.random() * 9000); return x.code; },
      async setBranchPeople(b, add, remove) { const x = brs.find((y) => y.id === b); x.people = [...new Set([...x.people, ...add])].filter((u) => !remove.includes(u)); },
      // ---- the Link workspace in the demo
      async savePrefs(p) { me.user_metadata = { ...(me.user_metadata || {}), riyeser_prefs: { ...((me.user_metadata || {}).riyeser_prefs || {}), ...p } }; return me; },
      // help requests in the demo: Riyeser Support "replies" a moment later
      async touch() {}, async closedBusinesses() { return []; },
      async myTickets() { return tix.map((t) => ({ ...t, unread: t.messages.filter((m) => m.staff && m.at > (t.read || '')).length, messages: undefined })); },
      async openTicket(_w, topic, subject, message) { const t = { id: 't' + (tix.length + 1), ref: 'T-' + (10234 + tix.length), topic, subject, status: 'new', mine: true, business: company.name,
          created_at: new Date().toISOString(), updated_at: new Date().toISOString(), read: new Date().toISOString(), messages: [{ id: 1, staff: false, mine: true, from: 'You', body: message, at: new Date().toISOString() }] };
        tix.unshift(t); setTimeout(() => { t.messages.push({ id: 2, staff: true, mine: false, from: 'Riyeser Support', body: 'Thanks for getting in touch. We\'re looking into it and will reply here soon.', at: new Date().toISOString() }); t.status = 'waiting_customer'; t.updated_at = new Date().toISOString(); }, 1500);
        return { id: t.id, ref: t.ref }; },
      async ticket(id) { const t = tix.find((x) => x.id === id); t.read = new Date().toISOString(); return { ...t }; },
      async replyTicket(id, body) { const t = tix.find((x) => x.id === id); t.messages.push({ id: t.messages.length + 1, staff: false, mine: true, from: 'You', body, at: new Date().toISOString() }); t.status = 'waiting_us'; t.updated_at = new Date().toISOString();
        if (t.chat) { t.typingUntil = Date.now() + 2500; setTimeout(() => { t.messages.push({ id: t.messages.length + 1, staff: true, mine: false, from: 'Riyeser Support', body: 'Thanks! (This is the demo: in your real account a person from Riyeser Support answers here.)', at: new Date().toISOString() }); t.status = 'waiting_customer'; }, 2500); } },
      // live chat in the demo: Riyeser Support is always "here" and answers a moment after you write
      async supportChat(id, after) { const t = tix.find((x) => x.id === id); t.chat = true; t.read = new Date().toISOString();
        return { status: t.status, support_here: true, support_typing: (t.typingUntil || 0) > Date.now(), messages: t.messages.filter((m) => m.id > (after || 0)) }; },
      async reportIssue(_w, p) { const n = tix.length; const d = p.diag_ref ? String(p.diag_ref).toUpperCase() : 'DG-' + (4821 + n);
        const t = { id: 't' + (n + 1), ref: 'T-' + (10234 + n), topic: 'program', product: p.product, subject: `${PRODUCT_NAMES[p.product] || 'Something else'}: ${String(p.what_happened).split('\n')[0]}`.slice(0, 150), status: 'new', who_acts: 'riyeser', mine: true, business: company.name,
          work_blocked: !!p.blocked, diag_ref: d, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), read: new Date().toISOString(),
          messages: [{ id: 1, staff: false, mine: true, from: 'You', body: `${p.what_happened}\n\nWork blocked: ${p.blocked ? 'Yes' : 'No'}\nDiagnostic reference: ${d}`, at: new Date().toISOString() }] };
        tix.unshift(t); return { id: t.id, ref: t.ref, diag_ref: d }; },
      async stillIssue(id, m) { const t = tix.find((x) => x.id === id); t.messages.push({ id: t.messages.length + 1, staff: false, mine: true, from: 'You', body: 'Still having an issue.' + (m ? '\n\n' + m : ''), at: new Date().toISOString() }); t.status = 'waiting_us'; t.who_acts = 'riyeser'; t.updated_at = new Date().toISOString(); },
      async confirmFixed(id) { const t = tix.find((x) => x.id === id); t.messages.push({ id: t.messages.length + 1, staff: false, mine: true, from: 'You', body: 'Confirmed fixed. Thanks!', at: new Date().toISOString() }); t.status = 'done'; t.who_acts = null; t.updated_at = new Date().toISOString(); },
      async rateTicket(id, stars, comment) { const t = tix.find((x) => x.id === id); if (t.status !== 'done') throw new Error('You can rate this once it\'s resolved.'); t.rating = stars; t.rating_comment = comment || null; },
      async myRefunds() { return refs.slice(); },
      async requestRefund(_w, r) { const f = { id: 'f' + (refs.length + 1), ref: 'R-' + (1042 + refs.length), ...r, status: 'submitted', created_at: new Date().toISOString() }; refs.unshift(f); return { id: f.id, ref: f.ref }; },
      // the demo doesn't take payments (Billing hides)
      // ?demo&billing: sample payments, to try the portal's Billing (payments, receipts, invoices, query, refund)
      async myBilling() { if (!params.has('billing')) return null; const pay = (ref, at, amount, mods, status = 'completed') => ({ id: ref, ref, order_ref: 'O-' + ref.slice(2), method: 'paypal', status, amount, currency: 'USD', at, period_to: null, modules: mods, module_names: mods.map((m) => ({ invoices: 'Invoices', pos: 'POS' }[m])), people: 3, billing: 'monthly', practice: false });
        return { licence: {}, subscription: null, practice_subscription: null, paypal_env: 'live', practice_modules: [], payments: [pay('P-1048', '2026-12-09T09:00:00Z', 10, ['invoices']), pay('P-1047', '2026-12-09T09:00:00Z', 30, ['pos']), pay('P-0992', '2026-11-09T09:00:00Z', 10, ['invoices']), pay('P-0991', '2026-11-09T09:00:00Z', 30, ['pos']), pay('P-0934', '2026-10-09T09:00:00Z', 15, ['pos'], 'refunded')],
          orders: [{ ref: 'RI-2041', method: 'bank', status: 'sent', total: 40, created_at: '2026-12-01T09:00:00Z', due_date: '2026-12-15', modules: ['invoices', 'pos'], people: 3, billing: 'monthly' }], seller: {}, bank_ready: true, grace_days: 7, paypal_manage_url: 'https://www.paypal.com/myaccount/autopay/' }; },
      async paypalStatus() { return { ready: false }; },
    };
  }

  const api = DEMO ? demoBackend() : onlineBackend();
  const S = { user: null, teams: [], team: null, people: [], chans: [], unread: {}, ch: null, msgs: [], inChat: false, editing: null,
    features: { calls: false }, branches: [], requests: [], presence: {}, pinned: [], last: {}, rx: [], callLog: [], dial: {},
    allChans: [], archived: [], leftChans: [], cprefs: {}, cprefsOff: false };
  const JOBS = [['manager', 'Manager'], ['bookkeeper', 'Bookkeeper'], ['sales', 'Sales'], ['payroll', 'Payroll'], ['staff', 'Staff'], ['readonly', 'Read-only']];
  const isAdmin = () => !!S.team && (S.team.role === 'owner' || S.team.role === 'admin');
  // multi-shop: someone People → Access lets see takings and reports (or manage people) opens Management at Shops only
  const canShops = () => !!S.team && !isAdmin() && !!(S.myAccess && S.myAccess.perms && (S.myAccess.perms.reports || S.myAccess.perms.people));
  const canMgmt = () => isAdmin() || canShops();
  // Only the owner sees what the business pays (prices, the plan and billing). Admins run the team, not the bill.
  const isOwner = () => !!S.team && S.team.role === 'owner';
  // Owners and admins need two-step log-in before their admin powers work (the database checks this too).
  const needs2step = () => !S.tsOff && canMgmt() && !(S.aal === 'aal2' || !!S.grant) && !(S.tsPolicy && S.tsPolicy.admins_required === false && S.mfaOn === false);
  const jobName = (j) => (JOBS.find((x) => x[0] === j) || [j, j === 'owner' ? 'Owner' : 'Staff'])[1];
  const nameOf = (uid) => (S.people.find((p) => p.user_id === uid) || {}).display_name || (S.former && S.former[uid] ? `${S.former[uid]} (left)` : 'Someone who left');
  const demoBar = () => (DEMO ? `<div class="demo-bar"><span class="dbl">This is a demo with sample details</span><span class="dbs">Demo</span>${CONFIGURED ? ` · <a href="${HERE}">Log in for real</a>` : ''}</div>` : '');

  // ------------------------------------------------------------------ log in / create account
  // A password box with an eye to show what was typed, and a Caps Lock warning.
  const pwField = (name, label, auto, hint) => `<label class="f"><span>${label}</span><span class="pwwrap"><input type="password" name="${name}" minlength="8" autocomplete="${auto}" required>
    <button type="button" class="pweye" aria-label="Show password" title="Show password" aria-pressed="false">👁</button></span>
    <small class="capsnote" hidden>Caps Lock is on</small>${hint ? `<small class="fhint">${hint}</small>` : ''}</label>`;
  function wirePw(root) {
    root.querySelectorAll('.pwwrap').forEach((w) => {
      const i = w.querySelector('input'); const b = w.querySelector('.pweye'); const caps = w.parentElement.querySelector('.capsnote');
      b.onclick = () => { const show = i.type === 'password'; i.type = show ? 'text' : 'password'; const l = show ? 'Hide password' : 'Show password';
        b.setAttribute('aria-label', l); b.title = l; b.setAttribute('aria-pressed', String(show)); b.classList.toggle('on', show); i.focus(); };
      const check = (e) => { if (e.getModifierState) caps.hidden = !e.getModifierState('CapsLock'); };
      i.addEventListener('keydown', check); i.addEventListener('keyup', check); i.addEventListener('blur', () => { caps.hidden = true; });
    });
  }
  // Sign-up (customer experience brief, 2 Dec 2026; owner: no plan choice at sign-up): name, email, password and country.
  // The business is set up when the email is confirmed (provision_signup); the owner then chooses what to try (each plan
  // free for 30 days from when they start it) and adds business details later under Account.
  const TERMS_VERSION = '2026-12';
  let LIVE_PRICES = null;   // the published price version (published_prices), so what's shown is what's on file
  const pp = (id, founding) => { const L = LIVE_PRICES && LIVE_PRICES.plans && LIVE_PRICES.plans[id]; return L ? Number(founding ? L.founding : L.list) : planPrice(id, founding); };
  function signupPrice() {
    if (!APPS_ON) return '';   // no programs to try while Riyeser is rebuilt
    return '<p class="sumfree"><b>Try Riyeser free for 30 days.</b> No card needed. Choose what to try once you\'re logged in.</p>';
  }
  const pwScore = (pw) => { let n = 0; if (pw.length >= 8) n++; if (pw.length >= 12) n++; if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) n++; if (/\d/.test(pw)) n++; if (/[^A-Za-z0-9]/.test(pw)) n++; return pw.length < 8 ? 0 : Math.min(4, Math.max(1, n - 1)); };
  function gate(mode = 'in', note = '', email = '', keep = {}) {
    Mgmt.reset(); document.documentElement.classList.remove('oncall');   // logged out: Management locks
    S.grant = null; S.grantUntil = null; S.ts = null; S.tsPolicy = null;
    const join = params.get('join');
    const joining = !!(join || params.get('invite'));
    const up = mode === 'up';
    $app.className = 'acct'; document.title = up ? (APPS_ON ? 'Start your free trial · Riyeser' : 'Create your account · Riyeser') : 'Riyeser'; tabIcon(false);
    $app.innerHTML = `<div class="gate"><form class="gcard${up && !joining ? ' gwide' : ''}" id="gf" novalidate>${/Electron/.test(navigator.userAgent) ? '' : '<a class="gback" href="/">← Back to riyeser.com</a>'}
      <div class="glogo">${wordmark()}</div>
      ${mode !== 'reset' ? `<div class="gtabs" role="tablist"><button type="button" role="tab" data-go="in" class="${mode === 'in' ? 'on' : ''}" aria-selected="${mode === 'in'}">Log in</button><button type="button" role="tab" data-go="up" class="${up ? 'on' : ''}" aria-selected="${up}">${joining || !APPS_ON ? 'Create account' : 'Start free trial'}</button></div>` : ''}
      <h1>${up ? (joining || !APPS_ON ? 'Create your Riyeser account' : 'Start your free trial') : mode === 'reset' ? 'Reset your password' : 'Log in to Riyeser'}</h1>
      ${join || params.get('invite') ? '<div class="ok ginv" id="ginv" hidden></div>' : ''}
      <p>${join ? 'You\'ve been invited to a business on Riyeser. ' : ''}${up ? (joining ? 'Free. One account for every Riyeser program.' : (APPS_ON ? 'One account for you, your business and every Riyeser program.' : 'One account for you and your business.')) : mode === 'reset' ? 'We\'ll email you a link to choose a new password.' : APPS_ON ? 'One account for you, your business and all your Riyeser programs.' : 'One account for you and your business.'}</p>
      ${note}
      ${mode === 'in' && params.has('help') ? '<div class="ok ghelp"><b>Need help?</b> You don\'t have to log in. <button type="button" class="linkbtn" id="gcontact1">Send us a message</button> and we\'ll reply by email.</div>' : ''}
      ${up ? `<label class="f"><span>Full name</span><input name="you" required maxlength="60" autocomplete="name" value="${esc(keep.you || '')}"></label>` : ''}
      <label class="f"><span>Email address</span><input type="email" name="email" autocomplete="username" required value="${esc(email)}"></label>
      ${mode !== 'reset' ? pwField('password', 'Password', up ? 'new-password' : 'current-password', up ? 'At least 8 characters. A longer one is stronger.' : '') : ''}
      ${mode === 'in' ? '<label class="check keep"><input type="checkbox" name="remember"><span>Keep me logged in on this device for 30 days</span></label><p class="muted small keepnote">Leave this off on a shared computer: you’ll be logged out when the browser closes.</p>' : ''}
      ${up ? '<div class="pwmeter" id="pwmeter" aria-live="polite"><i></i><i></i><i></i><i></i><span></span></div>' : ''}
      ${up ? `<label class="f"><span>Country</span><select name="country" required autocomplete="country-name">${countryOptions(keep.country || guessCountry())}</select></label>` : ''}
      ${up ? `<label class="check terms"><input type="checkbox" name="terms" required${keep.terms ? ' checked' : ''}><span>I agree to the <a href="/terms.html" target="_blank" rel="noopener">terms of use</a> and <a href="/trust.html" target="_blank" rel="noopener">privacy policy</a>.</span></label>` : ''}
      <div id="gerr"></div>
      ${up && !joining ? `<div class="gsum" id="gsum">${signupPrice()}</div>` : ''}
      <button class="btn p w" type="submit">${up ? (joining ? 'Create my account' : 'Create my free account') : mode === 'reset' ? 'Send the link' : 'Log in'}</button>
      ${up ? `<button type="button" class="btn w gcancel" id="gcancel">Cancel</button>` : ''}
      ${mode !== 'reset' && !join && !params.get('invite') ? `<div class="alt gjoin"><button type="button" class="linkbtn" id="gjoinbtn">Have a join code from a business?</button></div>
      <div class="gjoinbox" id="gjoinbox" hidden><label class="f"><span>Their join code</span><input id="gjoincode" maxlength="20" autocapitalize="characters" placeholder="JOIN-… or RIY-…"></label>
        <p class="fhint">A personal join code (like JOIN-T8VA-2QHK), a Company ID (like RIY-7K3M-Q2) or a branch code. Log in or create a free account, then the business approves you.</p>
        <button type="button" class="btn w" id="gjoingo">Use this code</button></div>` : ''}
      <div class="alt">${mode === 'in' ? `<button type="button" class="linkbtn" data-go="reset">Forgot password?</button></div>
      <div class="or">New to Riyeser?</div><button type="button" class="btn w" data-go="up">${APPS_ON ? 'Start your free trial' : 'Create an account'}</button><div class="alt" hidden>`
        : `Already registered? <button type="button" class="linkbtn" data-go="in">Log in</button>`}</div>
      <div class="alt gcontact">Can't log in, or no account? <button type="button" class="linkbtn" id="gcontact">Contact Riyeser support</button></div></form></div>`;
    $app.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => gate(b.dataset.go));
    // "Have a join code?" (owner, 7 Dec 2026): the code goes in the address (?join=CODE), so it survives the confirmation email
    const gjb = $app.querySelector('#gjoinbtn'); if (gjb) gjb.onclick = () => { $app.querySelector('#gjoinbox').hidden = false; gjb.parentElement.hidden = true; $app.querySelector('#gjoincode').focus(); };
    const gjg = $app.querySelector('#gjoingo'); if (gjg) gjg.onclick = () => { const c = String($app.querySelector('#gjoincode').value || '').trim().toUpperCase();
      if (!c) { $app.querySelector('#gjoincode').focus(); return; }
      params.set('join', c); history.replaceState(null, '', `${location.pathname}?join=${encodeURIComponent(c)}`); gate(mode === 'in' ? 'in' : 'up'); };
    wirePw($app);
    $app.querySelectorAll('#gcontact, #gcontact1').forEach((b) => { b.onclick = () => contactForm(); });
    if (up && !joining && !DEMO && api.publishedPrices) api.publishedPrices().then((p) => { if (p && p.plans) LIVE_PRICES = p; }).catch(() => {});   // the version shown, kept with the account
    const pw = $app.querySelector('[name=password]'); const meter = $app.querySelector('#pwmeter');
    if (pw && meter) pw.addEventListener('input', () => { const n = pwScore(pw.value); meter.dataset.n = String(n);
      meter.querySelector('span').textContent = !pw.value ? '' : ['Too short', 'Weak', 'OK', 'Good', 'Strong'][n]; });
    // S8: "Join {business} on Riyeser" on the invite link (the name only; nothing else before you log in)
    if (params.get('invite') && !DEMO) api.invitePreview(params.get('invite')).then((r) => { const el = $app.querySelector('#ginv'); if (!el || !r) return;
      el.innerHTML = r.status === 'ok' ? `<b>${esc(r.company_name)} invited you to Riyeser</b><br>Log in, or create a free account, with <b>${esc(r.email)}</b>. Then choose Accept.`
        : '<b>This invitation isn’t working</b><br>It may have been used, cancelled, replaced by a newer email, or be more than 7 days old. Ask for a new one.';
      el.className = r.status === 'ok' ? 'ok ginv' : 'warn ginv'; el.hidden = false; }).catch(() => {});
    if (join) inviteName(join).then((n) => { const el = $app.querySelector('#ginv'); if (n && el) { el.innerHTML = `<b>Join ${esc(n)} on Riyeser</b><br>Create a free account (or log in), then ask to join. They'll approve you.`; el.hidden = false; } });
    // Cancel: back to riyeser.com (in the Windows app, back to Log in)
    const cx = $app.querySelector('#gcancel'); if (cx) cx.onclick = () => (/Electron/.test(navigator.userAgent) ? gate('in') : location.assign('/'));
    $app.querySelector('#gf').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const btn = e.target.querySelector('button[type=submit]');
      const g = (k) => String(f.get(k) || '').trim();
      const bad = (msg, field) => { $app.querySelector('#gerr').innerHTML = `<div class="err" role="alert">${esc(msg)}</div>`; const el = field && $app.querySelector(`[name=${field}]`); if (el) el.focus(); };
      if (up) {
        if (!g('you')) return bad('Type your full name.', 'you');
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(g('email'))) return bad('Type your email address, like ana@example.com.', 'email');
        if (String(f.get('password') || '').length < 8) return bad('Choose a password of at least 8 characters.', 'password');
        if (!g('country')) return bad('Choose your country. It sets up your tax and currency.', 'country');
        if (!f.get('terms')) return bad('Tick the box to agree to the terms and privacy policy.', 'terms');
      }
      btn.disabled = true;
      try {
        if (mode === 'reset') { await api.resetPassword(f.get('email')); return gate('in', '<div class="ok">Check your email for the link.</div>'); }
        if (up) {
          const details = { you: g('you'), country: g('country'), email: g('email'), terms: TERMS_VERSION, joining, ...(join ? { join: String(join).toUpperCase() } : {}) };
          if (!joining) Object.assign(details, { v: 2, price_version: (LIVE_PRICES && LIVE_PRICES.version) || null });
          const r = await api.signUp(g('email'), f.get('password'), details);
          // an email that already has an account: Supabase answers without an error, but with no identities
          if (r && r.user && Array.isArray(r.user.identities) && r.user.identities.length === 0) {
            return gate('in', '<div class="warn">That email already has a Riyeser account. Log in below, or choose <b>Forgot password?</b> to set a new one.</div>', g('email'));
          }
          if (!r.session) return checkEmail(g('email'));
        } else { rememberMe(!!f.get('remember')); await api.signIn(f.get('email'), f.get('password')); }
        await start();
      } catch (err) { btn.disabled = false; gate(mode, `<div class="err">${esc(plainError(err))}</div>`, String(f.get('email') || ''), { you: g('you'), country: g('country'), terms: !!f.get('terms') }); }
    };
  }
  // After signing up: "Check your email", with Resend (once a minute; Supabase limits it too) and the way back to log in.
  function checkEmail(email, note = '') {
    $app.className = 'acct'; document.title = 'Confirm your email · Riyeser'; tabIcon(false);
    $app.innerHTML = `<div class="gate"><div class="gcard" id="checkmail">
      <div class="glogo">${wordmark()}</div>
      <h1>Confirm your email</h1><p>We've sent a link to <b>${esc(email)}</b>. Open it to confirm your email, and your account is ready straight away. Then choose what to try.</p>${note}
      <p class="fhint">Nothing there after a few minutes? Check your junk or spam folder.</p>
      <button class="btn w" id="cmresend">Send the email again</button>
      <div class="alt">Wrong email? <button type="button" class="linkbtn" id="cmback">Start again</button> · <button type="button" class="linkbtn" id="cmin">Log in</button></div></div></div>`;
    $app.querySelector('#cmback').onclick = () => gate('up');
    $app.querySelector('#cmin').onclick = () => gate('in', '', email);
    const b = $app.querySelector('#cmresend');
    let last = 0; try { last = Number(sessionStorage.getItem('riyeser.resend') || 0); } catch { /* private mode */ }
    b.onclick = async () => {
      if (Date.now() - last < 60e3) return checkEmail(email, '<div class="warn">We sent one less than a minute ago. Give it a moment, then try again.</div>');
      b.disabled = true;
      try { await api.resendSignup(email); try { sessionStorage.setItem('riyeser.resend', String(Date.now())); } catch { /* private mode */ } checkEmail(email, '<div class="ok">Sent again. The newest link is the one that works.</div>'); }
      catch (err) { checkEmail(email, `<div class="err">${esc(plainError(err))}</div>`); }
    };
  }
  // Setting up didn't work: try again (it never makes a second business), or tell support with this reference.
  function provisionFailed(err) {
    const ref = `S-${(S.user && S.user.id || '').slice(0, 8).toUpperCase()}`;
    $app.className = 'acct';
    $app.innerHTML = `<div class="gate"><div class="gcard" id="provfail"><div class="glogo">${wordmark()}</div>
      <h1>We couldn't finish setting up your account</h1><p>Your account and email are fine. Try again: it won't make a second business or restart your trial.</p>
      <div class="err">${esc(plainError(err))}</div><p class="fhint">Still stuck? Contact support and give this reference: <b class="code">${esc(ref)}</b></p>
      <button class="btn p w" id="pfretry">Try again</button><button class="btn w" id="pfhelp">Contact support</button></div></div>`;
    $app.querySelector('#pfretry').onclick = () => start();
    $app.querySelector('#pfhelp').onclick = () => contactForm('', { subject: `Account set-up (${ref})`, email: (S.user && S.user.email) || '' });
  }

  // ---------------- S3: help without logging in (the log-in page, ?help when logged out, and riyeser.com/account/?contact)
  function contactForm(note = '', v = {}) {
    $app.className = 'acct'; document.title = 'Contact Riyeser support'; tabIcon(false);
    const val = (k) => esc(v[k] || '');
    $app.innerHTML = `<div class="gate"><form class="gcard" id="ctf" novalidate>
      <div class="glogo">${wordmark()}</div>
      <h1>Contact Riyeser support</h1><p>No account or log-in needed. We reply by email, usually within one business day.</p>${note}
      <label class="f"><span>Your name</span><input name="name" maxlength="80" autocomplete="name" value="${val('name')}"></label>
      <label class="f"><span>Your email</span><input name="email" type="email" maxlength="254" autocomplete="email" value="${val('email')}"></label>
      <label class="f"><span>What's it about?</span><select name="topic">${[['signin', 'Logging in or my account'], ['billing', 'Paying or my plan'], ['program', 'A Riyeser program'], ['other', 'Something else']]
        .map(([k, l]) => `<option value="${k}"${(v.topic || 'signin') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f"><span>Subject</span><input name="subject" maxlength="150" value="${val('subject')}"></label>
      <label class="f"><span>Your message</span><textarea name="message" rows="5" maxlength="5000">${val('message')}</textarea></label>
      <label class="hp" aria-hidden="true">Leave this empty <input name="website" tabindex="-1" autocomplete="off"></label>
      <p class="fhint">Please don't send passwords or bank details.</p>
      <button class="btn p w" type="submit">Send</button>
      <div class="alt"><button type="button" class="linkbtn" id="ctback">Back to log in</button></div></form></div>`;
    $app.querySelector('#ctback').onclick = () => { dropParams('contact'); gate('in'); };
    $app.querySelector('[name=name]').focus();
    $app.querySelector('#ctf').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const g = (k) => String(f.get(k) || '').trim();
      const v2 = { name: g('name'), email: g('email'), topic: g('topic'), subject: g('subject'), message: g('message') };
      const miss = !v2.name ? 'Type your name.' : !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v2.email) ? 'Type your email address, so we can reply.' : !v2.subject || !v2.message ? 'Add a subject and a message.' : '';
      if (miss) return contactForm(`<div class="err">${esc(miss)}</div>`, v2);
      if (g('website')) return contactSent('T-' + Math.floor(10000 + Math.random() * 90000), v2.email);   // a robot filled the hidden box
      e.target.querySelector('button[type=submit]').disabled = true;
      try { const r = await api.guestTicket(v2.name, v2.email, v2.topic, v2.subject, v2.message); contactSent(r.ref, v2.email); }
      catch (err) { contactForm(`<div class="err">${esc(plainError(err))}</div>`, v2); }
    };
  }
  function contactSent(ref, email) {
    $app.innerHTML = `<div class="gate"><div class="gcard" id="ctsent">
      <div class="glogo">${wordmark()}</div>
      <h1>✅ Thanks, we've got it</h1><p>Your request number is <b class="code">${esc(ref)}</b>. We've emailed a copy to <b>${esc(email)}</b>, and we'll reply there, usually within one business day.</p>
      <button class="btn p w" id="ctdone">Back to log in</button></div></div>`;
    $app.querySelector('#ctdone').onclick = () => { dropParams('contact', 'help'); gate('in'); };
  }

  // ---------------- links from our account emails, and passwords (F1, F17)
  const clearAuthLink = () => { if (/access_token|error_code|error_description/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); };
  // "Confirm your email address": the link signs you in; say so before carrying on to set-up.
  function confirmedScreen() {
    clearAuthLink();
    $app.className = 'acct'; document.title = 'Email confirmed · Riyeser'; tabIcon(false);
    $app.innerHTML = `<div class="gate"><div class="gcard" id="confirmed">
      <div class="glogo">${wordmark()}</div>
      <h1>✅ Email confirmed</h1><p>Thanks. Your Riyeser account is ready and you're logged in as <b>${esc(S.user.email || '')}</b>.</p>
      <button class="btn p w" id="cgo">Continue</button></div></div>`;
    const b = $app.querySelector('#cgo'); b.focus(); b.onclick = () => start();
  }
  // The "Reset your password" link signs you in for this one job: choose the new password (twice).
  function newPasswordScreen(note = '') {
    clearAuthLink();
    $app.className = 'acct'; document.title = 'Choose a new password · Riyeser'; tabIcon(false);
    $app.innerHTML = `<div class="gate"><form class="gcard" id="npf">
      <div class="glogo">${wordmark()}</div>
      <h1>Choose a new password</h1><p>For <b>${esc(S.user.email || '')}</b>. Your old password stops working, and you're logged out on your other devices.</p>${note}
      ${pwField('password', 'New password', 'new-password', 'At least 8 characters.')}${pwField('password2', 'Type it again', 'new-password', '')}
      <button class="btn p w" type="submit">Save my new password</button>
      <div class="alt"><button type="button" class="linkbtn" id="so">Cancel and log out</button></div></form></div>`;
    wirePw($app); $app.querySelector('[name=password]').focus();
    $app.querySelector('#so').onclick = async () => { AUTH.recovery = false; await api.signOut(); gate(); };
    $app.querySelector('#npf').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const pw = String(f.get('password') || '');
      if (pw.length < 8) return newPasswordScreen('<div class="err">Choose a password of at least 8 characters.</div>');
      if (pw !== f.get('password2')) return newPasswordScreen('<div class="err">The two passwords don\'t match.</div>');
      e.target.querySelector('button[type=submit]').disabled = true;
      try { await api.setPassword(pw); AUTH.recovery = false; await start(); phMsg('✅ Your new password is saved. Use it next time you log in.', 'ok'); }
      catch (err) { newPasswordScreen(`<div class="err">${esc(plainError(err))}</div>`); }
    };
  }
  // 🔑 Change password (logged in): the current password, the new one twice, and the code when two-step log-in is on.
  async function changePassword() {
    const mfaOn = (await api.factors().catch(() => [])).length > 0;
    modal(`<h3>🔑 Change password</h3><p>For <b>${esc(S.user.email || '')}</b>. You'll be logged out on your other devices.</p>
      <form id="cpf">${pwField('current', 'Current password', 'current-password', '')}${pwField('password', 'New password', 'new-password', 'At least 8 characters.')}${pwField('password2', 'Type the new one again', 'new-password', '')}
      ${mfaOn ? '<label class="f"><span>Code from your authenticator app</span><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required class="dpn"></label>' : ''}
      <div id="cperr"></div><div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p" type="submit">Change password</button></div></form>`, (d, close) => {
      wirePw(d); d.querySelector('#cl').onclick = close;
      const err = (t) => { d.querySelector('#cperr').innerHTML = `<div class="err">${esc(t)}</div>`; };
      d.querySelector('#cpf').onsubmit = async (e) => {
        e.preventDefault(); const f = new FormData(e.target); const pw = String(f.get('password') || ''); const btn = e.target.querySelector('button[type=submit]');
        if (pw.length < 8) return err('Choose a new password of at least 8 characters.');
        if (pw !== f.get('password2')) return err('The two new passwords don\'t match.');
        if (pw === f.get('current')) return err('That\'s the password you have now. Choose a different one.');
        btn.disabled = true;
        try {
          await api.checkPassword(S.user.email, String(f.get('current') || ''));
          if (mfaOn) { const fa = (await api.factors())[0]; await api.verifyCode(fa.id, String(f.get('code') || '').trim()); S.aal = 'aal2'; }
          await api.setPassword(pw); close();
          modal('<h3>✅ Password changed</h3><p>Use your new password next time you log in. Your other devices have been logged out.</p><div class="mfoot"><button class="btn p" id="cl">Done</button></div>', (dd, c2) => { dd.querySelector('#cl').onclick = c2; });
        } catch (x) { btn.disabled = false; err(plainError(x)); }
      };
    });
  }

  const inviteName = async (code) => { if (!(code in (inviteName.k ||= {}))) inviteName.k[code] = await api.inviteInfo(code).then((r) => (r && r.name) || '').catch(() => ''); return inviteName.k[code]; };

  // ------------------------------------------------------------------ create or join a team
  // Every country, named in English, with its phone prefix (from the libphonenumber region list). Australia, NZ and Fiji first.
  const DIAL = Object.fromEntries('AC247,AD376,AE971,AF93,AG1,AI1,AL355,AM374,AO244,AR54,AS1,AT43,AU61,AW297,AX358,AZ994,BA387,BB1,BD880,BE32,BF226,BG359,BH973,BI257,BJ229,BL590,BM1,BN673,BO591,BQ599,BR55,BS1,BT975,BW267,BY375,BZ501,CA1,CC61,CD243,CF236,CG242,CH41,CI225,CK682,CL56,CM237,CN86,CO57,CR506,CU53,CV238,CW599,CX61,CY357,CZ420,DE49,DJ253,DK45,DM1,DO1,DZ213,EC593,EE372,EG20,EH212,ER291,ES34,ET251,FI358,FJ679,FK500,FM691,FO298,FR33,GA241,GB44,GD1,GE995,GF594,GG44,GH233,GI350,GL299,GM220,GN224,GP590,GQ240,GR30,GT502,GU1,GW245,GY592,HK852,HN504,HR385,HT509,HU36,ID62,IE353,IL972,IM44,IN91,IO246,IQ964,IR98,IS354,IT39,JE44,JM1,JO962,JP81,KE254,KG996,KH855,KI686,KM269,KN1,KP850,KR82,KW965,KY1,KZ7,LA856,LB961,LC1,LI423,LK94,LR231,LS266,LT370,LU352,LV371,LY218,MA212,MC377,MD373,ME382,MF590,MG261,MH692,MK389,ML223,MM95,MN976,MO853,MP1,MQ596,MR222,MS1,MT356,MU230,MV960,MW265,MX52,MY60,MZ258,NA264,NC687,NE227,NF672,NG234,NI505,NL31,NO47,NP977,NR674,NU683,NZ64,OM968,PA507,PE51,PF689,PG675,PH63,PK92,PL48,PM508,PR1,PS970,PT351,PW680,PY595,QA974,RE262,RO40,RS381,RU7,RW250,SA966,SB677,SC248,SD249,SE46,SG65,SH290,SI386,SJ47,SK421,SL232,SM378,SN221,SO252,SR597,SS211,ST239,SV503,SX1,SY963,SZ268,TA290,TC1,TD235,TG228,TH66,TJ992,TK690,TL670,TM993,TN216,TO676,TR90,TT1,TV688,TW886,TZ255,UA380,UG256,US1,UY598,UZ998,VA39,VC1,VE58,VG1,VI1,VN84,VU678,WF681,WS685,XK383,YE967,YT262,ZA27,ZM260,ZW263'.split(',').map((x) => [x.slice(0, 2), '+' + x.slice(2)]));
  const COUNTRY_NAMES = (() => { let dn = null; try { dn = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { /* old browser */ }
    return Object.keys(DIAL).map((c) => [c, (dn && dn.of(c)) || c]).sort((a, b) => a[1].localeCompare(b[1])); })();
  // M4: the country starts as this computer's (its time zone, else its language's region), else Australia (owner, 3 Dec 2026)
  const guessCountry = () => {
    let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* old browser */ }
    const byZone = { 'Pacific/Fiji': 'FJ', 'Pacific/Auckland': 'NZ', 'Pacific/Chatham': 'NZ', 'Pacific/Apia': 'WS', 'Pacific/Tongatapu': 'TO', 'Pacific/Port_Moresby': 'PG',
      'Pacific/Guadalcanal': 'SB', 'Pacific/Efate': 'VU', 'Pacific/Noumea': 'NC', 'Pacific/Tarawa': 'KI', 'Pacific/Rarotonga': 'CK', 'Asia/Kolkata': 'IN', 'Asia/Singapore': 'SG' };
    let c = byZone[tz] || (/^Australia\//.test(tz) ? 'AU' : '');
    if (!c) { const m = /-([A-Z]{2})\b/.exec(navigator.language || ''); if (m && DIAL[m[1]]) c = m[1]; }
    return (COUNTRY_NAMES.find((x) => x[0] === (c || 'AU')) || [c, ''])[1];
  };
  function countryOptions(sel = '') {
    const top = ['AU', 'NZ', 'FJ']; const name = (c) => (COUNTRY_NAMES.find((x) => x[0] === c) || [c, c])[1];
    const opt = (c, n) => `<option value="${esc(n)}" data-dial="${DIAL[c] || ''}"${n === sel ? ' selected' : ''}>${esc(n)}</option>`;
    return `<option value=""${sel ? '' : ' selected'}>Choose your country</option>` + top.map((c) => opt(c, name(c))).join('') + '<option disabled>──────────</option>'
      + COUNTRY_NAMES.filter(([c]) => !top.includes(c)).map(([c, n]) => opt(c, n)).join('');
  }
  const phoneHint = (country) => { const c = (COUNTRY_NAMES.find((x) => x[1] === country) || [''])[0]; return DIAL[c] ? `e.g. ${DIAL[c]} …` : 'Your mobile number'; };
  function detailsFields(joining, d = {}) {
    const v = (k) => esc(d[k] || '');
    return `<div class="f2"><label class="f"><span>Mobile number (optional)</span><input name="phone" type="tel" maxlength="40" autocomplete="tel" placeholder="${esc(phoneHint(d.country || guessCountry()))}" value="${v('phone')}"></label>
        <label class="f"><span>Country</span><select name="country" autocomplete="country-name">${countryOptions(d.country || guessCountry())}</select></label></div>
      ${joining ? '' : `<label class="f"><span>Business name (optional)</span><input name="team" maxlength="80" autocomplete="organization" value="${v('biz')}"></label>
        <label class="f"><span>ABN / TIN / Tax ID (optional)</span><input name="tax_number" maxlength="40" value="${v('tax_number')}"></label>
        <label class="f"><span>Business address (optional)</span><input name="address" maxlength="300" autocomplete="street-address" value="${v('address')}"></label>
        <p class="fhint" style="margin:-4px 0 14px">You can add or change any of these later.</p>`}`;
  }
  function readDetails(f) {
    const v = (k) => String(f.get(k) || '').trim();
    return { you: v('you'), phone: v('phone'), country: v('country'), email: v('email'), biz: v('team'), legal_name: v('legal_name'), tax_number: v('tax_number'), address: v('address'), joining: !!params.get('join') };
  }
  function wireCountry(root) {
    const cs = root.querySelector('[name=country]'); const ph = root.querySelector('[name=phone]');
    if (cs && ph) cs.onchange = () => { const dd = cs.selectedOptions[0] && cs.selectedOptions[0].dataset.dial; ph.placeholder = dd ? `e.g. ${dd} …` : 'Your mobile number'; };
  }
  function setupTeam(note = '', mode = params.get('join') ? 'join' : 'new') {
    const join = params.get('join') || '';
    $app.className = 'acct'; document.title = 'Riyeser'; tabIcon(false);
    const md = (S.user && S.user.user_metadata && S.user.user_metadata.riyeser_signup) || {};
    const newForm = `<form id="cf"><h1>A few details</h1><p>Nearly done. This is how you'll appear in Riyeser.</p>
        <label class="f"><span>Your name</span><input name="you" required maxlength="60" autocomplete="name" value="${esc(md.you || '')}"></label>
        <label class="f"><span>Contact email</span><input name="email" type="email" required maxlength="120" autocomplete="email" value="${esc(md.email || (S.user && S.user.email) || '')}"></label>
        ${detailsFields(false, md)}
        <button class="btn p w">Finish signing up</button></form>
      <div class="or">Joining someone else's business?</div>
      <button type="button" class="btn w" id="tojoin">Join with their code</button>`;
    const myName = md.you || (S.user && S.user.user_metadata && S.user.user_metadata.full_name) || '';
    const joinForm = `<form id="jf" novalidate><h1 id="jfh">Join someone's business</h1><p>Type the code they gave you: a personal join code (like JOIN-T8VA-2QHK), a Company ID (like RIY-7K3M-Q2) or a branch code. It sends them a request to join, and an owner or admin approves you.</p>
        <label class="f"><span>Their code</span><input name="code" value="${esc(join)}" required autocapitalize="characters" placeholder="JOIN-… or RIY-…"></label>
        <label class="f"><span>Your name, as they'll see it</span><input name="you" required maxlength="60" autocomplete="name" value="${esc(myName)}"></label><div id="jferr"></div>
        <label class="f"><span>A note for them (optional)</span><input name="note" maxlength="300" placeholder="e.g. New at the Lautoka front desk"></label>
        <button class="btn p w">Ask to join</button></form>
      <div class="or">Not joining anyone?</div>
      <button type="button" class="btn w" id="tonew">Set up my own account</button>`;
    $app.innerHTML = `<div class="gate"><div class="gcard">
      <div class="glogo">${wordmark()}</div>
      ${note}${mode === 'join' ? joinForm : newForm}
      <div class="alt">${S.team ? '<button class="linkbtn" id="sjback">Back</button>' : '<button class="linkbtn" id="so">Cancel and log out</button>'}</div></div></div>`;
    wireCountry($app);
    const sw = $app.querySelector(mode === 'join' ? '#tonew' : '#tojoin'); sw.onclick = () => setupTeam('', mode === 'join' ? 'new' : 'join');
    const fail = (e) => setupTeam(`<div class="err">${esc(plainError(e))}</div>`, mode);
    const jf = $app.querySelector('#jf');
    if (jf && join) inviteName(join).then((n) => { const h = $app.querySelector('#jfh'); if (n && h) h.textContent = `Join ${n} on Riyeser`; });
    if (jf) jf.onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      const miss = !String(f.get('code') || '').trim() ? ['code', 'Type the code they gave you (like JOIN-T8VA-2QHK or RIY-7K3M-Q2).'] : !String(f.get('you') || '').trim() ? ['you', 'Type your name, as they\'ll see it.'] : null;
      if (miss) { jf.querySelector('#jferr').innerHTML = `<div class="err">${esc(miss[1])}</div>`; jf.querySelector(`[name=${miss[0]}]`).focus(); return; }
      try { const r = await api.requestJoin(String(f.get('code')), String(f.get('you')), String(f.get('note') || ''));
        history.replaceState(null, '', location.pathname); params.delete('join');
        if (r.status === 'member') return start();
        if (S.team) { await start(); phMsg(`Asked to join ${r.company_name || 'that business'}. They’ll approve you, then it shows under your businesses.`); return; }
        waiting(r.company_name); } catch (err) { fail(err); }
    };
    const cf = $app.querySelector('#cf'); if (cf) cf.onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      // Everyone starts as an individual; a business name makes it a business account.
      const you = String(f.get('you')).trim(); const biz = String(f.get('team') || '').trim(); const kind = biz ? 'business' : 'personal';
      const v = (k) => String(f.get(k) || '').trim();
      try { await api.createTeam(biz || you, you, { kind, country: v('country'), phone: v('phone'), email: v('email'), legal_name: v('legal_name'), tax_number: v('tax_number'), address: v('address') });
        history.replaceState(null, '', location.pathname); await start(); if (S.team) companyInfo(true); } catch (err) { fail(err); }
    };
    const so = $app.querySelector('#so'); if (so) so.onclick = async () => { await api.signOut(); gate(); };
    const sjb = $app.querySelector('#sjback'); if (sjb) sjb.onclick = () => { history.replaceState(null, '', location.pathname); params.delete('join'); start(); };
  }

  // Asked to join: wait for the company to approve (checks every 15 seconds).
  let waitTimer = null;
  /** Phase 5: accepting an email invitation, logged in. Only the invited, confirmed email can accept; the link works once. */
  async function inviteScreen(token, note = '') {
    $app.className = 'acct'; document.title = 'Accept your invitation · Riyeser'; tabIcon(false);
    const r = await api.invitePreview(token).catch(() => null);
    const ok = r && r.status === 'ok';
    $app.innerHTML = `<div class="gate"><div class="gcard" id="invcard">
      <div class="glogo">${wordmark()}</div>
      ${ok ? `<h1>Join ${esc(r.company_name)}?</h1><p>${esc(r.company_name)} added you to their business on Riyeser. You’re logged in as <b>${esc(S.user.email || '')}</b>.</p>
        ${note}<label class="f"><span>Your name, as your team will see it</span><input id="invname" maxlength="60" autocomplete="name" value="${esc(r.display_name || '')}"></label>
        <button class="btn p w" id="invok">Accept and join</button>`
        : `<h1>This invitation isn’t working</h1><p>It may have been used already, cancelled, replaced by a newer email, or be more than 7 days old. Ask the person who invited you for a new one.</p>${note}<button class="btn w" id="invskip">Continue to Riyeser</button>`}
      <div class="alt"><button class="linkbtn" id="so">Log out</button></div></div></div>`;
    const leave = () => { dropParams('invite'); start(); };
    $app.querySelector('#so').onclick = () => signOut();
    const sk = $app.querySelector('#invskip'); if (sk) sk.onclick = leave;
    const b = $app.querySelector('#invok'); if (!b) return;
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'Joining…';
      try {
        const a = await api.acceptInvite(token, ($app.querySelector('#invname') || {}).value || '');
        if (a.status === 'member') { dropParams('invite'); S.teams = await api.teams(S.user.id); try { localStorage.setItem('riyeser.team.last', a.workspace_id); } catch { /* private mode */ }
          await start(); phMsg(`You’re in ${esc(a.company_name || 'the business')}. Log in to Riyeser Central on your PC to open your programs.`, 'ok'); return; }
        return inviteScreen(token, `<div class="${a.status === 'verify' ? 'warn' : 'err'}" role="alert">${esc(a.message || 'That didn’t work.')}</div>`);
      } catch (e) { return inviteScreen(token, `<div class="err" role="alert">${esc(plainError(e))}</div>`); }
    };
  }
  function waiting(company, declined) {
    clearInterval(waitTimer);
    $app.className = 'acct'; document.title = 'Riyeser'; tabIcon(false);
    $app.innerHTML = `<div class="gate"><div class="gcard">
      <div class="glogo">${wordmark()}</div>
      ${declined ? `<h1>${esc(company)} didn't approve this</h1><p>Check with them, or ask to join with a different Company ID.</p><button class="btn p w" id="again">Try another code</button>`
        : `<h1>Waiting for ${esc(company)}</h1><p>We've asked them to let you in. As soon as an owner or admin approves you, you're in: this page checks by itself.</p>
          <div class="waitdots" aria-hidden="true"><i></i><i></i><i></i></div><button class="btn w" id="chk">Check now</button>`}
      <div class="alt"><button class="linkbtn" id="other">Use a different code</button> · <button class="linkbtn" id="so">Log out</button></div></div></div>`;
    const check = async () => {
      try {
        S.teams = await api.teams(S.user.id);
        if (S.teams.length) { clearInterval(waitTimer); return start(); }
        const r = (await api.myRequests())[0];
        if (r && r.status === 'declined') { clearInterval(waitTimer); waiting(r.company_name, true); }
      } catch { /* try again next time */ }
    };
    const on = (id, fn) => { const el = $app.querySelector(id); if (el) el.onclick = fn; };
    on('#chk', check); on('#again', () => setupTeam()); on('#other', () => { clearInterval(waitTimer); setupTeam(); });
    on('#so', async () => { clearInterval(waitTimer); await api.signOut(); gate(); });
    if (!declined) waitTimer = setInterval(check, 15000);
  }


  // ---------------- two-step log-in
  // At log-in, when it's turned on: the 6-number code from the authenticator app.
  async function codeScreen(note = '') {
    $app.className = 'acct'; document.title = 'Riyeser'; tabIcon(false);
    if (!S.ts) await tsLoad();   // what this log-in may use: the code window, backup codes, an emailed code
    $app.innerHTML = `<div class="gate"><form class="gcard" id="cs">
      <div class="glogo">${wordmark()}</div>
      <h1>🔐 Enter your code</h1><p data-ts-say data-app="Open your authenticator app and type the 6 numbers shown for Riyeser." data-backup="Type one of the backup codes you saved. Each one works once." data-email="Type the 6 numbers from the email Riyeser sent you.">Open your authenticator app and type the 6 numbers shown for Riyeser.</p>${note}
      ${codeBoxHtml('cs')}
      <button class="btn p w" id="csgo">Continue</button>
      <div class="alt">No phone and no backup codes? Ask your business’s owner, or Riyeser Support, to reset it. · <button type="button" class="linkbtn" id="so">Log out</button></div></form></div>`;
    const box = wireCodeBox($app, 'cs');
    $app.querySelector('#cscode').focus();
    $app.querySelector('#so').onclick = async () => { await api.signOut(); gate(); };
    $app.querySelector('#cs').onsubmit = async (e) => {
      e.preventDefault(); const go = $app.querySelector('#csgo'); go.disabled = true;
      try {
        if (box.mode() === 'app') {
          if (!/^\d{6}$/.test(box.code())) throw new Error('Type the 6 numbers your authenticator app shows.');
          const f = (await api.factors())[0]; await api.verifyCode(f.id, box.code()); S.aal = 'aal2'; await TS.afterCode(box.trust());
        } else await box.other();
        await start();
      } catch (err) {
        go.disabled = false; const old = $app.querySelector('#cserr'); if (old) old.remove();
        go.insertAdjacentHTML('beforebegin', `<div class="err" id="cserr" role="alert">${esc(plainError(err))}</div>`); box.focus();
      }
    };
  }

  // Turn two-step log-in on (scan a QR code, type the code) or off.
  async function security() {
    const facs = await api.factors().catch(() => []); const on = facs.length > 0;
    // Turned on since this page logged in (on another device or tab): one code brings this page up to date.
    if (on && !twoOk()) {
      modal(`<h3>🔐 Two-step log-in is on</h3><p>It was turned on for your account after this page logged in. Type the 6 numbers your authenticator app shows to use it here.</p>
        <form id="vf"><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required class="dpn" aria-label="6-number code"><div id="vferr"></div>
        <div class="mfoot"><button type="button" class="btn" id="cl">Later</button><button class="btn p">Continue</button></div></form>`, (d, close) => {
        d.querySelector('#cl').onclick = close; d.querySelector('#vf input').focus();
        d.querySelector('#vf').onsubmit = async (e) => {
          e.preventDefault();
          try { await api.verifyCode(facs[0].id, String(new FormData(e.target).get('code')).trim()); S.aal = 'aal2'; S.mfaOn = true; close(); await refreshCompany(); phMsg('✅ Two-step log-in is on for this page too.', 'ok'); }
          catch (err) { d.querySelector('#vferr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; }
        };
      });
      return;
    }
    if (on && (await tsLoad())) { S.mfaOn = true; setNav('signin'); return; }   // Settings → Login and security
    if (on) {   // an older database: the box as before
      modal(`<h3>🔐 Two-step log-in is on</h3><p>Logging in needs your password and a code from your authenticator app. That stops someone who learns your password.</p>
        ${isAdmin() ? '<p><b>As an owner or admin you need it</b> to approve people, change access and see the history.</p>' : ''}
        <div class="mfoot"><button class="btn" id="off" style="margin-right:auto;color:#b91c1c">Turn it off</button><button class="btn" id="tocpw">🔑 Change password</button><button class="btn p" id="cl">Done</button></div>`, (d, close) => {
        d.querySelector('#cl').onclick = close; d.querySelector('#tocpw').onclick = () => { close(); changePassword(); };
        d.querySelector('#off').onclick = async () => {
          if (!(await ask(isAdmin() ? 'Turn off two-step log-in? Your admin powers stop until you turn it on again.' : 'Turn off two-step log-in?'))) return;
          try { const f = (await api.factors())[0]; await api.unenrol(f.id); S.aal = 'aal1'; S.mfaOn = false; close(); Mgmt.lock(); renderSide(); if (S.nav === 'settings' || S.nav === 'manage') renderMain(); } catch (err) { tell(plainError(err)); }
        };
      });
      return;
    }
    let en;
    try { en = await api.enrol(); } catch (err) { tell(plainError(err)); return; }
    modal(`<h3>🔐 Enable two-factor authentication</h3>
      <ol class="steps"><li>Install an authenticator app on your phone, such as <b>Microsoft Authenticator</b> or <b>Google Authenticator</b> (free).</li>
      <li>In the app, add an account and <b>scan this code</b>:<div class="qr"><img src="${esc(en.qr)}" alt="QR code to scan"></div>
        <small class="muted">Can't scan? Type this key instead: <code>${esc(en.secret)}</code></small></li>
      <li>Type the <b>6 numbers</b> the app shows:</li></ol>
      <form id="vf"><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required class="dpn" aria-label="6-number code">
      <div class="mfoot"><button type="button" class="btn" id="cl">Later</button><button class="btn p">Turn it on</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = async () => { try { await api.unenrol(en.id); } catch { /* not finished: nothing to undo */ } close(); };
      d.querySelector('#vf').onsubmit = async (e) => {
        e.preventDefault();
        try { await api.verifyCode(en.id, String(new FormData(e.target).get('code')).trim()); S.aal = 'aal2'; S.mfaOn = true; close(); if (isAdmin()) Mgmt.begin();   // a code just typed: Management opens
          await refreshCompany().catch(() => renderSide()); if (S.nav === 'settings' || S.nav === 'manage' || S.nav === 'signin') renderMain();
          if (api.tsBackupNew && (await tsLoad())) { try { const r = await api.tsBackupNew(); await tsLoad(); if (S.nav === 'signin') renderMain(); return showBackupCodes(r.codes || [], { fresh: true }); } catch { /* the message below */ } }
          modal('<h3>✅ Two-step log-in is on</h3><p>Next time you log in, Riyeser asks for a code from your authenticator app.</p><div class="mfoot"><button class="btn p" id="cl">Done</button></div>', (dd, c2) => { dd.querySelector('#cl').onclick = c2; }); }
        catch (err) { tell(plainError(err)); }
      };
    });
  }

  // ---------------- change history (owners and admins)
  const HIST = {
    'workspaces.update': 'changed the company details', 'members.insert': 'added someone to the company', 'members.update': 'changed someone\'s access',
    'members.delete': 'removed someone from the company', 'branches.insert': 'added a branch', 'branches.update': 'changed a branch', 'branches.delete': 'removed a branch',
    'branch_members.insert': 'put someone in a branch', 'branch_members.delete': 'took someone out of a branch', 'devices.insert': 'linked a PC',
    'devices.delete': 'unlinked a PC', 'join_request.approved': 'approved a join request', 'join_request.declined': 'declined a join request',
    'channel.rename': 'renamed a channel', 'channel.archive': 'archived a channel', 'channel.unarchive': 'brought back a channel',
    'channel.topic': 'changed a channel\'s topic', 'channel.members': 'changed who\'s in a private channel',
    'ring_group.insert': 'made a ring group', 'ring_group.update': 'changed who answers a ring group', 'ring_group.delete': 'deleted a ring group',
    'ring_group.confirm': 'kept who answers the branch numbers',
    'link.assign_phone': 'gave a desk phone to someone', 'link.add_phone': 'added a desk phone', 'link.unassign_phone': 'took a desk phone off someone',
    'link.new_password': 'made a new phone password', 'link.set_dnd': 'changed Do not disturb', 'link.reveal_password': 'looked at a phone password (Set up a phone by hand)',
    'link.reveal_own': 'looked at their own phone password (My phone)', 'link.set_dnd_own': 'changed their own Do not disturb', 'link.name_phone': 'named or moved a desk phone',
    'link.bulk_phones': 'changed several desk phones at once', 'link.phone_action': 'restarted, rang, ignored or removed a desk phone', 'link.phone_settings': 'changed a desk phone\'s settings',
    'link.bulk_done': 'Riyeser Link Office finished a change to several phones',
    'link.support_allowed': 'let Riyeser help with the phones for an hour', 'link.support_ended': 'ended Riyeser\'s help with the phones',
    'api_key.create': 'made an API key (Connections)', 'api_key.rename': 'renamed an API key', 'api_key.access': 'changed where an API key works', 'api_key.revoke': 'revoked an API key',
    'api_webhook.create': 'added a webhook', 'api_webhook.update': 'changed a webhook', 'api_webhook.rotate': 'made a new webhook secret', 'api_webhook.delete': 'deleted a webhook', 'api_inbox.retry': 'tried a post box item again',
    'support.reported': 'reported an issue to Riyeser', 'support.reopened': 'told Riyeser an issue is still happening', 'support.fixed': 'confirmed an issue is fixed',
    'two_step.policy': 'changed the log-in rules', 'two_step.email_code': 'logged in with an emailed code',
  };
  function histLine(h) {
    const d = h.details || {}; const v = (k) => (d[k] && typeof d[k] === 'object' && 'now' in d[k] ? d[k].now : d[k]);
    const who = h.actor ? nameOf(h.actor) : 'Riyeser';
    let what = HIST[h.action] || h.action;
    if (h.action.startsWith('channel.')) {   // channel menu changes: "renamed a channel · #jobs → #site-jobs"
      const l = (k) => (Array.isArray(d[k]) ? d[k].join(', ') : '');
      const x = h.action === 'channel.rename' ? `${d.was || ''} → ${d.name || ''}` : h.action === 'channel.members'
        ? `🔒 ${d.name || ''}${l('added') ? `: added ${l('added')}` : ''}${l('removed') ? `${l('added') ? ';' : ':'} removed ${l('removed')}` : ''}`
        : h.action === 'channel.topic' ? `${d.name || ''}: ${d.topic ? `“${d.topic}”` : 'no topic'}` : d.name || '';
      return `<div class="hl"><span class="ht"><span class="hw">${esc(who)}</span> ${esc(what)}${x ? ` · <b>${esc(x)}</b>` : ''}</span> <time>${ago(h.at)}</time></div>`;
    }
    const extra = [v('display_name'), v('device_name'), v('name'), d.user_id ? nameOf(v('user_id')) : null, d.extension ? `extension ${d.extension}` : null].filter(Boolean)[0];
    const changed = h.action.endsWith('.update') ? Object.keys(d).filter((k) => d[k] && typeof d[k] === 'object' && 'was' in d[k]).map((k) => k.replace(/_/g, ' ')).join(', ') : '';
    return `<div class="hl"><span class="ht"><span class="hw">${esc(who)}</span> ${esc(what)}${extra ? ` · <b>${esc(extra)}</b>` : ''}${changed ? ` <small>(${esc(changed)})</small>` : ''}</span> <time>${ago(h.at)}</time></div>`;
  }
  async function showHistory() {
    if (needs2step()) return security();
    let rows = [];
    try { rows = await api.history(S.team.id); } catch (err) { tell(plainError(err)); return; }
    modal(`<h3>🕘 Change history</h3><p>Who changed people, access, branches, PCs, channels and company details. It can't be edited or deleted.</p>
      <div class="hist">${rows.map(histLine).join('') || '<div class="empty"><b>Nothing yet</b></div>'}</div>
      <div class="mfoot"><button class="btn" id="cl">Close</button></div>`, (d, close) => { d.querySelector('#cl').onclick = close; });
  }

  // ---------------- company admin: requests, people & access, company profile and PCs
  const branchTicks = (chosen, attr) => `<div class="pick">${S.branches.map((b) => `<label class="pk"><input type="checkbox" ${attr} value="${b.id}"${chosen.includes(b.id) ? ' checked' : ''}><span>${esc(b.name)}</span></label>`).join('') || '<p class="muted" style="padding:6px">No branches yet.</p>'}</div>`;
  const jobSelect = (cur, name = 'job') => `<select name="${name}">${JOBS.map(([k, l]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  const ago = (t) => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
  // Join requests waiting (owners and admins). Before two-step log-in only the number can be read (S7): the bell,
  // Join requests and the home still show it, and opening them asks for two-step log-in first.
  async function loadRequests() {
    if (!S.team || !(S.team.role === 'owner' || S.team.role === 'admin')) return [];
    if (isAdmin() && !needs2step()) return (await api.pendingRequests(S.team.id).catch(() => null)) || [];
    const n = await api.requestCount(S.team.id).catch(() => 0);
    return Array.from({ length: Math.max(0, Number(n) || 0) }, () => ({ waiting: true }));
  }
  async function refreshCompany() {
    [S.people, S.branches, S.teams] = await Promise.all([api.people(S.team.id), api.branches(S.team.id), api.teams(S.user.id), tsPolicyLoad()]);
    S.team = S.teams.find((t) => t.id === S.team.id) || S.team;
    S.requests = await loadRequests();
    renderSide(); if (S.home) renderHome();
    if (S.ccDraw && document.getElementById('mgopen')) S.ccDraw();
  }

  function joinRequests() {
    const body = () => `<h3>👋 Join requests</h3><p>People asking to join ${esc(S.team.name)}. Choose what they can do, then approve.</p>
      ${S.requests.length ? S.requests.map((r) => { const br = S.branches.find((b) => b.id === r.branch_id);
        return `<form class="req" data-req="${r.id}"><div class="rq-who">${av(r.id, r.display_name)}<div><b>${esc(r.display_name)}</b><small>${esc(r.email || '')}${br ? ` · asked for ${esc(br.name)}` : ''} · ${ago(r.created_at)}</small>${r.note ? `<p class="rq-note">“${esc(r.note)}”</p>` : ''}</div></div>
          <div class="rq-grid"><label class="f"><span>Job role</span>${jobSelect('staff')}</label><label class="opt sm"${isOwner() ? '' : ' title="Only the owner can make someone an admin"'}><input type="checkbox" name="admin"${isOwner() ? '' : ' disabled'}> Admin (the owner and IT staff)</label></div>
          <span class="pkh">Branches</span>${branchTicks(r.branch_id ? [r.branch_id] : [], 'name="br"')}
          <div class="row2" style="justify-content:flex-end;margin-top:8px"><button type="button" class="btn sm" data-dec="${r.id}">Decline</button><button class="btn p sm">Approve</button></div></form>`; }).join('')
        : '<div class="empty"><b>No requests right now</b>Give people the Company ID or a branch code, and they\'ll show up here.</div>'}
      <div class="mfoot"><button class="btn" id="cl">Close</button></div>`;
    modal(body(), function wire(d, close) {
      d.querySelector('#cl').onclick = close;
      const again = async () => { await refreshCompany(); d.querySelector('.mcard').innerHTML = body(); wire(d, close); };
      d.querySelectorAll('[data-dec]').forEach((b) => b.onclick = async () => { if (!(await ask('Decline this request?'))) return;
        try { await api.decideJoin(b.dataset.dec, false, null, false, []); } catch (err) { tell(plainError(err)); } again(); });
      d.querySelectorAll('form[data-req]').forEach((f) => f.onsubmit = async (e) => { e.preventDefault();
        const job = f.querySelector('[name=job]').value; const admin = f.querySelector('[name=admin]').checked;
        const brs = [...f.querySelectorAll('[name=br]:checked')].map((x) => x.value);
        try { await api.decideJoin(f.dataset.req, true, job, admin, brs); } catch (err) { tell(plainError(err)); } again(); });
    });
  }

  function peopleAccess() {
    const body = () => `<h3>People & access</h3><p>What each person can do and which branches they're in. Changes apply straight away, on every device.${isOwner() ? '' : ' Only the owner can make someone an admin or take it away.'}</p>
      ${S.people.map((p) => { const mine = S.branches.filter((b) => b.people.includes(p.user_id)).map((b) => b.id); const owner = p.role === 'owner';
        return `<details class="brm"><summary>${av(p.user_id, p.display_name)} <b>${esc(p.display_name)}</b> <span class="muted">${owner ? 'Owner' : jobName(p.job_role)}${p.role === 'admin' ? ' · admin' : ''}</span></summary>
          <form data-person="${p.user_id}">${owner ? '<p class="muted">The owner can do everything.</p>' : `<div class="rq-grid"><label class="f"><span>Job role</span>${jobSelect(p.job_role)}</label>
          <label class="opt sm"${isOwner() ? '' : ' title="Only the owner can make someone an admin or take it away"'}><input type="checkbox" name="admin"${p.role === 'admin' ? ' checked' : ''}${isOwner() ? '' : ' disabled'}> Admin (the owner and IT staff)</label></div>`}
          <span class="pkh">Branches</span>${branchTicks(mine, 'name="br"')}
          <div class="row2" style="justify-content:flex-end;margin-top:8px">${owner || p.user_id === S.user.id || (p.role === 'admin' && !isOwner()) ? '' : `<button type="button" class="btn sm" data-remove="${p.user_id}" style="color:#b91c1c">Remove from company</button>`}<button class="btn p sm">Save</button></div></form></details>`; }).join('')}
      <div class="mfoot"><button class="btn" id="cl">Close</button></div>`;
    modal(body(), function wire(d, close) {
      d.querySelector('#cl').onclick = close;
      const again = async () => { await refreshCompany(); d.querySelector('.mcard').innerHTML = body(); wire(d, close); };
      d.querySelectorAll('form[data-person]').forEach((f) => f.onsubmit = async (e) => { e.preventDefault();
        const j = f.querySelector('[name=job]'); const a = f.querySelector('[name=admin]');
        try { await api.setAccess(S.team.id, f.dataset.person, j ? j.value : 'staff', a ? a.checked : false, [...f.querySelectorAll('[name=br]:checked')].map((x) => x.value)); }
        catch (err) { tell(plainError(err)); } again(); });
      d.querySelectorAll('[data-remove]').forEach((b) => b.onclick = async () => {
        if (!(await ask(`Remove ${nameOf(b.dataset.remove)} from ${S.team.name}? They lose access on all their devices. Their old messages stay.`))) return;
        try { await api.removePerson(S.team.id, b.dataset.remove); } catch (err) { tell(plainError(err)); } again(); });
    });
  }

  // The plan: each program's state, and people included (the owner's Company panel).
  // "4 people · 3 included in each program, then US$7 a month each" (PRICE_EXTRA_USER): users are charged per paid program.
  const peopleText = (lic) => `${lic.seats.used} ${lic.seats.used === 1 ? 'person' : 'people'} · ${PRICE.users_included} included per plan`;
  function planHtml(lic) {
    // Riyeser Estimate shows once the database sends it; its trial starts the first time it's used.
    return `<div class="plan">${[['basic', 'Accounting Basics'], ['plus', 'Accounting Plus'], ['bookings', 'Bookings'], ['calls', 'Riyeser Link Chat'], ['payroll', 'Payroll'], ['pos', 'POS'], ['as_built', 'As Built'], ['estimate', 'Riyeser Estimate']].filter(([k]) => k !== 'estimate' || (lic.modules || {})[k]).map(([k, n]) => { const v = (lic.modules || {})[k] || {};
        const d = (x) => (x ? new Date(x).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
        const txt = v.status === 'active' ? `Paid${v.paid_until ? ' until ' + d(v.paid_until) : ''}` : v.status === 'trial' && v.starts_on_first_use && !v.trial_ends ? 'Free for 30 days from first use' : v.status === 'trial' ? `Free trial · ${v.days_left} day${v.days_left === 1 ? '' : 's'} left` : v.status === 'cancelled' ? (v.active ? 'Cancelled · works until ' + d(v.paid_until) : 'Cancelled') : 'Trial ended';
        return `<div><span>${n}</span><span class="pl ${v.status === 'active' ? 'ok' : v.active ? (v.days_left <= 14 ? 'warn' : '') : 'bad'}">${txt}</span></div>`; }).join('')}
        ${lic.seats ? `<div><span>People</span><span class="pl">${peopleText(lic)}${lic.early_bird ? ' · founding price' : ''}</span></div>` : ''}</div>`;
  }
  async function companyInfo(justMade) {
    const admin = isAdmin(); const t = S.team;
    const devs = admin ? await api.devices(t.id).catch(() => []) : [];
    let lic = admin ? await api.licence(t.id).catch(() => null) : null;
    if (!lic || !lic.modules || !lic.seats) lic = null;   // not set up online yet: no plan to show
    const field = (k, label, max = 120) => `<label class="f"><span>${label}</span><input name="${k}" value="${esc(t[k] || '')}" maxlength="${max}"${admin ? '' : ' readonly'}></label>`;
    modal(`<h3>${esc(t.name)}</h3>${justMade ? '<div class="ok">Your company is set up. Give your staff and branches the Company ID below: they ask to join, and you approve them.</div>' : ''}
      <div class="cid"><small>Company ID</small><span class="code" id="cidv">${esc(t.company_code || '')}</span><button class="btn sm" id="cpid">Copy</button></div>
      <p class="muted small" style="margin:4px 0 14px">Everyone in the company, on every Riyeser program and PC, links with this ID. ${admin ? 'Anyone who joins with a code (this ID, a branch code or a join code) needs an owner or admin to approve them.' : ''}</p>
      <form id="cof">${field('name', 'Business name', 80)}${field('tax_number', 'ABN / TIN / Tax ID', 40)}${field('address', 'Address', 300)}${field('phone', 'Phone', 40)}${field('email', 'Email')}${field('country', 'Country', 60)}
      ${lic && isOwner() ? `<h4 style="margin:16px 0 6px">Your plan</h4>${planHtml(lic)}
        <p class="muted small" style="margin:6px 0 0">Free forever: Riyeser Central, Invoices, PDF, Riyeser Documents and Riyeser Link Chat. To add programs or pay, use Billing on your Riyeser home page.</p>` : ''}
      ${admin && devs.length ? `<h4 style="margin:16px 0 6px">Linked PCs</h4><div class="devs">${devs.map((dv) => `<div><span><b>${esc(dv.device_name || 'A PC')}</b><small>${esc(nameOf(dv.user_id))} · ${esc(dv.platform || '')} · seen ${ago(dv.last_seen)}</small></span><button type="button" class="btn sm" data-unlink="${dv.id}">Unlink</button></div>`).join('')}</div>` : ''}
      <div class="mfoot"><button type="button" class="btn" id="cl">Close</button>${admin ? '<button class="btn p">Save</button>' : ''}</div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      d.querySelector('#cpid').onclick = async () => { try { await navigator.clipboard.writeText(t.company_code); d.querySelector('#cpid').textContent = 'Copied'; } catch { /* select it instead */ } };
      d.querySelectorAll('[data-unlink]').forEach((b) => b.onclick = async () => { if (!(await ask('Unlink this PC? It stops getting the company\'s information until someone links it again. Nothing is deleted.'))) return;
        try { await api.unlinkDevice(b.dataset.unlink); b.closest('div').remove(); } catch (err) { tell(plainError(err)); } });
      d.querySelector('#cof').onsubmit = async (e) => { e.preventDefault(); if (!admin) return close();
        const f = new FormData(e.target); const pr = Object.fromEntries(['name', 'tax_number', 'address', 'phone', 'email', 'country'].map((k) => [k, String(f.get(k) || '')]));
        try { await api.updateCompany(t.id, pr); await refreshCompany(); close(); } catch (err) { tell(plainError(err)); } };
    });
  }

  // ------------------------------------------------------------------ the business's details
  // Owner, 9 Dec 2026: Riyeser Link Chat's chat and calls were deleted ("delete all other apps besides Invoices and POS");
  // logging in loads the business and opens the customer portal.
  async function loadTeam(id) {
    if (S.team && S.team.id !== id) { Mgmt.reset(); if (S.nav === 'manage') S.nav = 'settings'; }   // another business: Management locks
    S.team = S.teams.find((t) => t.id === id) || S.teams[0];
    try { localStorage.setItem('riyeser.team.last', S.team.id); localStorage.setItem('riyeser.member.' + S.user.id, JSON.stringify({ id: S.team.id, name: S.team.name })); } catch { /* private mode */ }
    [S.people, S.features, S.branches, S.requests] = await Promise.all([api.people(S.team.id),
      api.features(S.team.id).catch(() => ({})), api.branches(S.team.id).catch(() => []), loadRequests(),
      api.formerMembers(S.team.id).catch(() => null).then((r) => { S.former = Object.fromEntries((r || []).map((x) => [x.user_id, x.display_name])); }),
      // what People → Access lets this person do (multi-shop): null on an older database
      (api.accessOverview && !['owner', 'admin'].includes(S.team.role) ? api.accessOverview(S.team.id).catch(() => null) : Promise.resolve(null)).then((a) => { S.myAccess = a && a.me ? a.me : null; }),
      tsPolicyLoad(), S.ts ? null : tsLoad(), api.factors().then((f) => { S.mfaOn = f.length > 0; }).catch(() => {})]);   // easier two-step: the business's log-in rules and mine
    S.home = true; S.wsReady = null;
    Hist.start('home');
    renderHome();
  }


  // ------------------------------------------------------------------ Riyeser home (the account's front page on the website)
  // Releases are in the public downloads repository (docs/GOING-PRIVATE.md on main): change its name here.
  const REL = 'https://github.com/raka1987/riyeser-downloads/releases/latest/download/';
  const APPS = [
    ['central', 'Riyeser Central', 'Your home screen on the PC. Installs and updates everything.', 'RiyeserCentral-Setup.exe', 'free'],
    ['accounting-basics', 'Accounting Basics', 'Invoices, quotes, customers and stock.', 'RiyeserAccountingBasics-Setup.exe', 'basic'],
    ['accounting', 'Accounting Plus', 'Full books: banking, BAS, payroll, jobs.', 'RiyeserAccountingPlus-Setup.exe', 'plus'],
    ['invoices', 'Invoices', 'Quotes and invoices, free.', 'RiyeserInvoices-Setup.exe', 'free'],
    ['pos', 'POS', 'The till for shops and restaurants.', 'RiyeserPOS-Setup.exe', 'pos'],
    ['bookings', 'Bookings', 'Jobs, appointments and tables.', 'RiyeserBookings-Setup.exe', 'bookings'],
    ['payroll', 'Payroll', 'Staff, timesheets and pay runs.', 'RiyeserPayroll-Setup.exe', 'payroll'],
    ['pdf', 'PDF Plus', 'Fill, sign and edit PDFs.', 'RiyeserPDF-Setup.exe', 'free'],
    ['documents', 'Documents', 'Scan, file and find office documents.', 'RiyeserDeskAssistant-Setup.exe', 'free'],
  ];
  const shortDay = (d) => new Date(d + (String(d).length === 10 ? 'T00:00:00' : '')).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  function licLine(lic, key) {
    if (key === 'free') return '<span class="pl ok">Free forever</span>';
    const v = lic && lic.modules && lic.modules[key]; if (!v) return '<span class="pl">Free for 30 days</span>';
    if (v.status === 'active' && practiceMod(key)) return `<span class="pl">Practice payment (test)${v.paid_until ? ` to ${shortDay(v.paid_until)}` : ''}</span>`;
    if (v.status === 'active') return `<span class="pl ok">Paid${v.paid_until ? ` to ${shortDay(v.paid_until)}` : ''}</span>`;
    if (v.status === 'trial') return `<span class="pl${v.days_left <= 14 ? ' warn' : ''}">Free trial${v.trial_ends ? ` to ${shortDay(v.trial_ends)}` : ''} · ${v.days_left} day${v.days_left === 1 ? '' : 's'} left</span>`;
    return '<span class="pl bad">Not active</span>';
  }
  // S4: the plan, file storage, billing and help requests load together, once per business; the home shows without
  // waiting and fills them in when they're in.
  function homeData(t) {
    if (S.homeFor === t.id && S.homeData) return S.homeData;
    S.homeFor = t.id; S.homeReady = false; S.billing = undefined;
    const admin = isAdmin(); const owner = isOwner();
    const lic = S.homeLic !== undefined && S.homeLicFor === t.id ? null
      : (admin ? api.licence(t.id).catch(() => null) : Promise.resolve(null)).then((v) => { S.homeLic = v; S.homeLicFor = t.id; });
    S.homeData = Promise.all([lic,
      (admin ? api.devices(t.id).catch(() => null) : Promise.resolve(null)).then((v) => { S.homePcs = v; }),   // FIX-09: the Connect your computer step
      owner ? loadBilling() : null, loadHelp(),
      (api.subscription ? api.subscription(t.id).catch(() => null) : Promise.resolve(null)).then((v) => { S.homeSub = v; }),
      (!APPS_ON && api.products ? api.products(t.id).catch(() => null) : Promise.resolve(null)).then((v) => { S.homeProducts = v; })]).then(() => { if (S.homeFor === t.id) S.homeReady = true; });
    return S.homeData;
  }
  async function renderHome() {
    const t = S.team; const fresh = !(S.homeFor === t.id && S.homeReady);
    const ready = homeData(t);
    if (!fresh) await Promise.all([isOwner() && S.billing === undefined ? loadBilling() : null, loadHelp()]);
    if (S.view === 'phones' || S.view === 'myphone' || S.view === 'connections') return;   // the Phones, My phone or Connections page opened meanwhile (?phones, ?myphone, ?connections)
    drawHome(true);
    if (fresh) { await ready; if (S.home && S.team === t && !S.view && $app.querySelector('.hmain')) drawHome(false); }
  }
  // Customer experience (2 Dec 2026): the home starts with what you have and what to do next (your plans and their trial,
  // getting Riyeser Central, your applications), then Apps, Billing and Account. No set-up checklist: business details,
  // people and two-factor authentication are under Account, asked for when something needs them.
  const PLAN_APPS = { business: [['accounting', 'Accounting Plus', 'accounting'], ['bookings', 'Bookings', 'bookings'], ['link', 'Riyeser Link Chat', 'link'], ['payroll', 'Payroll', 'payroll'], ['pos', 'POS', 'pos']],
    pro: [['invoices', 'Invoices', 'invoices'], ['accounting-basics', 'Accounting Basics', 'accounting-basics'], ['pdf', 'PDF Plus', 'pdf'], ['documents', 'Documents', 'documents'], ['estimate', 'Estimate', 'estimate'], ['as-built', 'As Built', 'services'], ['col-pro-tools', '10 Pro Tools programs', 'pro']] };
  const CX_ICONS = { home: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11l8-7 8 7v8.5a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/></svg>',
    grid: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="4" y="4" width="7" height="7" rx="1.2"/><rect x="13" y="4" width="7" height="7" rx="1.2"/><rect x="4" y="13" width="7" height="7" rx="1.2"/><rect x="13" y="13" width="7" height="7" rx="1.2"/></svg>',
    card: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="1.8"/><path d="M3 10h18M6.5 15h4"/></svg>',
    user: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.8-6.5 7.5-6.5s6.7 2.5 7.5 6.5z"/></svg>' };
  const onWindows = () => /Windows NT/.test(navigator.userAgent) && !/Mobile|Phone|Tablet/i.test(navigator.userAgent);
  function subPlans() { const sub = S.homeSub && Array.isArray(S.homeSub.plans) ? S.homeSub.plans : null; return sub; }
  function planStateLine(p) {
    if (p.status === 'trial') return `<span class="pl${p.days_left <= 14 ? ' warn' : ''}">Free trial</span><span class="cxwhen">Ends ${esc(longDay(p.trial_ends))} · ${p.days_left} day${p.days_left === 1 ? '' : 's'} left</span>`;
    if (p.status === 'active') return `<span class="pl ok">Paid</span>${p.paid_until ? `<span class="cxwhen">Paid to ${esc(longDay(p.paid_until))}</span>` : ''}`;
    if (p.status === 'cancelled') return `<span class="pl warn">Cancelled</span>${p.paid_until ? `<span class="cxwhen">Works until ${esc(longDay(p.paid_until))}</span>` : ''}`;
    if (p.status === 'available') return '<span class="pl">Not started</span><span class="cxwhen">30 days free when you start it</span>';
    return '<span class="pl bad">Trial ended</span><span class="cxwhen">Your records are kept. Activate to carry on with new work.</span>';
  }
  function subAction(p, owner) {
    if (!owner) return '';
    if (p.status === 'available') return `<button class="btn sm p" data-cxtrial="${p.plan}">Start free trial</button>`;
    if (p.status === 'trial') return `<button class="btn sm" data-cxbuy="${p.plan}">Choose how to pay</button>`;
    if (p.status === 'ended' || p.status === 'cancelled') return `<button class="btn sm p" data-cxbuy="${p.plan}">Activate subscription</button>`;
    return '';
  }
  function cxHomeHtml(owner) {
    const sub = subPlans(); const on = sub ? sub.filter((p) => ['trial', 'active', 'cancelled'].includes(p.status)) : [];
    const none = sub && !on.length && sub.some((p) => p.status === 'available');
    const plansHtml = !sub ? `<p class="muted small" role="status">${S.homeReady ? 'Your plan isn’t available right now.' : 'Loading your plan…'}</p>`
      : `<div class="cxplans">${sub.map((p) => `<div class="cxplan" data-plan="${p.plan}"><img src="/assets/icons/${p.plan === 'pro' ? 'col-pro-tools' : 'col-business-tools'}.svg" alt="" width="40" height="40"><div><b>${esc(p.name)}</b><span class="cxst">${planStateLine(p)}</span></div>${subAction(p, owner)}</div>`).join('')}</div>
        ${on.some((p) => p.status === 'trial') ? '<p class="muted small">No payment is required during your free trial.</p>' : ''}`;
    const win = onWindows();
    const central = `<section class="cxcard" id="cxcentral" aria-labelledby="cxcentralh"><img src="/assets/icons/central.svg" alt="" width="48" height="48">
      <div><h2 id="cxcentralh">Get Riyeser Central</h2><p>Your home screen on a Windows computer. Log in with ${esc(S.user.email || 'your email')}, and it installs your applications.</p>
      <div class="cxbtns">${win ? '<a class="btn p" id="cxdl" href="/download/central.html">Download for Windows</a>' : ''}
        <button class="btn${win ? '' : ' p'}" id="cxmail">Email me the download link</button><button class="btn" id="cxcopy">Copy link</button></div>
      ${win ? '' : '<p class="muted small">Riyeser Central runs on Windows 10 and 11. Open the link on your Windows computer.</p>'}</div></section>`;
    const tiles = on.flatMap((p) => (PLAN_APPS[p.plan] || []).map(([icon, name, key]) => ({ icon, name, plan: p.name, key, status: p.status })));
    const appsHtml = `<section class="cxapps" aria-labelledby="cxappsh"><h2 id="cxappsh">Your applications</h2>
      ${tiles.length ? `<div class="cxtiles">${tiles.map((x) => `<a class="cxtile" href="${x.key === 'link' ? '#' : x.key === 'pro' ? '/pro/' : `/download/${x.key === 'accounting' ? 'accounting-plus' : x.key}.html`}"${x.key === 'link' ? ' data-cxopen="link"' : ''}><img src="/assets/icons/${x.icon}.svg" alt="" width="40" height="40"><span><b>${esc(x.name)}</b><small>${esc(x.plan)}</small></span></a>`).join('')}</div>`
        : `<p class="muted">${sub ? 'Choose what to try: press Start free trial on Business Suite or Pro Tools above. Each is free for 30 days.' : ''}</p>`}
      <p class="muted small">Always free: <a href="/download/central.html">Riyeser Central</a> and the <a href="/tools/">Free Tools</a>.</p></section>`;
    return `<section class="cxsec" id="cx-home" aria-labelledby="cxhomeh">
      <h1 id="cxhomeh">Welcome${(S.people.find((x) => x.user_id === S.user.id) || {}).display_name ? ', ' + esc((S.people.find((x) => x.user_id === S.user.id) || {}).display_name.split(' ')[0]) : ''}</h1>
      ${S.welcome ? '<p class="cxready" role="status">Your account is ready.</p>' : ''}
      <div class="cxgrid"><section class="cxcard cxsub" id="cxsub" aria-labelledby="cxsubh"><div><h2 id="cxsubh">${none ? 'Choose what to try' : 'Your subscription'}</h2>${none ? `<p class="muted small">${owner ? 'Each plan is free for 30 days from when you start it. No card needed.' : 'The owner chooses which plans to try.'}</p>` : ''}${plansHtml}</div></section>${central}</div>
      ${appsHtml}</section>`;
  }
  // Your products (owner, 9 Dec 2026: no Riyeser Central; each program runs on its own). Logging in to a program with this
  // account starts that product's 30-day free trial for the business, once (activate_product); this lists where each stands.
  const PRODUCT_PAGES = { invoices: 'invoices', pos: 'pos' };
  function productLine(p) {
    const st = p.status;
    if (st === 'trial') return `Free trial: ${p.days_left === 1 ? '1 day' : (p.days_left || 0) + ' days'} left${p.trial_ends ? ` (ends ${esc(longDay(p.trial_ends))})` : ''}.`;
    if (st === 'active') return p.paid_until ? `Paid until ${esc(longDay(p.paid_until))}.` : 'On.';
    if (st === 'cancelled') return p.active && p.paid_until ? `Cancelled. Works until ${esc(longDay(p.paid_until))}.` : 'Cancelled.';
    if (st === 'ended') return 'Free trial ended. Your records are kept.';
    return 'Download it, then log in to it with this account: that starts your 30-day free trial. No card needed.';
  }
  function cxProductsHtml() {
    const list = Array.isArray(S.homeProducts) ? S.homeProducts : null;
    const rows = list ? list.map((p) => {
      const page = PRODUCT_PAGES[p.module];
      return `<li class="cxprod" data-product="${esc(p.module)}"><div><b>${esc(p.name || p.module)}</b> <span class="cxpst cxpst-${esc(p.status || 'available')}">${esc({ trial: 'Free trial', active: 'Paid', cancelled: 'Cancelled', ended: 'Trial ended' }[p.status] || 'Not started')}</span>
        <p class="muted small">${productLine(p)}</p></div>${page ? `<a class="btn sm" href="/products/${page}.html">${p.status === 'available' ? 'Download' : 'Details'}</a>` : ''}</li>`;
    }).join('') : '';
    return `<section class="cxcard" id="cxproducts" aria-labelledby="cxproductsh"><div><h2 id="cxproductsh">Your products</h2>
      ${list ? (rows ? `<ul class="cxprods">${rows}</ul>` : '<p class="muted small">No products yet.</p>') : `<p class="muted small">${S.homeReady ? 'Your products couldn’t be loaded. Refresh the page to try again.' : 'Loading…'}</p>`}
      <p class="muted small">Each program is free for 30 days from when someone in your business first signs in to it with their Riyeser account.</p></div></section>`;
  }
  // While Riyeser is rebuilt (APPS_ON off): a welcome and a plain note instead of plans, Central and the applications.
  function cxFreshHtml() {
    const me = S.people.find((x) => x.user_id === S.user.id) || {};
    return `<section class="cxsec" id="cx-home" aria-labelledby="cxhomeh">
      <h1 id="cxhomeh">Welcome${me.display_name ? ', ' + esc(me.display_name.split(' ')[0]) : ''}</h1>
      ${S.welcome ? '<p class="cxready" role="status">Your account is ready.</p>' : ''}
      ${cxProductsHtml()}
      <section class="cxcard" id="cxfresh" aria-labelledby="cxfreshh"><div><h2 id="cxfreshh">New Riyeser apps are on the way</h2>
        <p>We’re rebuilding Riyeser from the ground up. Your account, your business details and your people are kept here, and nothing you had is deleted.</p>
        <p class="muted small">Questions? Email <a href="mailto:info@riyeser.com">info@riyeser.com</a>.</p></div></section></section>`;
  }
  // ------------------------------------------------------------------ the customer portal (owner, 9 Dec 2026)
  // "Customer portal … clean, customers like the interface": the signed-in home is a portal with a side menu, opening on
  // My Apps. Tabs (the address's #part): My Apps · Team · Billing · Access codes · Support · Account. Everything is the
  // real data and the same calls as before (my_products, members.programs, person invites, join requests, my_billing,
  // refunds, help requests). PORTAL_ON false brings back the older home (drawHome below); window.__RIYESER_OLD_HOME is
  // for the tests of that older home only (team/test/apps-on.js sets it).
  const PORTAL_ON = window.__RIYESER_OLD_HOME !== true;
  const PT_APPS = {   // the apps on riyeser.com today (website/content/products.mjs): colour, words, where they open
    invoices: { name: 'Invoices', color: '#2563eb', icon: 'invoices', text: 'Quotes, invoices and getting paid', users: '3 users included · one bookkeeper free', open: '/invoices/', file: 'RiyeserInvoices-Setup.exe', page: '/products/invoices.html' },
    pos: { name: 'POS', color: '#059669', icon: 'pos', text: 'The till for your counter', users: 'Unlimited cashiers', file: 'RiyeserPOS-Setup.exe', page: '/products/pos.html' },
  };
  const PT_PROGS = ['invoices', 'pos'];   // apps a person can be given (members.programs; null = every program)
  const ALL_PROGS = ['accounting-basics', 'accounting', 'pos', 'invoices', 'bookings', 'estimate', 'payroll', 'link', 'documents', 'pdf', 'asbuilt'];
  const PT_TABS = [['apps', 'My Apps', 'grid'], ['team', 'Team', 'team', 'admin'], ['billing', 'Billing', 'card', 'owner'], ['refunds', 'Refunds', 'refund', 'owner'], ['codes', 'Access codes', 'key', 'admin'], ['support', 'Support', 'help'], ['account', 'Account', 'user']];
  const PT_IC = { ...CX_ICONS,
    team: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.7.8 2.7 2.6 3 5.2"/></svg>',
    refund: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
    key: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4.5"/><path d="M11.2 11.8 20 3M16.5 6.5l2.5 2.5M14 9l2 2"/></svg>',
    help: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13a8 8 0 1 1 16 0v3a3 3 0 0 1-3 3h-2v-6h5M4 13v3a3 3 0 0 0 3 3h2v-6H4"/></svg>' };
  const ptCan = (need) => !need || (need === 'admin' ? isAdmin() : isOwner());
  const ptTab = () => { const h = location.hash.replace(/^#/, ''); const t = PT_TABS.find((x) => x[0] === h && ptCan(x[3])); return t ? t[0] : 'apps'; };
  const ptState = (st) => ({ trial: ['Free trial', 'warn'], active: ['Paid', 'ok'], cancelled: ['Cancelled', 'warn'], ended: ['Trial ended', 'bad'] }[st] || ['Not started', '']);
  const ptProgs = (uid) => { const a = (S.ptAccess || []).find((x) => x.user_id === uid); return a ? a.programs : null; };   // null: every program
  const ptHas = (p, mod) => p.role === 'owner' || !ptProgs(p.user_id) || ptProgs(p.user_id).includes(mod);
  const ptInvitesWaiting = () => (S.ptInvites || []).filter((i) => !i.used_at && !i.cancelled_at && (!i.expires_at || new Date(i.expires_at) > new Date()));
  async function ptLoadTeam() {
    if (!isAdmin()) return;
    [S.ptAccess, S.ptInvites] = await Promise.all([api.personAccess ? api.personAccess(S.team.id).catch(() => null) : null, api.personInvites ? api.personInvites(S.team.id).catch(() => null) : null]);
  }
  function ptAppsHtml(owner, admin) {
    const list = Array.isArray(S.homeProducts) ? S.homeProducts : null; const win = onWindows();
    const cards = (list || []).map((p) => { const a = PT_APPS[p.module] || { name: p.name || p.module, color: '#0b1b3a', icon: 'grid', text: '' }; const [st, cls] = ptState(p.status);
      const users = S.people.filter((x) => ptHas(x, p.module)).length;
      return `<article class="pt-app" style="--acc:${a.color}" data-app="${esc(p.module)}"><div class="pt-apph">${a.icon !== 'grid' ? `<img src="/assets/icons/${a.icon}.svg" alt="" width="52" height="52">` : ''}<div><h2>${esc(a.name)}</h2><span>${esc(a.text)}</span></div><span class="pl ${cls}">${st}</span></div>
        <p class="pt-line">${productLine(p)}</p>
        <div class="pt-stats"><div><small>Status</small><b>${p.status === 'trial' ? `${p.days_left || 0} days left` : st}</b></div><div><small>People using it</small><b>${users}</b></div><div><small>${p.status === 'active' ? 'Paid until' : 'Trial ends'}</small><b>${p.status === 'active' && p.paid_until ? esc(shortDay(p.paid_until)) : p.trial_ends ? esc(shortDay(p.trial_ends)) : '—'}</b></div></div>
        <div class="pt-btns">${a.open ? `<a class="btn p acc" href="${a.open}?ws=${encodeURIComponent(S.team.id)}">Open ${esc(a.name)}</a>` : ''}${a.file ? `<a class="btn${a.open ? '' : ' p acc'}" href="${REL}${a.file}">${win ? 'Download for Windows' : 'Windows download'}</a>` : ''}${a.page ? `<a class="pt-more" href="${a.page}">What it does</a>` : ''}</div>
</article>`; }).join('');
    const needs = [];
    if (admin && S.requests.length) needs.push(['team', `${S.requests.length} ${S.requests.length === 1 ? 'person wants' : 'people want'} to join`, S.requests.map((r) => r.display_name).slice(0, 3).join(', '), 'Review']);
    (list || []).filter((p) => p.status === 'trial' && p.days_left <= 7).forEach((p) => needs.push(['apps', `${(PT_APPS[p.module] || p).name}: free trial ends in ${p.days_left} ${p.days_left === 1 ? 'day' : 'days'}`, 'Your records are kept either way.', owner ? 'See billing' : '']));
    const due = owner && S.billing ? (S.billing.orders || []).filter((o) => o.method === 'bank' && !['paid', 'void'].includes(o.status)) : [];
    due.forEach((o) => needs.push(['billing', `Invoice ${o.ref} is waiting to be paid`, `${money(o.total)} · due ${shortDay(o.due_date)}`, 'View']));
    const unread = (S.tickets || []).filter((t) => Number(t.unread)); unread.forEach((t) => needs.push(['support', `New reply: ${t.subject}`, t.ref, 'Read']));
    const me = S.people.find((x) => x.user_id === S.user.id) || {};
    return `<div class="pt-head"><div><h1>My Apps</h1><p>${me.display_name ? `Hello, ${esc(me.display_name.split(' ')[0])}. ` : ''}Open an app, or download it for a new computer.</p></div><span class="muted small">Every app signs in with this Riyeser account</span></div>
      ${S.welcome ? '<p class="cxready" role="status">Your account is ready.</p>' : ''}
      ${list ? `<div class="pt-apps">${cards}</div>` : `<p class="muted" role="status">${S.homeReady ? 'Your apps couldn’t be loaded. Refresh the page to try again.' : 'Loading your apps…'}</p>`}
      <div class="pt-two"><section class="pt-card" aria-labelledby="ptneedh"><h2 id="ptneedh">Needs you</h2>
        ${needs.length ? needs.map(([tab, t, s, b]) => `<button class="pt-need" data-go="${tab}"><span><b>${esc(t)}</b><small>${esc(s)}</small></span>${b ? `<span class="pt-go">${b}</span>` : ''}</button>`).join('') : '<p class="muted">Nothing needs you right now.</p>'}</section>
      <section class="pt-card" aria-labelledby="ptnexth"><h2 id="ptnexth">Coming to Riyeser</h2><p class="muted">We’re rebuilding Riyeser one app at a time. New apps will appear here, ready to try free for 30 days.</p></section></div>`;
  }
  function ptChips(p, mods) { return PT_PROGS.map((m) => { const a = PT_APPS[m]; const on = mods ? mods.includes(m) : ptHas(p, m);
    return `<button type="button" class="pt-chip${on ? ' on' : ''}" style="--acc:${a.color}" aria-pressed="${on}" data-acc="${esc(p.user_id || '')}" data-mod="${m}"${p.role === 'owner' ? ' disabled title="The owner can use every app"' : ''}>${a.name}</button>`; }).join(''); }
  function ptTeamHtml() {
    const inv = ptInvitesWaiting(); const owner = isOwner();
    return `<div class="pt-head"><div><h1>Team</h1><p>Choose who can use each app. Changes apply the next time they open it.</p></div><button class="btn p" id="ptadd">+ Add a team member</button></div>
      <div class="pt-tiles">${PT_PROGS.map((m) => `<div class="pt-tile" style="--acc:${PT_APPS[m].color}"><small>${PT_APPS[m].name}</small><b>${S.people.filter((x) => ptHas(x, m)).length} ${S.people.filter((x) => ptHas(x, m)).length === 1 ? 'person' : 'people'}</b><span class="muted small">${PT_APPS[m].users}</span></div>`).join('')}
        <div class="pt-tile"><small>Invitations waiting</small><b>${inv.length}</b></div></div>
      <form class="pt-card pt-form" id="ptaddf" hidden><h2>Add a team member</h2>
        <div class="pt-grid3"><label class="f"><span>Name</span><input name="name" required maxlength="80" placeholder="Full name"></label><label class="f"><span>Email</span><input name="email" type="email" required maxlength="200" placeholder="name@business.com"></label><label class="f"><span>Job role</span>${jobSelect('staff')}</label></div>
        <fieldset class="pt-apps-pick"><legend>Apps they can use</legend>${PT_PROGS.map((m) => `<label class="pt-chip on" style="--acc:${PT_APPS[m].color}"><input type="checkbox" name="prog" value="${m}" checked> ${PT_APPS[m].name}</label>`).join('')}</fieldset>
        <p class="muted small">We email them an invitation that works once. They join straight away with exactly these apps.</p>
        <div id="pterr"></div><div class="pt-btns"><button class="btn p">Send invitation</button><button type="button" class="btn" id="ptaddx">Cancel</button></div></form>
      ${S.requests.length ? `<section class="pt-card pt-warn" aria-labelledby="ptreqh"><h2 id="ptreqh">Asking to join</h2>${S.requests.map((r) => `<div class="pt-row"><span><b>${esc(r.display_name)}</b><small>${esc(r.email || '')} · ${ago(r.created_at)}${r.note ? ` · “${esc(r.note)}”` : ''}</small></span><span class="pt-btns"><button class="btn sm p" data-ok="${esc(r.id)}">Approve</button><button class="btn sm" data-no="${esc(r.id)}">Decline</button></span></div>`).join('')}</section>` : ''}
      <div class="pt-card pt-tbl"><table><thead><tr><th>Person</th><th>Role</th><th>Apps</th><th class="r">Actions</th></tr></thead><tbody>
        ${S.people.map((p) => { const own = p.role === 'owner'; const canRm = !own && p.user_id !== S.user.id && !(p.role === 'admin' && !owner);
          return `<tr><td><b>${esc(p.display_name)}</b>${p.user_id === S.user.id ? ' <small class="muted">(you)</small>' : ''}</td><td>${own ? 'Owner' : esc(jobName(p.job_role))}${p.role === 'admin' ? ' · admin' : ''}</td><td><div class="pt-chips">${ptChips(p)}</div></td>
            <td class="r">${canRm ? `<button class="btn sm danger" data-rm="${esc(p.user_id)}">Remove</button>` : own ? '<span class="muted small">Account owner</span>' : ''}</td></tr>`; }).join('')}
        ${inv.filter((i) => i.email).map((i) => `<tr class="pt-pend"><td><b>${esc(i.display_name || i.email)}</b><small>${esc(i.email)}</small></td><td>${esc(jobName(i.job_role))}</td><td><div class="pt-chips">${ptChips({ user_id: '' }, i.programs || PT_PROGS).replace(/data-acc=""/g, 'disabled')}</div></td>
            <td class="r"><span class="pl warn">Invited</span> <button class="btn sm" data-resend="${esc(i.id)}">Resend</button> <button class="btn sm" data-cancel="${esc(i.id)}">Cancel</button></td></tr>`).join('')}
      </tbody></table></div>`;
  }
  function ptBillingHtml() {
    const b = S.billing; if (!b) return `<div class="pt-head"><div><h1>Billing</h1><p>Payments, receipts and invoices.</p></div></div><section class="pt-card"><p class="muted">${S.homeReady ? 'Billing isn’t switched on for your account yet. Every app is free for 30 days in the meantime.' : 'Loading billing…'}</p></section>`;
    const sub = realSub(); const rows = ptPayRows();
    return `<div class="pt-head"><div><h1>Billing</h1><p>Your payments, receipts and invoices. Amounts in US dollars. Only you, the owner, see this.</p></div></div>
      <div class="pt-tiles"><div class="pt-tile"><small>Subscription</small><b>${sub ? `${money(sub.amount)} a ${sub.billing === 'yearly' ? 'year' : 'month'}` : 'None yet'}</b><span class="muted small">${sub ? esc(subLine(sub)).replace(/<[^>]+>/g, '') : 'Your apps are on free trials. Paying per app opens soon.'}</span></div>
        <div class="pt-tile"><small>Payment method</small><b>${sub ? 'PayPal' : '—'}</b>${sub ? `<a class="pt-more" href="${esc(manageUrl())}" target="_blank" rel="noopener">Manage in PayPal</a>` : '<span class="muted small">Added when you first pay</span>'}</div>
        <div class="pt-tile"><small>Payments so far</small><b>${rows.filter((r) => r.kind === 'pay' && r.ok).length}</b><span class="muted small">${money(rows.filter((r) => r.kind === 'pay' && r.ok).reduce((a, r) => a + Number(r.amount || 0), 0))} in total</span></div></div>
      <div class="pt-tools"><label class="pt-search"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="sr-only">Search payments</span><input id="ptq" placeholder="Search by number, date, amount or status" value="${esc(S.ptQ || '')}"></label>
        ${[['all', 'All'], ['pay', 'Payments'], ['inv', 'Invoices']].map(([k, l]) => `<button class="pt-chip${(S.ptF || 'all') === k ? ' on' : ''}" style="--acc:#0b1b3a" aria-pressed="${(S.ptF || 'all') === k}" data-pf="${k}">${l}</button>`).join('')}
        <button class="btn" id="ptcsv"${rows.length ? '' : ' disabled'}>Download all (CSV)</button></div>
      <div class="pt-card pt-tbl"><table><thead><tr><th>Date</th><th>Number</th><th>For</th><th class="r">Amount</th><th>Status</th><th class="r">Documents and help</th></tr></thead><tbody id="ptpays">${ptPayRowsHtml()}</tbody></table></div>
      <p class="muted small">Something wrong with a payment? Ask about it with Query, or ask for your money back under <a href="#refunds">Refunds</a>.</p>`;
  }
  function ptPayRows() {
    const b = S.billing || {};
    const pays = (b.payments || []).filter((p) => !p.practice).map((p) => ({ kind: 'pay', ref: p.ref || '', at: p.at, what: `${(p.module_names || []).filter(Boolean).join(', ') || 'Riyeser'} · ${p.method === 'paypal' ? 'PayPal' : 'bank transfer'}`, amount: p.amount, ok: p.status === 'completed', status: p.status === 'completed' ? 'Paid' : p.status === 'refunded' ? 'Refunded' : (p.status || ''), src: p }));
    const invs = (b.orders || []).filter((o) => o.method === 'bank').map((o) => ({ kind: 'inv', ref: o.ref, at: o.created_at, what: orderWhat(o), amount: o.total, ok: o.status === 'paid', status: o.status === 'paid' ? 'Paid' : o.status === 'void' ? 'Cancelled' : `Due ${shortDay(o.due_date)}`, src: o }));
    return [...pays, ...invs].sort((a, b2) => String(b2.at).localeCompare(String(a.at)));
  }
  function ptPayRowsHtml() {
    const q = String(S.ptQ || '').trim().toLowerCase(); const f = S.ptF || 'all';
    const rows = ptPayRows().filter((r) => (f === 'all' || r.kind === f) && (!q || `${r.ref} ${shortDay(r.at)} ${r.what} ${r.amount} ${money(r.amount)} ${r.status}`.toLowerCase().includes(q)));
    if (!rows.length) return `<tr><td colspan="6" class="muted">${ptPayRows().length ? `No payments match “${esc(S.ptQ || '')}”.` : 'No payments yet. Your apps are on free trials.'}</td></tr>`;
    return rows.map((r) => `<tr><td>${esc(shortDay(r.at))}</td><td class="num">${esc(r.ref)}</td><td>${esc(r.what)}</td><td class="r num">${money(r.amount)}</td><td><span class="pl ${r.ok ? 'ok' : r.status === 'Cancelled' || r.status === 'Refunded' ? '' : 'warn'}">${esc(r.status)}</span></td>
      <td class="r"><span class="pt-btns end">${r.kind === 'pay' && r.ok ? `<button class="btn sm" data-rcpt2="${esc(r.ref)}">Receipt</button>` : ''}${r.kind === 'inv' ? `<button class="btn sm" data-inv2="${esc(r.ref)}">Invoice</button>` : ''}
        <button class="btn sm" data-q="${esc(r.ref)}">Query</button></span></td></tr>`).join('');
  }
  // Refunds (owner, 9 Dec 2026: "not on each transaction, just one tab, and they choose which one is in dispute")
  const PT_RF = { submitted: ['Sent', 'warn'], reviewing: ['Being looked at', 'warn'], approved: ['Approved', 'ok'], paid: ['Refunded', 'ok'], declined: ['Declined', 'bad'] };
  function ptRefundsHtml() {
    const paid = ptPayRows().filter((r) => r.kind === 'pay' && r.ok); const asked = new Set((S.refunds || []).filter((r) => r.status !== 'declined').map((r) => r.invoice_ref));
    const opts = paid.filter((r) => !asked.has(r.ref));
    return `<div class="pt-head"><div><h1>Refunds</h1><p>Choose the payment you’re disputing and tell us why. We look at every request within 2 business days and reply by email.</p></div></div>
      <div class="pt-two"><form class="pt-card pt-form" id="ptrf"><h2>Ask for a refund</h2>
        ${!S.billing ? `<p class="muted">${S.homeReady ? 'You haven’t made any payments, so there’s nothing to refund.' : 'Loading your payments…'}</p>`
        : opts.length ? `<label class="f"><span>Which payment?</span><select name="pay" required><option value="">Choose a payment</option>${opts.map((r) => `<option value="${esc(r.ref)}">${esc(r.ref)} · ${esc(r.what.split(' · ')[0])} · ${money(r.amount)} · ${esc(shortDay(r.at))}</option>`).join('')}</select></label>
          <label class="f"><span>Why?</span><select name="reason_category">${REFUND_WHY.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <label class="f"><span>Tell us what happened</span><textarea name="explanation" rows="4" maxlength="2000" required placeholder="For example: I cancelled on 2 December but was still charged"></textarea></label>
          <div id="ptrferr"></div><div class="pt-btns"><button class="btn p">Send refund request</button></div>
          <p class="muted small">Refunds go back to how you paid, usually within 5–10 business days of being approved.</p>`
        : `<p class="muted">${paid.length ? 'Every payment already has a refund request.' : 'You haven’t made any payments, so there’s nothing to refund.'}</p>`}</form>
      <section class="pt-card"><h2>Your refund requests</h2>${S.refunds && S.refunds.length ? S.refunds.map((r) => { const [l, c] = PT_RF[r.status] || [r.status, ''];
        return `<div class="pt-row"><span><b>${money2(r.amount, r.currency)} · ${esc(r.invoice_ref || r.for_what)}</b><small>${esc(r.ref)} · ${esc(r.for_what)} · ${ago(r.created_at)}${r.amount_approved != null && ['approved', 'paid'].includes(r.status) ? ` · ${money2(r.amount_approved, r.currency)} approved` : ''}</small></span><span class="pl ${c}">${esc(l)}</span></div>`; }).join('') : '<p class="muted">None yet.</p>'}</section></div>`;
  }
  function ptCodesHtml() {
    const t = S.team; const codes = ptInvitesWaiting().filter((i) => !i.email);
    return `<div class="pt-head"><div><h1>Access codes</h1><p>Codes for joining your business. A code never lets anyone in by itself: you approve everyone who uses the Business ID, and a join code is for one named person.</p></div></div>
      <div class="pt-codes"><article class="pt-card"><small class="pt-kind">Business ID</small><b class="pt-code">${esc(t.company_code || '')}</b><p>Staff can use it to ask to join, and Riyeser support may ask for it. People who use it show under Team → Asking to join.</p><span class="muted small">Never changes</span>
          <div class="pt-btns"><button class="btn p" data-copy="${esc(t.company_code || '')}">Copy</button><a class="btn" href="mailto:?subject=${encodeURIComponent(`Join ${t.name} on Riyeser`)}&amp;body=${encodeURIComponent(`Sign up at https://riyeser.com/account/?signup and ask to join with this Business ID: ${t.company_code}`)}">Email it</a></div></article>
        <form class="pt-card" id="ptcodef"><small class="pt-kind">One-person join code</small><p>Make a code for one person. They type it when they sign up and join straight away with the apps you choose.</p>
          <label class="f"><span>Their name</span><input name="name" required maxlength="80" placeholder="Full name"></label>
          <fieldset class="pt-apps-pick"><legend>Apps they can use</legend>${PT_PROGS.map((m) => `<label class="pt-chip on" style="--acc:${PT_APPS[m].color}"><input type="checkbox" name="prog" value="${m}" checked> ${PT_APPS[m].name}</label>`).join('')}</fieldset>
          <div id="ptcerr"></div><div class="pt-btns"><button class="btn p">Make a join code</button></div></form></div>
      <section class="pt-card"><h2>Join codes waiting to be used</h2>${codes.length ? codes.map((i) => `<div class="pt-row"><span><b class="pt-code sm">${esc(i.code)}</b><small>For ${esc(i.display_name || 'someone')} · ${esc((i.programs || PT_PROGS).map((m) => (PT_APPS[m] || { name: m }).name).join(', '))} · works until ${esc(shortDay(i.expires_at))}</small></span>
        <span class="pt-btns"><button class="btn sm" data-copy="${esc(i.code)}">Copy</button><button class="btn sm" data-cancel="${esc(i.id)}">Cancel code</button></span></div>`).join('') : '<p class="muted">None right now. Codes work once, for 7 days.</p>'}</section>`;
  }
  function ptSupportHtml() {
    const tix = S.tickets || [];
    return `<div class="pt-head"><div><h1>Support</h1><p>Ask us anything. A person who knows the app answers, usually within one business day.</p></div></div>
      <div class="pt-two"><form class="pt-card pt-form" id="ptticket"><h2>New request</h2>
          <div class="pt-grid2"><label class="f"><span>What's it about?</span><select name="topic">${TOPICS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <label class="f"><span>Which app?</span><select name="app"><option value="">Not about one app</option>${PT_PROGS.map((m) => `<option>${PT_APPS[m].name}</option>`).join('')}</select></label></div>
          <label class="f"><span>Subject</span><input name="subject" required maxlength="150" placeholder="e.g. The receipt printer stopped working"></label>
          <label class="f"><span>What happened?</span><textarea name="message" rows="5" required maxlength="5000" placeholder="What you were doing, what you expected, and what you saw"></textarea></label>
          <div id="pterr2"></div><div class="pt-btns"><button class="btn p"${S.tickets === null ? ' disabled' : ''}>Send request</button><span class="muted small">or email <a href="mailto:info@riyeser.com">info@riyeser.com</a></span></div></form>
        <div class="pt-stack"><section class="pt-card"><h2>Your requests</h2>${tix.length ? tix.map((t) => `<button class="pt-need" data-ticket="${esc(t.id)}"><span><b>${esc(t.subject)}</b><small>${esc(t.ref)} · ${ago(t.updated_at || t.created_at)}</small></span><span>${Number(t.unread) ? `<span class="badge">${t.unread} new</span> ` : ''}${pill(TSTATUS, t.status)}</span></button>`).join('') : '<p class="muted">No requests yet.</p>'}</section>
          <section class="pt-card pt-row"><span><b>Service status</b><small>Log-in, Invoices online and payments</small></span><a class="pt-more" href="/status/">See status</a></section>
          ${api.supportChat && S.tickets !== null ? '<section class="pt-card pt-row"><span><b>Chat with Riyeser Support</b><small>Opens a chat straight away</small></span><button class="btn" id="hsupchat">Start a chat</button></section>' : ''}</div></div>`;
  }
  function ptAccountHtml(me, admin, solo, team) {
    const t = S.team;
    return `<div class="pt-head"><div><h1>Account</h1><p>Your business, your details and how you log in.</p></div></div>
      ${needs2step() ? '<button class="hnag" id="hmfa">Enable <b>two-factor authentication</b> to approve people, change access and manage billing. It takes 2 minutes.</button>' : ''}
      <section class="hco pt-card"><div><small>${solo ? 'Your account' : 'Your business'}</small><h2>${esc(t.name)}</h2>
        <div class="cid"><small>${solo ? 'Your Riyeser ID' : 'Business ID'}</small><span class="code">${esc(t.company_code || '')}</span><button class="btn sm" id="hcp">Copy</button></div>
        <dl class="hkv">${[['Tax number', t.tax_number], ['Address', t.address], ['Phone', t.phone], ['Email', t.email], ['Country', t.country]].map(([k, v]) => `<dt>${k}</dt><dd>${v ? esc(v) : `<span class="muted">${admin ? 'Not added yet' : '—'}</span>`}</dd>`).join('')}</dl></div>
        <div class="hacts"><button class="btn" id="hco">${admin ? (solo ? 'Edit my details' : 'Edit business details') : 'Business details'}</button>${admin && team ? '<button class="btn" id="hhist">History</button>' : ''}
        <button class="btn" id="hsec">Security</button><button class="btn" id="hpw">Change password</button></div></section>
      ${myDetailsHtml(me, admin)}`;
  }
  function drawPortal(top) {
    tabIcon(false); const t = S.team; const admin = isAdmin(); const owner = isOwner(); const tab = ptTab();
    const me = S.people.find((p) => p.user_id === S.user.id) || {}; const solo = t.kind === 'personal'; const team = !solo || S.people.length > 1 || S.requests.length > 0;
    const tabs = PT_TABS.filter((x) => ptCan(x[3])); const label = (tabs.find((x) => x[0] === tab) || tabs[0])[1];
    document.title = `${label} · Riyeser`;
    // who may use each app: My Apps counts them too ("People using it"), so it loads there as well as on Team and Access codes
    const ptUses = ['apps', 'team', 'codes'];
    if (admin && ptUses.includes(tab) && (S.ptAccess === undefined || S.ptInvites === undefined)) { S.ptAccess = S.ptAccess || null; S.ptInvites = S.ptInvites || null;
      ptLoadTeam().then(() => { if (S.home && ptUses.includes(ptTab())) drawPortal(false); }); }
    const badge = { team: admin ? S.requests.length : 0, support: (S.tickets || []).reduce((a, x) => a + Number(x.unread || 0), 0) };
    $app.className = 'acct home ptl'; if (top) window.scrollTo(0, 0);
    const body = { apps: () => ptAppsHtml(owner, admin), team: ptTeamHtml, billing: ptBillingHtml, refunds: ptRefundsHtml, codes: ptCodesHtml, support: ptSupportHtml, account: () => ptAccountHtml(me, admin, solo, team) }[tab]();
    $app.innerHTML = `<div class="pt"><aside class="pt-side"><a class="pt-logo" href="/" aria-label="Riyeser">${wordmark(false)}</a>
        <div class="pt-biz"><span class="pt-av">${esc((t.name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</span><span><b>${esc(t.name)}</b><small>Business ID ${esc(t.company_code || '')}</small></span></div>
        ${S.teams.length > 1 ? `<select id="hsw" aria-label="Switch business">${S.teams.map((x) => `<option value="${x.id}"${x.id === t.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}
        <nav aria-label="Your account">${tabs.map(([id, l, i]) => `<a href="#${id}" class="pt-nav"${id === tab ? ' aria-current="page"' : ''}>${PT_IC[i] || ''}<span>${l}</span>${badge[id] ? `<span class="badge">${badge[id]}</span>` : ''}</a>`).join('')}</nav>
        <div class="pt-helpbox"><b>Need a hand?</b><span>A real person answers, usually the same day.</span><a class="btn sm" href="#support">Contact support</a></div>
        <button class="pt-out" id="hout">Log out</button></aside>
      <div class="pt-main"><header class="pt-top"><span>Riyeser account · <b>${esc(label)}</b></span><span class="pt-me"><span class="pt-av sm">${esc((me.display_name || S.user.email || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</span><span><b>${esc(me.display_name || S.user.email || '')}</b><small>${owner ? 'Owner' : admin ? 'Admin' : esc(jobName(me.job_role))}</small></span></span></header>
      <main class="hmain pt-body" id="cxhome">${body}</main></div></div>`;
    ptWire(t, tab, me);
    if (!S.homeReady) return;
    if (params.has('help') && !S.helpShown) helpLink();
    else billingLinks();
  }
  function ptWire(t, tab, me) {
    const $ = (s) => $app.querySelector(s); const $$ = (s) => $app.querySelectorAll(s);
    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
    const again = () => drawPortal(false);
    on('#hout', async () => { await api.signOut(); S.team = null; gate(); });
    const sw = $('#hsw'); if (sw) sw.onchange = () => { S.ptAccess = undefined; S.ptInvites = undefined; loadTeam(sw.value); };
    $$('[data-go]').forEach((b) => b.onclick = () => { location.hash = b.dataset.go; });
    $$('[data-copy]').forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); phMsg(`${esc(b.dataset.copy)} copied.`, 'ok'); } catch { phMsg(esc(b.dataset.copy), 'ok'); } });
    $$('[data-ticket]').forEach((b) => b.onclick = () => openTicket(b.dataset.ticket));
    // Team
    on('#ptadd', () => { const f = $('#ptaddf'); f.hidden = !f.hidden; if (!f.hidden) f.name.focus(); });
    on('#ptaddx', () => { $('#ptaddf').hidden = true; });
    $$('.pt-apps-pick input').forEach((c) => c.onchange = () => c.closest('.pt-chip').classList.toggle('on', c.checked));
    const addf = $('#ptaddf'); if (addf) addf.onsubmit = (ev) => { ev.preventDefault(); ptAdd(); }; const ptAdd = mg(async () => { const f = new FormData(addf); const programs = f.getAll('prog').map(String);
      if (!programs.length) { $('#pterr').innerHTML = '<div class="err">Choose at least one app.</div>'; return; }
      const btn = addf.querySelector('.btn.p'); btn.disabled = true;
      try { const r = await api.personInviteEmail(t.id, { name: String(f.get('name')).trim(), email: String(f.get('email')).trim().toLowerCase(), job: String(f.get('job')), admin: false, branches: [], programs });
        await ptLoadTeam(); again(); phMsg(`Invitation sent to ${esc(r.email || f.get('email'))}.`, 'ok'); }
      catch (err) { btn.disabled = false; $('#pterr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; } });
    $$('[data-acc][data-mod]').forEach((b) => b.onclick = mg(async () => { const p = S.people.find((x) => x.user_id === b.dataset.acc); if (!p) return;
      const a = (S.ptAccess || []).find((x) => x.user_id === p.user_id) || {}; const cur = a.programs ? [...a.programs] : [...ALL_PROGS]; const m = b.dataset.mod;
      const next = cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m]; b.disabled = true;
      try { await api.setPersonAccess(t.id, p.user_id, next, a.levels || null); await ptLoadTeam(); again(); phMsg(`${esc(p.display_name)} ${next.includes(m) ? 'can now use' : 'can no longer use'} ${PT_APPS[m].name}.`, 'ok'); }
      catch (err) { b.disabled = false; tell(plainError(err)); } }));
    $$('[data-rm]').forEach((b) => b.onclick = mg(async () => { const n = nameOf(b.dataset.rm);
      if (!(await ask(`Remove ${n} from ${t.name}? They can no longer log in to its apps, on any device. Their records stay.`, { yes: 'Remove', danger: true }))) return;
      try { await api.removePerson(t.id, b.dataset.rm); await refreshCompany(); phMsg(`${esc(n)} was removed.`, 'ok'); } catch (err) { tell(plainError(err)); } }));
    $$('[data-ok]').forEach((b) => b.onclick = mg(async () => { try { await api.decideJoin(b.dataset.ok, true, 'staff', false, []); await refreshCompany(); phMsg('Approved. They can log in now.', 'ok'); } catch (err) { tell(plainError(err)); } }));
    $$('[data-no]').forEach((b) => b.onclick = mg(async () => { if (!(await ask('Decline this request?'))) return; try { await api.decideJoin(b.dataset.no, false, null, false, []); await refreshCompany(); } catch (err) { tell(plainError(err)); } }));
    $$('[data-resend]').forEach((b) => b.onclick = mg(async () => { try { await api.personInviteResend(b.dataset.resend, true); await ptLoadTeam(); again(); phMsg('Invitation sent again.', 'ok'); } catch (err) { tell(plainError(err)); } }));
    $$('[data-cancel]').forEach((b) => b.onclick = mg(async () => { if (!(await ask('Cancel this? It stops working straight away.', { yes: 'Cancel it', no: 'Keep it' }))) return;
      try { await api.personInviteCancel(b.dataset.cancel); await ptLoadTeam(); again(); } catch (err) { tell(plainError(err)); } }));
    // Access codes
    const cf = $('#ptcodef'); if (cf) cf.onsubmit = (ev) => { ev.preventDefault(); ptCode(); }; const ptCode = mg(async () => { const f = new FormData(cf); const programs = f.getAll('prog').map(String);
      if (!programs.length) { $('#ptcerr').innerHTML = '<div class="err">Choose at least one app.</div>'; return; }
      try { const r = await api.personInvite(t.id, { name: String(f.get('name')).trim(), job: 'staff', admin: false, branches: [], programs }); await ptLoadTeam(); again();
        phMsg(`Join code for ${esc(r.display_name || f.get('name'))}: <b>${esc(r.code)}</b>. It works once, for 7 days.`, 'ok'); }
      catch (err) { $('#ptcerr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; } });
    // Billing: search and filter redraw the rows only, so the search box keeps its place
    const qi = $('#ptq'); if (qi) qi.oninput = () => { S.ptQ = qi.value; $('#ptpays').innerHTML = ptPayRowsHtml(); ptWirePays(); };
    $$('[data-pf]').forEach((b) => b.onclick = () => { S.ptF = b.dataset.pf; again(); });
    on('#ptcsv', () => { const rows = ptPayRows(); const cell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const csv = ['Date,Number,For,Amount (USD),Status', ...rows.map((r) => [String(r.at).slice(0, 10), r.ref, r.what, Number(r.amount || 0).toFixed(2), r.status].map(cell).join(','))].join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `riyeser-payments-${today()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); });
    ptWirePays();
    // Refunds: one request for the payment chosen
    const rf = $('#ptrf'); if (rf) rf.onsubmit = async (e) => { e.preventDefault(); if (needs2step()) return security(); const f = new FormData(rf);
      const r = ptPayRows().find((x) => x.ref === String(f.get('pay'))); if (!r) { $('#ptrferr').innerHTML = '<div class="err">Choose the payment.</div>'; return; }
      const btn = rf.querySelector('.btn.p'); btn.disabled = true;
      try { const out = await api.requestRefund(t.id, { for_what: (r.src.module_names || []).filter(Boolean).join(', ') || 'My whole plan', period: new Date(r.at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
          invoice_ref: r.ref, amount: Number(r.amount), currency: 'USD', reason_category: String(f.get('reason_category')), explanation: String(f.get('explanation')).trim() });
        S.refunds = await api.myRefunds(t.id).catch(() => S.refunds); again(); phMsg(`Refund request <b>${esc(out.ref)}</b> sent. We’ll reply by email within 2 business days.`, 'ok'); }
      catch (err) { btn.disabled = false; $('#ptrferr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; } };
    // Support
    const tf = $('#ptticket'); if (tf) tf.onsubmit = async (e) => { e.preventDefault(); const f = new FormData(tf); const app = String(f.get('app') || ''); const btn = tf.querySelector('.btn.p'); btn.disabled = true;
      try { const r = await api.openTicket(t.id, String(f.get('topic')), String(f.get('subject')).trim(), `${app ? `App: ${app}\n\n` : ''}${String(f.get('message')).trim()}`);
        S.tickets = await api.myTickets().catch(() => S.tickets); again(); phMsg(`Request <b>${esc(r.ref)}</b> sent. We’ll reply by email and here.`, 'ok'); }
      catch (err) { btn.disabled = false; $('#pterr2').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; } };
    on('#hsupchat', () => getHelp(undefined, { chat: true }));
    // Account (the same buttons as before)
    on('#hco', () => companyInfo(false)); on('#hhist', mg(showHistory)); on('#hsec', security); on('#hpw', changePassword); on('#hmfa', security);
    on('#hcp', async () => { try { await navigator.clipboard.writeText(t.company_code); $('#hcp').textContent = 'Copied'; } catch { /* nothing */ } });
    on('#hmine', () => editMyDetails(me)); on('#hmemail', changeMyEmail); on('#hmjoin', () => setupTeam('', 'join')); on('#hmbiz', () => companyInfo(false));
  }
  function ptWirePays() {
    const find = (ref) => ptPayRows().find((r) => r.ref === ref);
    $app.querySelectorAll('[data-rcpt2]').forEach((b) => b.onclick = () => { const r = find(b.dataset.rcpt2); if (r) printDoc(receiptHtml(r.src), `Receipt ${r.ref}`); });
    $app.querySelectorAll('[data-inv2]').forEach((b) => b.onclick = () => { const r = find(b.dataset.inv2); if (r) invoiceView(r.src); });
    $app.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => { const r = find(b.dataset.q); if (!r) return;
      getHelp(S.team.id, { topic: 'billing', subject: `Question about ${r.ref}`, message: `About ${r.ref} (${money(r.amount)}, ${shortDay(r.at)}): ` }); });
  }
  window.addEventListener('hashchange', () => { if (PORTAL_ON && S.home && S.team && $app.querySelector('.pt')) drawPortal(true); });
  function drawHome(top) {
    if (PORTAL_ON) return drawPortal(top);
    tabIcon(false); document.title = 'Riyeser';
    const admin = isAdmin(); const t = S.team; const me = S.people.find((p) => p.user_id === S.user.id) || {};
    const solo = t.kind === 'personal'; const team = !solo || S.people.length > 1 || S.requests.length > 0;
    const owner = isOwner(); const ready = !!S.homeReady;
    const lic = S.homeLic && S.homeLic.modules ? S.homeLic : null;
    $app.className = 'acct home'; if (top) window.scrollTo(0, 0);
    const nav = [['cx-home', 'Home', 'home'], ...(APPS_ON ? [['cx-apps', 'Apps', 'grid']] : []), ...(owner && APPS_ON ? [['cx-billing', 'Billing', 'card']] : []), ['cx-account', 'Account', 'user']];
    $app.innerHTML = `<header class="htop"><a class="hbrand" href="/" aria-label="Riyeser">${wordmark(false)}</a>
        ${S.teams.length > 1 ? `<select id="hsw" aria-label="Switch business">${S.teams.map((x) => `<option value="${x.id}"${x.id === t.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}
        <a class="hlink" href="/help.html">Help</a><button class="btn sm" id="hout">Log out</button></header>
      <div class="cxwrap"><nav class="cxnav" aria-label="Your account">${nav.map(([id, l, i]) => `<a href="#${id}" data-cxnav="${id}"><span class="cxni" aria-hidden="true">${CX_ICONS[i]}</span>${l}</a>`).join('')}</nav>
      <main class="hmain cx" id="cxhome">
        ${APPS_ON ? cxHomeHtml(owner) : cxFreshHtml()}
        ${APPS_ON ? `<section class="cxsec" id="cx-apps" aria-labelledby="cxappsh2"><h2 class="cxh" id="cxappsh2">Apps</h2>
        ${APPS_ON ? `<h3 class="hsec">Applications for your computer <small>Start with Riyeser Central: it installs and updates the rest.</small></h3>
        <div class="happs">${APPS.map(([id, n, d, file, key]) => `<a class="happ" href="${REL}${file}"><img src="/assets/icons/${id}.svg" alt=""><div><b>${n}</b><small>${d}</small>${owner || key === 'free' ? licLine(lic, key) : ''}</div><span class="go">Download</span></a>`).join('')}</div>
        <p class="muted small hfoot">Windows 10 and 11. <a href="/help.html">Help Centre</a> · <a href="/pricing.html">Pricing</a></p>` : ''}</section>` : ''}
        ${owner && APPS_ON ? `<section class="cxsec" id="cx-billing" aria-labelledby="cxbillh"><h2 class="cxh" id="cxbillh">Billing</h2>
        ${lic ? `<h3 class="hsec" id="hplanv">Your plan <small>${lic.seats ? `${peopleText(lic)}${lic.early_bird ? ' · founding price' : ''} · ` : ''}${S.billing ? 'To add applications or pay, use Billing below.' : 'To change your plan, contact Riyeser.'}</small></h3>
        <div class="hplan">${[['basic', 'Accounting Basics'], ['plus', 'Accounting Plus'], ['bookings', 'Bookings'], ['calls', 'Riyeser Link Chat'], ['payroll', 'Payroll'], ['pos', 'POS']]
          .filter(([k]) => lic.modules[k] && lic.modules[k].status !== 'available').map(([k, n]) => `<div><span>${n}</span><span class="hpst">${licLine(lic, k)}${S.billing && (lic.modules[k].status === 'trial' || practiceMod(k)) ? ` <button class="btn sm p" data-buynow="${k}">Buy now</button>` : ''}</span></div>`).join('')}</div>` : ''}
        ${billingHtml()}</section>` : ''}
        ${!ready && (owner || admin) ? '<p class="muted small hloading" id="hloading" role="status">Loading your plan and billing…</p>' : ''}
        <section class="cxsec" id="cx-account" aria-labelledby="cxacch"><h2 class="cxh" id="cxacch">Account</h2>
        ${needs2step() ? '<button class="hnag" id="hmfa">Enable <b>two-factor authentication</b> to approve people, change access and manage billing. It takes 2 minutes.</button>' : ''}
        <section class="hco"><div><small>${solo ? 'Your account' : 'Your business'}</small><h2>${esc(t.name)}</h2>
          <div class="cid"><small>${solo ? 'Your Riyeser ID' : 'Business ID'}</small><span class="code">${esc(t.company_code || '')}</span><button class="btn sm" id="hcp">Copy</button></div>
          <p class="muted small">${solo ? 'Your Riyeser applications link to your account with this ID.' : 'People you invite join with an email invitation. Someone who only has this ID asks to join, and you approve them.'}</p>
          <dl class="hkv">${[['ABN / TIN / Tax ID', t.tax_number], ['Address', t.address], ['Phone', t.phone], ['Email', t.email], ['Country', t.country]]
            .map(([k, v]) => `<dt>${k}</dt><dd>${v ? esc(v) : `<span class="muted">${admin ? 'Not added yet' : '—'}</span>`}</dd>`).join('')}</dl></div>
          <div class="hacts"><button class="btn" id="hco">${admin ? (solo ? 'Edit my details' : 'Edit business details') : 'Business details'}</button>${admin && team ? `<button class="btn" id="hppl">People · ${S.people.length}</button>
          <button class="btn" id="hreq">Join requests${S.requests.length ? ` <span class="badge">${S.requests.length}</span>` : ''}</button><button class="btn" id="hhist">History</button>` : ''}
          <button class="btn" id="hsec">Security</button><button class="btn" id="hpw">Change password</button></div></section>
        ${myDetailsHtml(me, admin)}
        ${helpHtml()}</section>
      </main></div>`;
    const on = (sel, fn) => { const el = $app.querySelector(sel); if (el) el.onclick = fn; };
    $app.querySelectorAll('[data-buynow]').forEach((b) => b.onclick = () => addToPlan({ add: [b.dataset.buynow], buy: true, buyNow: true }));
    on('#hout', async () => { await api.signOut(); S.team = null; gate(); });
    on('#hco', () => companyInfo(false));
    on('#hsetupx', () => { try { localStorage.setItem('riyeser.setup.hidden.' + t.id, '1'); } catch { /* not remembered */ } const el = $app.querySelector('#hsetup'); if (el) el.remove(); });
    $app.querySelectorAll('[data-setup]').forEach((b) => b.onclick = { details: () => companyInfo(false), mfa: security, people: mg(peopleAccess),
      pc: () => { location.href = '/download/central.html'; }, plan: () => addToPlan({ buy: false }) }[b.dataset.setup]);
    on('#hppl', mg(peopleAccess)); on('#hreq', mg(joinRequests)); on('#hhist', mg(showHistory)); on('#hsec', security); on('#hpw', changePassword); on('#hmfa', security);
    on('#hcp', async () => { try { await navigator.clipboard.writeText(t.company_code); $app.querySelector('#hcp').textContent = 'Copied'; } catch { /* nothing */ } });
    const sw = $app.querySelector('#hsw'); if (sw) sw.onchange = () => loadTeam(sw.value);
    on('#hhelp', () => getHelp()); on('#hsupchat', () => getHelp(undefined, { chat: true })); on('#hreport', () => reportIssue()); on('#hrefund', () => (needs2step() ? security() : requestRefund()));
    on('#hmine', () => editMyDetails(me)); on('#hmemail', changeMyEmail); on('#hmjoin', () => setupTeam('', 'join')); on('#hmbiz', () => companyInfo(false));
    $app.querySelectorAll('[data-ticket]').forEach((b) => b.onclick = () => openTicket(b.dataset.ticket));
    wireBilling($app);
    // Home: start a trial, choose how to pay, get Central, open Link from its tile; the side/bottom menu scrolls to its part
    $app.querySelectorAll('[data-cxtrial]').forEach((b) => b.onclick = async () => { b.disabled = true;
      try { const r = await api.startPlanTrial(t.id, b.dataset.cxtrial); S.homeFor = null; S.homeLic = undefined; await renderHome(); phMsg(`Your free trial has started. It ends on ${longDay(r.trial_ends)}.`, 'ok'); }
      catch (err) { b.disabled = false; phMsg(plainError(err), 'err'); } });
    $app.querySelectorAll('[data-cxbuy]').forEach((b) => b.onclick = () => addToPlan({ add: [b.dataset.cxbuy === 'pro' ? 'basic' : 'plus'], buy: false }));
    $app.querySelectorAll('[data-cxopen="link"]').forEach((a) => a.onclick = (e) => { e.preventDefault(); const c = $app.querySelector('#hchat'); if (c) c.click(); });
    const dl = location.origin + '/download/central.html';
    on('#cxcopy', async () => { try { await navigator.clipboard.writeText(dl); phMsg('Link copied. Open it on your Windows computer.', 'ok'); } catch { phMsg(dl, 'ok'); } });
    on('#cxmail', async () => { const b = $app.querySelector('#cxmail'); b.disabled = true;
      try { const r = await api.emailMeDownload(); phMsg(`Sent to ${r.sent_to}. Open it on your Windows computer.`, 'ok'); } catch (err) { phMsg(plainError(err), 'err'); } b.disabled = false; });
    $app.querySelectorAll('[data-cxnav]').forEach((a) => a.onclick = (e) => { e.preventDefault(); const el = document.getElementById(a.dataset.cxnav); if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      $app.querySelectorAll('[data-cxnav]').forEach((x) => x.removeAttribute('aria-current')); a.setAttribute('aria-current', 'true'); });
    if (!ready) return;   // ?help, ?add, ?paid… open once the help requests and billing are in
    if (params.has('help') && !S.helpShown) helpLink();
    else billingLinks();
  }
  // riyeser.com/account/?help opens Get help; ?help#T-10234 (the link in our emails) opens that request; ?help#report opens Report an issue.
  function helpLink() {
    const h = decodeURIComponent(location.hash.replace(/^#/, '')).toUpperCase();
    const t = /^T-\d+$/.test(h) && (S.tickets || []).find((x) => x.ref === h);
    if (t || h === 'REPORT') { S.helpShown = true; params.delete('help'); history.replaceState(history.state, '', location.pathname + (params.toString() ? '?' + params : '')); return t ? openTicket(t.id) : reportIssue(); }
    return getHelp();
  }

  // ------------------------------------------------------------------ paying: Add to my plan / Pay, and Billing (the owner only)
  // riyeser.com's Buy now and Start free buttons come here as ?signup&add=plus,payroll&users=5&period=yearly&buy=1: after
  // log-in the owner gets "Add to my plan" for those programs. The total uses PRICE (the same list as prices.mjs and
  // riyeser_bill in team-chat.sql); the database works it out again when you pay (billing_start), early bird included.
  // Pay with PayPal (card or PayPal balance) goes through the paypal function to PayPal and back (?paid=RI-…);
  // bank transfer makes an invoice with the bank details. Only the owner can pay or see billing (the database checks).
  const PAID_MODS = [['basic', 'Accounting Basics'], ['plus', 'Accounting Plus'], ['bookings', 'Bookings'], ['calls', 'Riyeser Link Chat'], ['payroll', 'Payroll'], ['pos', 'POS'], ['as_built', 'As Built'], ['estimate', 'Riyeser Estimate']];
  // What the number next to each program counts (POS: tills, with unlimited cashiers)
  const UNIT = { calls: 'People', payroll: 'Office users', bookings: 'Staff calendars', pos: 'Tills' };
  // The US$1 payment test: only Riyeser's HQ owner is offered it (billing_test_ok), to try real payments end to end.
  const TEST_MOD = ['payment_test', 'Payment test (US$1)'];
  const modLabel = (m) => ([...PAID_MODS, TEST_MOD].find((x) => x[0] === m) || [m, m])[1];
  const money = (n) => `US$${Number(n || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const longDay = (d) => (d ? new Date(String(d).length === 10 ? d + 'T00:00:00' : d).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  /** The same sums as riyeser_plan in the database (and planPrice in website/prices.mjs), no extra companies:
   *  any program of a plan brings the plan (founding or list price), + US$5 for each user over 5 in that plan
   *  (users: {pro|business|module: n}, the most of a plan's keys; a number: everyone), Business Suite 2 registers
   *  included + US$15 a register; yearly x 10. */
  function billFor(mods, users, period, founding = true, tills = 1) {
    const plans = PLANS.filter((p) => (mods || []).some((m) => p.id === m || p.mods.includes(m)));
    const t = Math.max(1, Math.round(Number(tills) || 1));
    const uOf = (p) => { if (typeof users === 'number') return Math.max(1, Math.round(users));
      const v = [p.id, ...p.mods.filter((m) => m !== 'pos')].map((k) => Number((users || {})[k])).filter((n) => n > 0);
      return Math.max(1, Math.round(v.length ? Math.max(...v) : PRICE.users_included)); };
    const lines = plans.map((p) => { const n = uOf(p); const eu = Math.max(0, n - PRICE.users_included); const et = p.id === 'business' ? Math.max(0, t - PRICE.tills_included) : 0;
      const price = planPrice(p.id, founding !== false);
      return { plan: p.id, name: p.name, has: p.has, price, list: planPrice(p.id, false), founding: founding !== false, users: n, extra: eu, tills: et, monthly: price + eu * PRICE.extra_user + et * PRICE.extra_till }; });
    const test = (mods || []).includes('payment_test');
    if (test) lines.push({ plan: 'payment_test', name: 'Payment test (US$1)', test: true, price: 1, list: 1, founding: false, users: 0, extra: 0, tills: 0, monthly: 1 });
    const monthly = lines.reduce((a, l) => a + l.monthly, 0);
    const total = Math.round(monthly * (period === 'yearly' ? 10 : 1) * 100) / 100;
    return { mods: [...plans.flatMap((p) => p.mods), ...(test ? ['payment_test'] : [])], plans: plans.map((p) => p.id), lines, monthly, total, users: Object.fromEntries(lines.map((l) => [l.plan, l.users])) };
  }
  /** "Business Suite (founding price), 5 users included, 2 extra users × US$5, 1 extra register × US$15" */
  const lineText = (l, incl = true) => l.test ? `${l.name}: a test, switches nothing on` : `${l.name}${l.founding ? ' (founding price)' : ''}${incl ? `, ${PRICE.users_included} users included` : ''}${l.extra ? `, ${l.extra} extra ${l.extra === 1 ? 'user' : 'users'} × ${usd(PRICE.extra_user)}` : ''}${l.plan === 'business' && incl ? `, POS: ${PRICE.tills_included} registers, unlimited cashiers` : ''}${l.tills ? `, ${l.tills} extra ${l.tills === 1 ? 'register' : 'registers'} × ${usd(PRICE.extra_till)}` : ''}`;
  const payParams = () => {
    // add=pos or add=business: any program of a plan brings the plan (as its programs)
    const add = [...new Set((params.get('add') || '').split(',').map((x) => x.trim().toLowerCase()).flatMap((x) => { const p = planOfMod(x); return p ? p.mods : []; }))];
    // users=5 (every program, from older links) or u=basic:5,calls:8 (users per program); tills=2 (POS)
    const one = Math.max(1, Math.min(500, parseInt(params.get('users') || '', 10) || 0)) || null;
    const users = {}; if (one) add.forEach((m) => { users[m] = one; });
    (params.get('u') || '').split(',').forEach((x) => { const [m, n] = x.split(':'); const v = parseInt(n, 10); const p = planOfMod(m); if (p && m !== 'pos' && v > 0) users[p.id] = Math.max(users[p.id] || 0, Math.min(500, v)); });
    const tills = Math.max(1, Math.min(100, parseInt(params.get('tills') || '', 10) || 2));
    // buy=now (riyeser.com's Buy now buttons): "Buy now: start my paid plan today" ticked; buy=1: you choose
    return { add, users: Object.keys(users).length ? users : null, tills, period: params.get('period') === 'yearly' ? 'yearly' : 'monthly', buy: params.has('buy'), buyNow: params.get('buy') === 'now' };
  };
  const dropParams = (...keys) => { keys.forEach((k) => params.delete(k)); history.replaceState(history.state, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash); };

  // What the home shows under Billing (null: this database hasn't had the payments part of team-chat.sql yet).
  async function loadBilling() {
    if (!isOwner()) { S.billing = null; return; }
    [S.billing, S.paypal, S.testOk] = await Promise.all([api.myBilling(S.team.id).catch(() => null), S.paypal ? S.paypal : api.paypalStatus().catch(() => ({ ready: false })),
      api.billingTestOk ? api.billingTestOk().catch(() => false) : false]);
  }
  // PAYPAL-LIVE: once PayPal is live (the paypal function's status, or the database), a practice (PayPal sandbox)
  // subscription is never "the subscription": it shows as "Practice payment (test)", with no link to PayPal's practice site.
  const liveNow = () => !!((S.paypal && S.paypal.env === 'live') || (S.billing && S.billing.paypal_env === 'live'));
  const isPractice = (o) => !!o && o.paypal_env === 'sandbox';
  const OPEN_SUB = ['active', 'payment_failed', 'suspended'];
  const realSub = () => { const s = S.billing && S.billing.subscription; return s && !(liveNow() && isPractice(s)) ? s : null; };
  const practiceSub = () => { const b = S.billing || {}; if (b.practice_subscription) return b.practice_subscription;
    const s = b.subscription; return s && liveNow() && isPractice(s) && OPEN_SUB.includes(s.status) ? s : null; };
  const LIVE_MANAGE = 'https://www.paypal.com/myaccount/autopay/';
  const manageUrl = () => { const u = (S.billing && S.billing.paypal_manage_url) || LIVE_MANAGE; return liveNow() && /sandbox/i.test(u) ? LIVE_MANAGE : u; };
  const practiceMod = (m) => !!(S.billing && (S.billing.practice_modules || []).includes(m));
  // bank transfer only once the Billing entity has bank details (my_billing.bank_ready; an older database: the seller's account number)
  const bankReady = () => !!S.billing && (S.billing.bank_ready !== undefined ? !!S.billing.bank_ready : !!String((((S.billing.seller || {}).bank) || {}).account_number || '').trim());
  const orderWhat = (o) => `${(PLANS.filter((p) => (o.modules || []).some((m) => p.mods.includes(m))).map((p) => p.name).join(' + ')) || (o.modules || []).map(modLabel).join(', ')} · ${o.people} ${o.people === 1 ? 'person' : 'people'} · ${o.billing === 'yearly' ? 'yearly' : 'monthly'}`;
  function subLine(o) {
    const until = o.works_until || o.paid_through;
    if (o.status === 'pending') return '<span class="pl">Waiting for PayPal to confirm</span>';
    if (o.status === 'active') return `<span class="pl ok">Active</span> ${o.next_charge_at ? `Next charge <b>${money(o.next_amount)}</b> on <b>${longDay(o.next_charge_at)}</b>` : ''}`;
    if (o.status === 'payment_failed') return `<span class="pl bad">Payment didn't go through</span> Everything keeps working until <b>${longDay(until)}</b>. PayPal tries again by itself: check the card or PayPal account you pay with${bankReady() ? ', or pay by bank transfer' : ''}.`;
    if (o.status === 'suspended') return `<span class="pl bad">PayPal stopped this subscription</span>${until ? ` Everything works until <b>${longDay(until)}</b>.` : ''} Pay again below to carry on.`;
    if (o.status === 'cancelled') return `<span class="pl warn">Cancelled</span>${until ? ` Works until <b>${longDay(until)}</b>, then stops. Nothing is deleted.` : ''}`;
    return `<span class="pl">${esc(o.status)}</span>`;
  }
  function billingHtml() {
    const b = S.billing; if (!b) return '';
    const sub = realSub(); const prac = practiceSub(); const invoices = (b.orders || []).filter((o) => o.method === 'bank');
    const pays = b.payments || [];
    return `<h3 class="hsec" id="hbill">Billing <small>Only you, the owner, see this. All amounts in US dollars.</small></h3>
      <div class="hplan hbill">
        <div class="hbrow"><span><b>Pay for Riyeser</b><small>Add programs or people, monthly or yearly. PayPal (card or PayPal balance)${bankReady() ? ' or bank transfer' : ''}.</small></span><button class="btn p sm" id="haddplan">➕ Add to my plan / Pay</button></div>
        ${sub ? `<div class="hbsub" id="hbsub"><span><b>PayPal subscription</b> <span class="muted">${esc(sub.ref)}</span><small>${esc(orderWhat(sub))} · ${money(sub.amount)} a ${sub.billing === 'yearly' ? 'year' : 'month'}${sub.early_bird ? ` (🐣 ${money(sub.first_amount)} for the first ${sub.early_cycles === 1 ? 'year' : sub.early_cycles + ' months'})` : ''}</small>
          <small class="hbst">${subLine(sub)}</small></span>
          <span class="hbbtns"><a class="btn sm" href="${esc(manageUrl())}" target="_blank" rel="noopener">Manage in PayPal</a>${OPEN_SUB.includes(sub.status) ? '<button class="btn sm danger" id="hbcancel">Cancel subscription</button>' : ''}</span></div>` : ''}
        ${prac ? `<div class="hbsub hbprac" id="hbprac"><span><b>Practice payment (test): not a real subscription</b> <span class="muted">${esc(prac.ref)}</span><small>${esc(orderWhat(prac))} · made with PayPal's practice site before PayPal went live. No real money was ever charged.</small></span>
          <span class="hbbtns"><button class="btn sm" id="hbpracx">Remove practice subscription</button></span></div>` : ''}
        ${invoices.length ? `<div class="hbtab"><b>Invoices</b><table class="tbl" id="hbinv">${invoices.map((o) => `<tr><td><b>${esc(o.ref)}</b><small>${shortDay(o.created_at)}</small></td><td>${esc(orderWhat(o))}</td><td class="num">${money(o.total)}</td>
          <td>${o.status === 'paid' ? '<span class="pl ok">Paid</span>' : o.status === 'void' ? '<span class="pl">Cancelled</span>' : `<span class="pl${o.due_date < today() ? ' bad' : ' warn'}">Due ${shortDay(o.due_date)}</span>`}</td>
          <td class="act"><button class="btn sm" data-inv="${esc(o.ref)}">View</button></td></tr>`).join('')}</table></div>` : ''}
        <div class="hbtab"><b>Payment history</b>${pays.length ? `<table class="tbl" id="hbpay">${pays.map((p) => `<tr><td>${shortDay(p.at)}<small>${p.ref ? esc(p.ref) : ''}</small></td><td>${p.practice ? 'Practice payment (test)' : p.method === 'paypal' ? 'PayPal' : 'Bank transfer'}<small>${esc((p.module_names || []).join(', '))}</small></td>
          <td class="num">${p.amount != null ? money(p.amount) : ''}</td><td>${p.practice ? `<span class="pl">Test: not charged</span>${p.practice_cleared ? '<small>cleared</small>' : ''}` : p.status === 'completed' ? `<span class="pl ok">Paid</span>${p.period_to ? `<small>to ${shortDay(p.period_to)}</small>` : ''}` : `<span class="pl bad">Didn't go through</span>${p.note ? `<small>${esc(p.note)}</small>` : ''}`}</td>
          <td class="act">${p.status === 'completed' && !p.practice ? `<button class="btn sm" data-rcpt="${esc(p.ref)}">Receipt</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="muted small" style="margin:6px 0 0">No payments yet.</p>'}</div>
      </div>`;
  }
  const today = () => new Date().toISOString().slice(0, 10);
  function wireBilling(root) {
    const on = (sel, fn) => { const el = root.querySelector(sel); if (el) el.onclick = fn; };
    on('#haddplan', () => addToPlan({}));
    on('#hbcancel', cancelSubscription);
    on('#hbpracx', removePractice);
    root.querySelectorAll('[data-inv]').forEach((b) => b.onclick = () => { const o = (S.billing.orders || []).find((x) => x.ref === b.dataset.inv); if (o) invoiceView(o); });
    root.querySelectorAll('[data-rcpt]').forEach((b) => b.onclick = () => { const p = (S.billing.payments || []).find((x) => x.ref === b.dataset.rcpt); if (p) printDoc(receiptHtml(p), `Receipt ${p.ref}`); });
  }

  // "Add to my plan": the programs, how many people, monthly or yearly, the total, and the two ways to pay.
  async function addToPlan({ add = [], users = null, tills = 1, period = 'monthly', buy = true, buyNow = false } = {}) {
    if (!isOwner()) {
      const ownerP = S.people.find((p) => p.role === 'owner');
      return modal(`<h3>Add to the plan</h3><p>Only the owner of ${esc(S.team.name)}${ownerP ? ` (${esc(ownerP.display_name)})` : ''} can pay for Riyeser. Ask them to log in at riyeser.com/account and choose <b>Add to my plan</b>.</p>
        ${add.length ? `<p>You picked: <b>${esc(add.map(modLabel).join(', '))}</b>. ${buy ? '' : 'It\'s free for 30 days in the meantime.'}</p>` : ''}<div class="mfoot"><button class="btn p" id="cl">OK</button></div>`, (d, close) => { d.querySelector('#cl').onclick = close; });
    }
    if (S.billing === undefined) await loadBilling();
    if (!S.billing) return modal('<h3>Add to my plan</h3><p>Paying online is still being switched on. Email info@riyeser.com with the programs you want, and we\'ll send you an invoice.</p><div class="mfoot"><button class="btn p" id="cl">OK</button></div>', (d, close) => { d.querySelector('#cl').onclick = close; });
    const lic = S.billing.licence || {}; const L = lic.modules || {};
    // PAYPAL-LIVE: a practice (sandbox) subscription never counts once PayPal is live (realSub)
    const sub = realSub() && OPEN_SUB.includes(realSub().status) ? realSub() : null;
    // OWNER-PAYOFF: PayPal only when the function says it's open (practice mode: HQ's owner only); bank transfer only once
    // the Billing entity has bank details
    const ppReady = !!(S.paypal && S.paypal.ready); const practice = ppReady && !!S.paypal.practice; const ppOn = ppReady && !sub;
    const bankOn = bankReady();
    // Pricing v4: the two plans; any program of a plan brings the plan
    const chosen = PLANS.filter((p) => add.some((m) => p.id === m || p.mods.includes(m))).map((p) => p.id);
    // From a program's Buy now button: show just its plan; the other is one tap away.
    const focus = chosen.length > 0;
    // Business Suite counts everyone in the business (Riyeser Link Chat; the database never charges for fewer)
    const linkPeople = Math.max(1, (lic.seats && lic.seats.used) || S.people.length || 1);
    const planUsers = (lic.seats && lic.seats.users) || {};
    const uFrom = (src, p) => Math.max(0, ...[p.id, ...p.mods.filter((m) => m !== 'pos')].map((k) => Number((src || {})[k]) || 0));
    const u0 = (p) => Math.max(p.id === 'business' ? linkPeople : 1, uFrom(users, p) || uFrom(planUsers, p) || PRICE.users_included);
    const t0 = Math.max(PRICE.tills_included, Number(tills) || (lic.seats && lic.seats.tills) || PRICE.tills_included);
    const state = (p) => { const v = L[p.mods[0]] || {}; const m = p.mods[0]; return v.status === 'active' && practiceMod(m) ? 'Practice payment (test): not paid for real' : v.status === 'active' ? `Paid to ${shortDay(v.paid_until)}` : v.status === 'trial' ? `Free trial · ${v.days_left} day${v.days_left === 1 ? '' : 's'} left` : v.status === 'cancelled' && v.active ? `Works to ${shortDay(v.paid_until)}` : 'Not active'; };
    modal(`<h3>${buy ? '➕ Add to my plan / Pay' : '➕ Add to my plan'}</h3>
      <p>${buy ? 'Choose what to pay for.' : 'You\'re on the 30-day free trial: nothing to pay today. When you\'re ready, choose what to pay for here.'} Two plans, each one price per business in US dollars with ${PRICE.users_included} users included (POS: ${PRICE.tills_included} registers and unlimited cashiers; multi-branch coming soon). Your accountant is free.</p>
      <form id="apf"><div class="apmods">${PLANS.map((p) => `<div class="apm" data-row="${p.id}"${focus && !chosen.includes(p.id) ? ' hidden data-more="1"' : ''}><label class="apmc"><input type="checkbox" name="m" value="${p.id}"${chosen.includes(p.id) ? ' checked' : ''}><span><b>${p.name}</b><small>${usd(planPrice(p.id))} a month (founding price) · ${esc(p.has)} · ${esc(state(p))}</small></span></label>
        <label class="apn"><span>Users</span><input name="u_${p.id}" data-u="${p.id}" type="number" min="${p.id === 'business' ? linkPeople : 1}" max="500" value="${u0(p)}" inputmode="numeric" aria-label="${esc(`Users for ${p.name}`)}"></label>
        ${p.id === 'business' ? `<label class="apn"><span>POS registers</span><input name="u_tills" data-u="tills" type="number" min="1" max="100" value="${t0}" inputmode="numeric" aria-label="POS registers"></label>` : ''}</div>`).join('')}${S.testOk ? `<div class="apm aptest" data-row="payment_test"><label class="apmc"><input type="checkbox" name="m" value="payment_test"${chosen.includes('payment_test') ? ' checked' : ''}><span><b>Payment test (US$1)</b><small>Only you see this. Pays US$1 today to test real payments; switches nothing on. Cancel it in Billing afterwards.</small></span></label></div>` : ''}</div>
      ${focus && chosen.length < PLANS.length ? `<button type="button" class="btn sm" id="apmore">➕ Add ${esc(PLANS.filter((p) => !chosen.includes(p.id)).map((p) => p.name).join(' or '))}</button>` : ''}
      <p class="muted small">Business Suite counts everyone in your business who chats or takes calls in Riyeser Link Chat (${linkPeople} now). Payroll staff who only clock in are free, and POS cashiers are unlimited.</p>
      <div class="f2 apopts"><div class="f"><span>Pay</span><label class="opt sm"><input type="radio" name="period" value="monthly"${period !== 'yearly' ? ' checked' : ''}> Monthly</label><label class="opt sm"><input type="radio" name="period" value="yearly"${period === 'yearly' ? ' checked' : ''}> Yearly (2 months free)</label></div></div>
      <ul class="brk" id="apbrk"></ul><div class="aptotal" id="aptotal"></div><p class="muted small" id="apeb"></p>
      <div class="apstart" id="apstart" role="radiogroup" aria-label="When to start paying" hidden>
        <label class="opt sm"><input type="radio" name="start" value="later"${buyNow ? '' : ' checked'}> <b>Start paying when my free trial ends</b><small>Nothing is charged today.</small></label>
        <label class="opt sm"><input type="radio" name="start" value="now"${buyNow ? ' checked' : ''}> <b>Buy now: start my paid plan today</b><small>The first payment is today, and your paid time starts today.</small></label></div>
      <p class="small" id="apwhen"></p><p class="muted small" id="aprepl" hidden></p>
      <p class="muted small" id="apfree">Your free days aren't lost: paid time starts when the free trial ends. You can cancel any time.</p>
      <div id="aperr"></div>
      ${sub ? `<div class="ok" id="apsub">You already pay by PayPal (${esc(sub.ref)}). To change that plan, cancel it under Billing first (it keeps working to the end of what's paid), then pay for the new plan here.${bankOn ? ' Or pay for the other plan by bank transfer.' : ''}</div>` : ''}
      <div class="appay"><button type="button" class="btn p" id="appaypal"${ppOn ? '' : ' hidden'}>${practice ? 'Pay with PayPal (practice: only you see this)' : 'Pay with PayPal'} <small>card or PayPal balance</small></button>
        <button type="button" class="btn" id="apbank"${bankOn ? '' : ' hidden'}>Pay by bank transfer <small>we give you an invoice</small></button></div>
      ${ppReady || !bankOn ? '' : '<p class="muted small" id="apnopp">Paying by PayPal isn\'t switched on yet, so it\'s bank transfer for now.</p>'}
      <div class="ok" id="apsoon" hidden></div>
      <div class="mfoot"><button type="button" class="btn" id="cl">${buy ? 'Cancel' : 'Not now'}</button></div></form>`, (d, close) => {
      d.querySelector('.mcard').classList.add('wide');
      const more = d.querySelector('#apmore'); if (more) more.onclick = () => { d.querySelectorAll('[data-more]').forEach((x) => { x.hidden = false; }); more.remove(); };
      const f = d.querySelector('#apf'); let quote = null; let qn = 0;
      const read = () => { const plans = [...f.querySelectorAll('input[name=m]:checked')].map((x) => x.value);
        const users = {}; let tl = PRICE.tills_included;
        f.querySelectorAll('input[data-u]').forEach((x) => { const k = x.dataset.u; const v = Math.max(Number(x.min) || 1, Math.min(Number(x.max) || 500, parseInt(x.value, 10) || 1)); if (k === 'tills') tl = v; else if (plans.includes(k)) users[k] = v; });
        const mods = [...PLANS.filter((p) => plans.includes(p.id)).flatMap((p) => p.mods), ...(plans.includes('payment_test') ? ['payment_test'] : [])];
        const people = Math.max(1, ...Object.values(users));
        const sv = f.querySelector('input[name=start]:checked');
        return { plans, mods, users, tills: tl, people, period: f.querySelector('input[name=period]:checked').value, start: sv ? sv.value : 'later' }; };
      const draw = async (e) => {
        const r = read(); const bill = billFor(r.mods, r.users, r.period, true, r.tills);
        f.querySelectorAll('.apm').forEach((row) => row.classList.toggle('on', r.plans.includes(row.dataset.row)));
        d.querySelector('#apbrk').innerHTML = bill.lines.map((l) => `<li><span>${esc(`${l.name} (${usd(l.price)}${l.extra ? ` + ${l.extra} extra ${l.extra === 1 ? 'user' : 'users'} × ${usd(PRICE.extra_user)}` : ''}${l.tills ? ` + ${l.tills} extra ${l.tills === 1 ? 'register' : 'registers'} × ${usd(PRICE.extra_till)}` : ''}${l.extra || l.tills ? '' : l.test ? ', a test: switches nothing on' : `, ${PRICE.users_included} users included`})`)}</span><b>${usd(l.monthly)}</b></li>`).join('')
          || '<li><span>Tick a plan</span><b>US$0</b></li>';
        d.querySelector('#aptotal').innerHTML = bill.mods.length ? `${r.period === 'yearly' ? `<b>${money(bill.total)}</b> a year <small>(${usd(bill.monthly)} a month × 10)</small>` : `<b>${money(bill.total)}</b> a month`}` : '';
        d.querySelector('.appay').hidden = !bill.mods.length || (!ppOn && !bankOn);
        // no way to pay yet: say so, with the free trial's end (the earliest of the ticked programs still on trial)
        // PAYPAL-LIVE: only when PayPal isn't ready AND bank transfer isn't set up (an existing subscription isn't "opening soon")
        const soon = d.querySelector('#apsoon'); soon.hidden = !bill.mods.length || ppReady || bankOn;
        if (!soon.hidden) { const te = bill.mods.map((m) => (L[m] || {})).filter((v) => v.status === 'trial' && v.trial_ends).map((v) => v.trial_ends).sort()[0];
          soon.textContent = `Online payments are opening soon. ${te ? `Your free trial runs until ${shortDay(te)}` : 'Your 30-day free trial starts today'}, so there's nothing to pay yet.`; }
        // the database's quote: the same total, and the early bird if this business can have it
        // (the early bird and when-charged lines keep their text until the new quote is in, so nothing jumps under the pointer)
        const n = ++qn; quote = null;
        // S10: choosing PayPal replaces an open bank transfer invoice for the same programs
        const repl = ((S.billing && S.billing.orders) || []).filter((o) => o.method === 'bank' && o.status === 'pending' && bill.mods.length && (o.modules || []).every((m) => bill.mods.includes(m)));
        d.querySelector('#aprepl').hidden = !repl.length || !ppOn;
        d.querySelector('#aprepl').textContent = repl.length ? `If you pay with PayPal, your open bank transfer invoice ${repl.map((o) => o.ref).join(', ')} for these programs is cancelled once PayPal confirms, so you never pay twice.` : '';
        if (!bill.mods.length) { d.querySelector('#apeb').textContent = ''; d.querySelector('#apwhen').textContent = ''; d.querySelector('#apstart').hidden = true; return; }
        try { const q = await api.billingQuote(S.team.id, bill.mods, r.people, r.period, r.users, r.tills); if (n !== qn) return; quote = q;
          // the founding price is the first price (first_amount) for the payments inside the business's first 12 months;
          // amount is the list price, charged after that
          const per = r.period === 'yearly' ? 'year' : 'month', now1 = q.early_bird && q.first_amount != null ? q.first_amount : q.amount;
          if (Math.abs(Number(now1) - bill.total) > 0.005) d.querySelector('#aptotal').innerHTML = `<b>${money(now1)}</b> a ${per}`;
          d.querySelector('#apeb').innerHTML = q.founding
            ? `<b>Founding price</b> for your first 12 months${q.founding_until ? `, until ${esc(longDay(q.founding_until))}` : ''}${r.period === 'yearly' && Number(q.first_amount) > Number(q.founding_amount) ? ' (the months after that at the list price)' : ''}. Then the list price, ${money(q.amount)} a ${per}.`
            : q.founding === false && q.founding_until ? `Your founding price ended on ${esc(longDay(q.founding_until))}, so this is the list price.`
            : q.founding === false ? `The founding places have all gone, so this is the list price.` : '';
          // PAYPAL-LIVE: still on the free trial: start when it ends (the default) or Buy now (today)
          const onTrial = q.charge_from && q.charged_today === false; d.querySelector('#apstart').hidden = !onTrial;
          const now = onTrial && r.start === 'now'; let qq = q;
          if (now) { try { qq = await api.billingQuote(S.team.id, bill.mods, r.people, r.period, r.users, r.tills, true); } catch { qq = null; } if (n !== qn) return;
            if (!qq || !qq.buy_now) { d.querySelector('#apwhen').innerHTML = '<span class="bad">Buy now isn\'t switched on yet. Choose "Start paying when my free trial ends".</span>'; return; } }
          d.querySelector('#apfree').hidden = now;
          // S10: when the first payment is taken: never during the free trial (PayPal starts then), else today
          const left = Number(qq.trial_days_left) || 0;
          d.querySelector('#apwhen').innerHTML = !q.charge_from ? '' : now
            ? `<b>Charged today</b> when you pay: ${money(qq.due_now)}. Your remaining free days (${left}) end today, for ${esc(bill.mods.filter((m) => (L[m] || {}).status === 'trial' || practiceMod(m)).map(modLabel).join(', ') || 'these programs')} only.`
            : q.charged_today === false
            ? `🗓 <b>Nothing is charged today.</b> With PayPal, your first payment is on <b>${esc(longDay(q.charge_from))}</b>, when your free trial ends.`
            : `<b>Charged today</b> when you pay with PayPal: ${money(q.due_now)}.`;
        } catch { if (n === qn) { d.querySelector('#apeb').textContent = ''; d.querySelector('#apwhen').textContent = ''; } /* the total above stands; paying checks again */ }
      };
      f.querySelectorAll('input').forEach((i) => { i.addEventListener('change', draw); i.addEventListener('input', draw); });
      draw();
      d.querySelector('#cl').onclick = close;
      const fail = (err) => { d.querySelector('#aperr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; d.querySelectorAll('.appay button').forEach((b) => { b.disabled = false; }); };
      let busy = false;   // PAYPAL-LIVE: a double click starts one payment (the database also gives the same order)
      const go = (how) => async () => {
        if (busy) return;
        const r = read(); const bill = billFor(r.mods, r.users, r.period, true, r.tills);
        if (!bill.mods.length) return fail(new Error('Tick at least one plan.'));
        const now = !d.querySelector('#apstart').hidden && r.start === 'now';
        busy = true; d.querySelectorAll('.appay button').forEach((b) => { b.disabled = true; }); d.querySelector('#aperr').innerHTML = '';
        try {
          if (how === 'paypal') {
            d.querySelector('#aperr').innerHTML = '<div class="ok">Taking you to PayPal…</div>';
            const x = await api.paypalSubscribe(S.team.id, bill.mods, r.people, r.period, r.users, r.tills, now);
            location.assign(x.approve_url); return;
          }
          const o = await api.billingStart(S.team.id, bill.mods, r.people, r.period, 'bank', r.users, r.tills, now);
          close(); await loadBilling(); if (S.home) await renderHome(); invoiceView(o, true);
        } catch (err) { busy = false; fail(err); }
      };
      d.querySelector('#appaypal').onclick = go('paypal'); d.querySelector('#apbank').onclick = go('bank');
    });
  }

  // The bank transfer invoice: number, amount, due date, the reference to quote, and the bank details.
  function invoiceView(o, fresh = false) {
    const bank = (o.seller && o.seller.bank) || {}; const has = !!String(bank.account_number || '').trim();
    const kv = [['Account name', bank.account_name], ['Bank', bank.bank_name], ['BSB', bank.bsb], ['Account number', bank.account_number], ['SWIFT / BIC', bank.swift]].filter(([, v]) => String(v || '').trim());
    modal(`<h3>🧾 Invoice ${esc(o.ref)}</h3>${fresh ? '<div class="ok">Your invoice is ready. The programs switch on as soon as Riyeser sees the money (usually 1–2 working days). Your free trial carries on until then.</div>' : ''}
      <dl class="hkv invkv"><dt>Amount</dt><dd><b>${money(o.total)}</b> (US dollars)</dd><dt>For</dt><dd>${esc(orderWhat(o))}</dd>
        <dt>Due</dt><dd>${longDay(o.due_date)}</dd><dt>Reference</dt><dd><span class="code" id="invref">${esc(o.ref)}</span> <small class="muted">put this on your transfer</small></dd>
        <dt>Status</dt><dd>${o.status === 'paid' ? '<span class="pl ok">Paid</span>' : o.status === 'void' ? '<span class="pl">Cancelled</span>' : '<span class="pl warn">Waiting for your payment</span>'}</dd></dl>
      <h4 style="margin:14px 0 6px">Pay to</h4>
      ${has ? `<dl class="hkv invkv" id="invbank">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${bank.note ? `<p class="muted small">${esc(bank.note)}</p>` : ''}
        <p class="muted small">Send US$${Number(o.total).toFixed(2)}. If your bank changes it from your own currency, any fees are yours.</p>`
        : '<p id="invnobank">Riyeser will email you the bank details for this invoice within one working day. Or email info@riyeser.com.</p>'}
      <div class="mfoot">${o.status === 'pending' ? '<button class="btn" id="invcancel" style="margin-right:auto">Cancel invoice</button>' : ''}<button class="btn" id="invprint">🖨 Print or save as PDF</button><button class="btn p" id="cl">Done</button></div>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      d.querySelector('#invprint').onclick = () => printDoc(invoiceHtml(o), `Invoice ${o.ref}`);
      const cx = d.querySelector('#invcancel'); if (cx) cx.onclick = async () => {
        if (!(await ask(`Cancel invoice ${o.ref}? Don't pay it after this. Your programs stay as they are now, and you can make a new invoice any time.`, { yes: 'Cancel invoice', no: 'Keep it', danger: true }))) return;
        try { await api.billingCancelInvoice(S.team.id, o.ref); close(); await loadBilling(); if (S.home) renderHome(); phMsg('Invoice cancelled.', 'ok'); } catch (err) { tell(plainError(err)); } };
    });
  }

  // Cancel the PayPal subscription: say exactly what happens first (in-page, never the browser's own box).
  async function cancelSubscription() {
    const sub = realSub(); if (!sub) return;
    if (!S.tsOff && S.aal !== 'aal2') { tell('Enable two-factor authentication (🔐 Security) to cancel. It keeps your business safe.'); return security(); }
    const until = sub.works_until || sub.paid_through;
    const yes = await ask(`If you cancel, PayPal won't charge you again. ${orderWhat(sub).split(' · ')[0]} keep${sub.modules.length === 1 ? 's' : ''} working until ${until ? longDay(until) : 'the end of what you\'ve paid'}, then stop${sub.modules.length === 1 ? 's' : ''}. Nothing is deleted: you can still open and print everything, and you can pay again any time.`,
      { title: 'Cancel your PayPal subscription?', yes: 'Cancel subscription', no: 'Keep it', danger: true });
    if (!yes) return;
    try { const r = await api.paypalCancel(S.team.id); await loadBilling(); if (S.home) await renderHome();
      phMsg(`Cancelled. Everything keeps working until ${longDay(r.works_until || until)}.`, 'ok'); }
    catch (err) { tell(plainError(err)); }
  }

  // PAYPAL-LIVE: remove a practice subscription. Riyeser's side only: PayPal is never asked (it was PayPal's practice site).
  async function removePractice() {
    const p = practiceSub(); if (!p) return;
    if (!S.tsOff && S.aal !== 'aal2') { tell('Enable two-factor authentication (🔐 Security) to cancel. It keeps your business safe.'); return security(); }
    const yes = await ask(`${p.ref} was made with PayPal's practice site before PayPal went live, so no real money was ever charged and there's nothing to cancel at PayPal. Removing it only tidies your Billing here. The practice paid time on your programs stays until Riyeser clears practice payments for your business.`,
      { title: 'Remove the practice subscription?', yes: 'Remove it', no: 'Keep it' });
    if (!yes) return;
    try { await api.billingPracticeCancel(S.team.id); await loadBilling(); if (S.home) await renderHome(); phMsg('Practice subscription removed.', 'ok'); }
    catch (err) { tell(plainError(err)); }
  }

  // Back from PayPal (?paid=RI-…): "Thanks, we're confirming your payment", until PayPal tells Riyeser it went through.
  async function paidReturn(ref) {
    let tries = 0;
    modal(`<h3>🙏 Thanks, we're confirming your payment</h3><p id="pdmsg">PayPal is letting Riyeser know. This usually takes less than a minute. You can close this: it carries on by itself.</p>
      <div class="mfoot"><button class="btn p" id="cl">Close</button></div>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      const tick = async () => {
        if (!document.body.contains(d)) return;
        await loadBilling();
        const o = S.billing && (S.billing.orders || []).find((x) => x.ref === ref);
        const done = o && ['active', 'paid'].includes(o.status) && o.paid_through;
        if (done) { d.querySelector('h3').textContent = '✅ Payment confirmed';
          d.querySelector('#pdmsg').innerHTML = `${esc(orderWhat(o))}: paid until <b>${longDay(o.paid_through)}</b>. Your receipt is under Billing. Riyeser Central picks it up by itself.`;
          if (S.home) renderHome(); return; }
        if (o && o.status === 'payment_failed') { d.querySelector('#pdmsg').innerHTML = `PayPal couldn't take the payment. ${subLine(o)}`; return; }
        if (++tries < 40) setTimeout(tick, 3000);
        else d.querySelector('#pdmsg').textContent = 'PayPal hasn\'t confirmed it yet. It can take a few minutes: check Billing on this page later. If you were charged and it still says waiting tomorrow, use Get help.';
      };
      setTimeout(tick, 1500);
    });
  }
  // On the home page, after log-in: ?add (from riyeser.com's buttons), ?paid / ?paycancel (back from PayPal).
  function billingLinks() {
    if (S.billingLinked) return; S.billingLinked = true;
    if (params.has('paid')) { const ref = params.get('paid'); dropParams('paid', 'subscription_id', 'ba_token', 'token'); return paidReturn(ref); }
    if (params.has('paycancel')) { dropParams('paycancel', 'subscription_id', 'ba_token', 'token'); return tell('You didn\'t finish at PayPal, so nothing was charged. You can pay again under Billing.', 'warn'); }
    // From a billing email: ?receipt=RR-… or ?invoice=RI-… opens that receipt or invoice
    for (const k of ['receipt', 'invoice']) {
      if (!params.has(k)) continue; const ref = String(params.get(k) || '').toUpperCase(); dropParams(k); const b = S.billing || {};
      const x = k === 'receipt' ? (b.payments || []).find((y) => y.ref === ref) : (b.orders || []).find((y) => y.ref === ref);
      if (!x) return tell(`We couldn't find ${k} ${ref} for this business. Billing on this page lists them all.`, 'warn');
      return k === 'receipt' ? printDoc(receiptHtml(x), `Receipt ${ref}`) : invoiceView(x);
    }
    if (params.has('add')) { const p = payParams(); dropParams('add', 'buy', 'users', 'u', 'tills', 'period', 'signup'); if (p.add.length || p.buy) return addToPlan(p); }
    return null;
  }

  // ---- printable invoice and receipt (the browser's Print, or Save as PDF)
  function sellerBlock(s) {
    s = s || {}; const lines = [s.address, s.tax_number ? `${s.tax_label || 'ABN'} ${s.tax_number}` : '', s.email].filter((x) => String(x || '').trim());
    return `<div class="pd-from"><b>${esc(s.name || 'Riyeser')}</b>${lines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`;
  }
  const buyerBlock = () => { const t = S.team; return `<div class="pd-to"><small>Bill to</small><b>${esc(t.legal_name || t.name)}</b>${[t.address, t.tax_number ? `Tax number ${t.tax_number}` : '', t.email, t.company_code ? `Riyeser ID ${t.company_code}` : ''].filter(Boolean).map((l) => `<div>${esc(l)}</div>`).join('')}</div>`; };
  function linesFor(o) {
    const bill = billFor(o.modules || [], o.users || o.people || PRICE.users_included, o.billing, false, o.tills || 1);   // list price; founding below
    const k = o.billing === 'yearly' ? 10 : 1;
    // lines priced another way (an older price version): one line for the plan; the founding line below still applies,
    // so the lines always add up to the total (FIX-05)
    if (Math.abs(bill.total - Number(o.amount)) > 0.005) { const one = [[`Riyeser: ${orderWhat(o)}`, Number(o.amount)]];
      if (o.first_amount != null && Number(o.first_amount) < Number(o.amount)) one.push([o.early_bird ? 'Founding price (the first 500 businesses, for their first 12 months)' : 'Launch offer', Number(o.first_amount) - Number(o.amount)]);
      return one; }
    const rows = bill.lines.map((l) => [`${lineText(l)}${k === 10 ? ' (a year: 10 months)' : ' (a month)'}`, l.monthly * k]);
    if (o.first_amount != null && Number(o.first_amount) < Number(o.amount)) rows.push([o.early_bird ? 'Founding price (the first 500 businesses, for their first 12 months)' : 'Launch offer', Number(o.first_amount) - Number(o.amount)]);
    return rows;
  }
  const docTable = (rows, total, label) => `<table class="pd-lines"><tr><th>Description</th><th class="num">US$</th></tr>${rows.map(([t, v]) => `<tr><td>${esc(t)}</td><td class="num">${Number(v).toFixed(2)}</td></tr>`).join('')}
    <tr class="pd-total"><td>${label}</td><td class="num">${money(total)}</td></tr></table>`;
  // The copy Riyeser kept when it was issued (billdoc.js draws it; HQ shows the same); older ones are drawn from the order.
  const keptDoc = (x) => (x && x.doc && window.RiyeserBillDoc ? x.doc : null);
  function invoiceHtml(o) {
    if (keptDoc(o)) return window.RiyeserBillDoc.html(o.doc, { paid: o.status === 'paid', paidAt: o.paid_at });
    const bank = (o.seller && o.seller.bank) || {}; const has = !!String(bank.account_number || '').trim();
    return `<div class="pd-head">${sellerBlock(o.seller)}<div class="pd-title"><h1>Invoice</h1><div>No. <b>${esc(o.ref)}</b></div><div>Date ${longDay(o.created_at)}</div><div>Due ${longDay(o.due_date)}</div></div></div>
      ${buyerBlock()}${docTable(linesFor(o), o.total, 'Total to pay (US dollars)')}
      <div class="pd-pay"><b>How to pay: bank transfer</b>${has ? [['Account name', bank.account_name], ['Bank', bank.bank_name], ['BSB', bank.bsb], ['Account number', bank.account_number], ['SWIFT / BIC', bank.swift]].filter(([, v]) => String(v || '').trim()).map(([k2, v]) => `<div>${k2}: <b>${esc(v)}</b></div>`).join('') + (bank.note ? `<div>${esc(bank.note)}</div>` : '') : '<div>Riyeser will email you the bank details.</div>'}
        <div>Reference: <b>${esc(o.ref)}</b> (please quote it so we can match your payment)</div></div>
      ${o.status === 'paid' ? `<p class="pd-stamp">PAID${o.paid_at ? ` ${longDay(o.paid_at)}` : ''}</p>` : ''}<p class="pd-foot">Thank you for using Riyeser.</p>`;
  }
  function receiptHtml(p) {
    if (keptDoc(p)) return window.RiyeserBillDoc.html(p.doc);
    const o = { modules: p.modules, people: p.people, billing: p.billing, amount: p.amount };
    return `<div class="pd-head">${sellerBlock(p.seller)}<div class="pd-title"><h1>Receipt</h1><div>No. <b>${esc(p.ref)}</b></div><div>Paid ${longDay(p.at)}</div><div>For invoice ${esc(p.order_ref)}</div></div></div>
      ${buyerBlock()}${docTable([[`Riyeser: ${orderWhat(o)}${p.period_to ? `, paid until ${longDay(p.period_to)}` : ''}`, p.amount]], p.amount, 'Paid (US dollars)')}
      <div class="pd-pay"><b>Paid by ${p.method === 'paypal' ? 'PayPal' : 'bank transfer'}</b>${p.provider_ref ? `<div>Reference ${esc(p.provider_ref)}</div>` : ''}</div>
      <p class="pd-stamp">PAID</p><p class="pd-foot">Thank you for using Riyeser.</p>`;
  }
  function printDoc(html, title) {
    modal(`<div class="printdoc" id="printdoc">${html}</div><div class="mfoot noprint"><button class="btn" id="cl">Close</button><button class="btn p" id="pp">🖨 Print or save as PDF</button></div>`, (d, close) => {
      d.classList.add('printing'); d.querySelector('.mcard').classList.add('wide', 'paper');
      d.querySelector('#cl').onclick = close;
      d.querySelector('#pp').onclick = () => { const t = document.title; document.title = title; window.print(); document.title = t; };
    });
  }

  // ------------------------------------------------------------------ your details (so Riyeser has the right name and phone for you)
  function myDetailsHtml(me, admin) {
    const su = (S.user && S.user.user_metadata && S.user.user_metadata.riyeser_signup) || {};
    return `<h3 class="hsec">Your details <small>So we can reach the right person. Only you can change these.</small></h3>
      <div class="hplan hmine" id="hmyd"><div><span>Your name</span><b>${esc(me.display_name || su.you || '—')}</b></div><div><span>Phone</span><b>${esc(su.phone || '—')}</b></div>
        <div><span>Email</span><b>${esc((S.user && S.user.email) || '')}</b></div>
        <div class="hmbtns"><button class="btn sm" id="hmine">✏️ Change my details</button><button class="btn sm" id="hmemail">Change my email</button><button class="btn sm" id="hmjoin">Join another business</button>${admin ? '<button class="btn sm" id="hmbiz">Business details</button>' : ''}</div></div>`;
  }
  /** Your own log-in email (owner, 7 Dec 2026: a wrong email couldn't be fixed). Riyeser emails a link to confirm the new one. */
  function changeMyEmail() {
    modal(`<h3>Change my email</h3><p>You log in with your email. Type the new one: Riyeser emails a link to confirm it (and a notice to <b>${esc((S.user && S.user.email) || 'your current email')}</b>). Until you open the link, you keep logging in with the old one.</p>
      <form id="cef" novalidate><label class="f"><span>New email</span><input name="email" type="email" required maxlength="254" autocomplete="email" inputmode="email"></label>
      <div id="ceerr"></div><div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">Send the link</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      d.querySelector('#cef').onsubmit = async (e) => { e.preventDefault(); const em = String(new FormData(e.target).get('email') || '').trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { d.querySelector('#ceerr').innerHTML = '<div class="err">Type your new email address, like ana@example.com.</div>'; return; }
        if (S.user && em === String(S.user.email || '').toLowerCase()) { d.querySelector('#ceerr').innerHTML = '<div class="err">That’s already your email.</div>'; return; }
        try { await api.changeEmail(em); close(); phMsg(`Check ${em} for the link to confirm it. Until then you log in with your old email.`, 'ok'); }
        catch (err) { d.querySelector('#ceerr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; } };
    });
  }
  function editMyDetails(me) {
    const su = (S.user && S.user.user_metadata && S.user.user_metadata.riyeser_signup) || {};
    modal(`<h3>✏️ Your details</h3><p>Your name shows to the people you work with. Your phone is for Riyeser Support, if we need to call you back.</p>
      <form id="mdf"><label class="f"><span>Your name</span><input name="name" required maxlength="60" value="${esc(me.display_name || su.you || '')}" autocomplete="name"></label>
      <label class="f"><span>Your phone</span><input name="phone" type="tel" maxlength="40" value="${esc(su.phone || '')}" autocomplete="tel"></label>
      <div id="mderr"></div><div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">Save</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      d.querySelector('#mdf').onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); const name = String(f.get('name')).trim(); const phone = String(f.get('phone') || '').trim();
        try { const u = await api.updateMyDetails(S.team.id, S.user.id, name, phone); if (u && u.user_metadata) S.user.user_metadata = u.user_metadata;
          const p = S.people.find((x) => x.user_id === S.user.id); if (p && name) p.display_name = name; close(); if (S.home) renderHome(); else render(); }
        catch (err) { d.querySelector('#mderr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; } };
    });
  }

  // ------------------------------------------------------------------ help requests (support tickets) and refunds
  // Plain words for each status. Customers never see levels, staff names or internal notes.
  const TOPICS = [['program', 'A problem with a program'], ['signin', 'Logging in'], ['billing', 'Billing or my plan'], ['other', 'Something else']];
  const TSTATUS = { new: ['Received', ''], investigating: ['We\'re looking into it', ''], waiting_us: ['With Riyeser', ''], waiting_customer: ['Waiting for your reply', 'warn'], done: ['Resolved', 'ok'] };
  // What each status means, in plain words, on the request itself.
  const TSAYS = { new: 'We\'ve got it and will reply soon.', investigating: 'We\'re looking into it.', waiting_us: 'It\'s with Riyeser. We\'ll reply here.',
    waiting_customer: 'We\'re waiting for your reply. Is it fixed?', done: 'Resolved. If it happens again, press Still having an issue.' };
  const PRODUCTS = [['central', 'Riyeser Central'], ['accounting', 'Accounting'], ['invoices', 'Invoices'], ['pos', 'POS'], ['bookings', 'Bookings'], ['payroll', 'Payroll'],
    ['link', 'Riyeser Link Chat'], ['linkoffice', 'Riyeser Link Office'], ['pdf', 'Riyeser PDF Plus'], ['desk', 'Riyeser Documents'], ['website', 'riyeser.com'], ['other', 'Something else']];
  const PRODUCT_NAMES = Object.fromEntries(PRODUCTS);
  // "3:00 pm Fri" this week, else "3:00 pm Fri 5 Dec"
  const byWhen = (t) => { const d = new Date(t); const tm = d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s?([ap])\.?m\.?/i, ' $1m').toLowerCase();
    const soon = Math.abs(d - Date.now()) < 6 * 864e5; return `${tm} ${d.toLocaleDateString('en-AU', { weekday: 'short' })}${soon ? '' : ' ' + d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}`; };
  const RSTATUS = { submitted: ['Received', ''], reviewing: ['Being looked at', ''], approved: ['Approved', 'ok'], partly_approved: ['Partly approved', 'ok'],
    declined: ['Not approved', 'bad'], paid: ['Paid', 'ok'] };
  const REFUND_FOR = ['Invoices', 'Accounting Basics', 'Accounting Plus', 'Bookings', 'Riyeser Link Chat', 'Payroll', 'POS', 'As Built', 'My whole plan', 'Something else'];
  const REFUND_WHY = [['mistake', 'I was charged by mistake'], ['didnt_work', 'It didn\'t work for me'], ['cancelled', 'I cancelled'], ['duplicate', 'I was charged twice'], ['other', 'Something else']];
  const pill = (map, st) => { const [l, c] = map[st] || [st, '']; return `<span class="pl${c ? ' ' + c : ''}">${esc(l)}</span>`; };
  const money2 = (n, c) => `${esc(c || 'USD')} ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // null = this part of Riyeser isn't switched on yet (the database hasn't been updated): hide it.
  async function loadHelp() {
    // refunds show amounts, so only the owner sees and asks for them (the database checks this too)
    [S.tickets, S.refunds] = await Promise.all([api.myTickets().catch(() => null),
      S.team && isOwner() && !needs2step() ? api.myRefunds(S.team.id).catch(() => null) : (S.team && isOwner() ? [] : null)]);
  }
  function helpHtml() {
    const unread = (S.tickets || []).reduce((a, t) => a + Number(t.unread || 0), 0);
    return `<h3 class="hsec">Help${unread ? ` <span class="badge">${unread}</span>` : ''} <small>Stuck, or something not right? Ask us. We usually reply within one business day.</small></h3>
      <div class="hhelp"><button class="btn p" id="hhelp">💬 Get help</button>${S.tickets !== null && api.supportChat ? '<button class="btn" id="hsupchat">🟢 Chat with Riyeser Support</button>' : ''}${S.tickets !== null && S.team ? '<button class="btn" id="hreport">🛠 Report an issue</button>' : ''}${S.refunds !== null && S.tickets !== null && isOwner() ? '<button class="btn" id="hrefund">↩️ Request a refund</button>' : ''}<a class="btn" href="/help.html">📖 Help Centre</a></div>
      ${S.tickets && S.tickets.length ? `<h3 class="hsec">Your help requests</h3><div class="hplan htix">${S.tickets.map((t) => `<button class="htk" data-ticket="${esc(t.id)}">
        <span>${t.from_riyeser ? '<span class="pl riy">Message from Riyeser</span> ' : ''}<b>${esc(t.subject)}</b><small>${esc(t.ref)}${t.product ? ` · ${esc(PRODUCT_NAMES[t.product] || t.product)}` : ''} · ${t.from_riyeser ? (t.mine ? 'Riyeser wrote to you' : 'Riyeser wrote to someone in your business') : t.mine ? 'you asked' : 'asked by someone in your business'} · ${ago(t.updated_at)}</small>${t.next_update_due && t.status !== 'done' ? `<small class="hnu">We'll update you by ${esc(byWhen(t.next_update_due))}</small>` : ''}</span>
        <span class="htr">${Number(t.unread) ? `<span class="badge" title="New reply from Riyeser">${t.unread} new</span>` : ''}${pill(TSTATUS, t.status)}</span></button>`).join('')}</div>` : ''}
      ${S.refunds && S.refunds.length ? `<h3 class="hsec">Your refund requests</h3><div class="hplan hrf">${S.refunds.map((r) => `<div><span><b>${money2(r.amount, r.currency)} · ${esc(r.for_what)}</b>
        <small>${esc(r.ref)}${r.period ? ` · ${esc(r.period)}` : ''} · ${ago(r.created_at)}${r.amount_approved != null && r.status !== 'declined' && r.status !== 'submitted' && r.status !== 'reviewing' ? ` · ${money2(r.amount_approved, r.currency)} approved` : ''}${r.decision_reason ? `<br>${esc(r.decision_reason)}` : ''}</small></span>${pill(RSTATUS, r.status)}</div>`).join('')}</div>` : ''}`;
  }
  function helpOff() {
    modal(`<h3>💬 Get help</h3><p>Asking for help from here is on its way. For now, the Help Centre has answers to common questions.</p>
      <div class="mfoot"><button class="btn" id="cl">Close</button><a class="btn p" href="/help.html">Open the Help Centre</a></div>`, (d, close) => { d.querySelector('#cl').onclick = close; });
  }
  // The "Get help" form. ws: the business it's about (none for people without one).
  // pre: { topic, subject, message } to fill in the form (e.g. "Report a phone issue").
  function getHelp(ws = S.team ? S.team.id : null, pre = null) {
    S.helpShown = true;
    if (params.has('help')) { params.delete('help'); history.replaceState(history.state, '', location.pathname + (params.toString() ? '?' + params : '')); }
    if (S.tickets === null) return helpOff();
    const chat = !!(pre && pre.chat);
    modal(`<h3>${chat ? '🟢 Chat with Riyeser Support' : '💬 Get help'}</h3><p>${chat ? 'Tell us what\'s going on. Your chat opens straight away, and Riyeser Support answers there (and by email if you\'ve left).' : 'Tell us what\'s going on and we\'ll get back to you by email and here on your Riyeser home page.'}</p>
      <form id="ghf"><label class="f"><span>What's it about?</span><select name="topic">${TOPICS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="f"><span>Subject</span><input name="subject" maxlength="150" required placeholder="e.g. The receipt printer stopped working"></label>
      <label class="f"><span>Message</span><textarea name="message" rows="5" maxlength="5000" required placeholder="What happened, and what were you trying to do?"></textarea></label>
      <div id="gherr"></div><div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">Send</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      if (pre) { const g = d.querySelector('#ghf'); if (pre.topic) g.topic.value = pre.topic; if (pre.subject) g.subject.value = pre.subject; if (pre.message) { g.message.value = pre.message; g.message.focus(); g.message.setSelectionRange(g.message.value.length, g.message.value.length); } }
      d.querySelector('#ghf').onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); const btn = e.target.querySelector('.btn.p'); btn.disabled = true;
        try { const r = await api.openTicket(ws, String(f.get('topic')), String(f.get('subject')).trim(), String(f.get('message')).trim());
          if (chat) { close(); S.tickets = await api.myTickets().catch(() => S.tickets); return openTicket(r.id); }
          d.querySelector('.mcard').innerHTML = `<h3>✅ Thanks, we've got it</h3><p>Your request number is <b class="code">${esc(r.ref)}</b>. We'll reply by email and here on your Riyeser home page.</p>
            <div class="mfoot"><button class="btn p" id="ok">Done</button></div>`;
          d.querySelector('#ok').onclick = () => { close(); if (S.team && S.home) renderHome(); };
        } catch (err) { btn.disabled = false; d.querySelector('#gherr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; } };
    });
  }
  // One help request: the conversation, what's happening in plain words, and Reply / Still having an issue / Confirm fixed.
  // After Confirm fixed: an optional rating ("How did we do?"). Older databases (no who_acts yet) just get Reply.
  async function openTicket(id, after = '') {
    let t; try { t = await api.ticket(id); } catch (err) { modal(`<h3>Help request</h3><div class="err">${esc(plainError(err))}</div><div class="mfoot"><button class="btn" id="cl">Close</button></div>`, (d, close) => { d.querySelector('#cl').onclick = close; }); return; }
    const fresh = 'who_acts' in t; const done = t.status === 'done';
    const stars = (n) => `<span class="stars" aria-label="${n} out of 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
    const rate = fresh && done && !t.rating;
    modal(`<h3>${esc(t.subject)}</h3><p class="small">${t.from_riyeser ? '<span class="pl riy">Message from Riyeser</span> ' : ''}${esc(t.ref)}${t.product ? ` · ${esc(PRODUCT_NAMES[t.product] || t.product)}` : ''} · ${pill(TSTATUS, t.status)}${t.diag_ref ? ` · Diagnostic reference <b>${esc(t.diag_ref)}</b>` : ''}</p>
      ${fresh ? `<p class="tsays${done ? ' ok' : ''}" id="tsays">${esc(TSAYS[t.status] || '')}${t.next_update_due && !done ? ` <b>We'll update you by ${esc(byWhen(t.next_update_due))}.</b>` : ''}</p>` : ''}
      ${after ? `<div class="okmsg">${esc(after)}</div>` : ''}
      <div class="tconv">${(t.messages || []).map((m) => `<div class="tmsg${m.staff ? ' staff' : ' me'}"><small>${esc(m.staff ? 'Riyeser Support' : m.from || 'You')} · ${ago(m.at)}</small><div>${esc(m.body).replace(/\n/g, '<br>')}</div></div>`).join('')}</div>
      ${rate ? `<form id="rtf" class="rate"><b>How did we do?</b> <small class="muted">(optional)</small><div class="starpick" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="stars" value="${n}"><span title="${n} out of 5">★</span></label>`).join('')}</div>
          <label class="f"><span>Anything to add? <small class="muted">(optional)</small></span><textarea name="comment" rows="2" maxlength="1000"></textarea></label>
          <div id="rterr"></div><div class="mfoot"><button type="button" class="btn" id="rtskip">No thanks</button><button class="btn p">Send rating</button></div></form>`
        : fresh && t.rating ? `<p class="small">You rated this ${stars(t.rating)}. Thank you!</p>` : ''}
      ${done && !fresh ? '<p class="small">This request is marked done. If you still need help, reply and we\'ll pick it up again.</p>' : ''}
      <form id="trf"><label class="f"><span>${done && fresh ? 'Still not right? Tell us what\'s happening' : 'Your reply'}</span><textarea name="message" rows="3" maxlength="5000"></textarea></label>
      <div id="trerr"></div><div class="mfoot tacts"><button type="button" class="btn" id="cl">Close</button>
        ${fresh ? `<button type="button" class="btn" id="tstill">Still having an issue</button>${done ? '' : '<button type="button" class="btn ok" id="tfixed">✓ Confirm fixed</button>'}` : ''}
        ${done && fresh ? '' : '<button class="btn p" id="treply">Reply</button>'}</div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = () => { close(); if (S.home) renderHome(); };
      const conv = d.querySelector('.tconv'); conv.scrollTop = conv.scrollHeight;
      if (window.RiyeserSupportChat) RiyeserSupportChat.start(d, { api, id, status: t.status, ago, last: Math.max(0, ...(t.messages || []).map((m) => Number(m.id) || 0)), reopen: () => { close(); openTicket(id); } });
      const msg = () => String(d.querySelector('#trf [name=message]').value).trim();
      const err = (e) => { d.querySelector('#trerr').innerHTML = `<div class="err">${esc(plainError(e))}</div>`; };
      const busy = (on) => d.querySelectorAll('#trf button').forEach((b) => { b.disabled = on; });
      d.querySelector('#trf').onsubmit = async (e) => { e.preventDefault(); if (!msg()) { err(new Error('Write your reply first.')); return; } busy(true);
        try { await api.replyTicket(id, msg()); close(); openTicket(id, 'Reply sent. We\'ll get back to you here.'); } catch (x) { busy(false); err(x); } };
      const still = d.querySelector('#tstill'); if (still) still.onclick = async () => { busy(true);
        try { await api.stillIssue(id, msg()); close(); openTicket(id, 'Thanks. It\'s back with Riyeser Support and we\'ll reply here.'); } catch (x) { busy(false); err(x); } };
      const fixed = d.querySelector('#tfixed'); if (fixed) fixed.onclick = async () => { busy(true);
        try { await api.confirmFixed(id); close(); openTicket(id, 'Great, it\'s marked resolved.'); } catch (x) { busy(false); err(x); } };
      const rf = d.querySelector('#rtf');
      if (rf) {
        d.querySelector('#rtskip').onclick = () => { rf.remove(); };
        rf.onsubmit = async (e) => { e.preventDefault(); const f = new FormData(rf); const n = Number(f.get('stars'));
          if (!n) { rf.querySelector('#rterr').innerHTML = '<div class="err">Choose 1 to 5 stars, or press No thanks.</div>'; return; }
          try { await api.rateTicket(id, n, String(f.get('comment') || '').trim()); rf.outerHTML = `<p class="small" id="rated">Thanks for the feedback: ${stars(n)}</p>`; }
          catch (x) { rf.querySelector('#rterr').innerHTML = `<div class="err">${esc(plainError(x))}</div>`; } };
      }
    });
  }
  // Report an issue (the website version of Riyeser Central's): the product, what happened and whether work is blocked.
  // No logs from the website (it can't read your PC). Optionally the DG- reference Riyeser Central showed.
  function reportIssue() {
    S.helpShown = true;
    if (S.tickets === null || !S.team) return getHelp();
    modal(`<h3>🛠 Report an issue</h3><p>Tell us which program and what happened. If Riyeser Central gave you a diagnostic reference (it looks like DG-4821), add it so we can see the technical details.</p>
      <form id="rif"><label class="f"><span>Which program?</span><select name="product" required><option value="">Choose…</option>${PRODUCTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="f"><span>What happened?</span><textarea name="what" rows="4" maxlength="4000" required placeholder="e.g. The payroll export stops at about 90% with &quot;Export timed out&quot;"></textarea></label>
      <fieldset class="f yn"><legend>Is your work blocked?</legend><label><input type="radio" name="blocked" value="yes" required> Yes</label><label><input type="radio" name="blocked" value="no"> No</label></fieldset>
      <div class="rfrow"><label class="f"><span>Version <small class="muted">(optional)</small></span><input name="version" maxlength="40" placeholder="e.g. 2.8.1"></label>
      <label class="f"><span>Error message or code <small class="muted">(optional)</small></span><input name="error" maxlength="300"></label></div>
      <label class="f"><span>Diagnostic reference from Riyeser Central <small class="muted">(optional)</small></span><input name="diag" maxlength="20" placeholder="DG-4821" autocomplete="off"></label>
      <p class="small muted">Please don't include passwords, bank details or customers' details. Your records stay in your business.</p>
      <div id="rierr"></div><div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">Send report</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      d.querySelector('#rif').onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); const v = (k) => String(f.get(k) || '').trim(); const btn = e.target.querySelector('.btn.p');
        const diag = v('diag').toUpperCase(); if (diag && !/^DG-\d+$/.test(diag)) { d.querySelector('#rierr').innerHTML = '<div class="err">That reference doesn\'t look right. It looks like DG-4821.</div>'; return; }
        btn.disabled = true;
        try { const r = await api.reportIssue(S.team.id, { source: 'web', product: v('product'), what_happened: v('what'), blocked: v('blocked') === 'yes', product_version: v('version') || null,
            error_text: v('error') || null, diag_ref: diag || null, reported_at: new Date().toISOString() });
          d.querySelector('.mcard').innerHTML = `<h3>✅ Thanks — your request number is ${esc(r.ref)}.</h3><p>Reference <b class="code">${esc(r.diag_ref || '')}</b>. We'll reply by email and here on your Riyeser home page.</p>
            <div class="mfoot"><button class="btn" id="ok">Done</button><button class="btn p" id="see">Open it</button></div>`;
          S.tickets = await api.myTickets().catch(() => S.tickets);
          d.querySelector('#ok').onclick = () => { close(); if (S.team && S.home) renderHome(); };
          d.querySelector('#see').onclick = () => { close(); openTicket(r.id); };
        } catch (err) { btn.disabled = false; d.querySelector('#rierr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; } };
    });
  }
  // The owner only: ask for a refund. It also opens a billing help request, where the conversation happens.
  function requestRefund(pre = null) {
    modal(`<h3>↩️ Request a refund</h3><p>Tell us what it's for and why. We'll look at it within 2 business days and let you know by email.</p>
      <form id="rff"><label class="f"><span>What's it for?</span><select name="for_what">${REFUND_FOR.map((x) => `<option>${x}</option>`).join('')}</select></label>
      <div class="rfrow"><label class="f"><span>Which period? <small class="opt">(e.g. November 2026)</small></span><input name="period" maxlength="80"></label>
      <label class="f"><span>Invoice or receipt number <small class="opt">(optional)</small></span><input name="invoice_ref" maxlength="80"></label></div>
      <div class="rfrow"><label class="f"><span>Amount</span><input name="amount" type="number" min="0.01" step="0.01" required inputmode="decimal"></label>
      <label class="f"><span>Currency</span><select name="currency"><option selected>USD</option></select></label></div>
      <label class="f"><span>Why?</span><select name="reason_category">${REFUND_WHY.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="f"><span>Tell us a bit more</span><textarea name="explanation" rows="3" maxlength="2000" placeholder="What happened?"></textarea></label>
      <div id="rferr"></div><div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">Send request</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      if (pre) { const g = d.querySelector('#rff'); ['invoice_ref', 'amount', 'period'].forEach((k) => { if (pre[k] != null && g[k]) g[k].value = pre[k]; }); }   // from a payment's Request refund (portal)
      d.querySelector('#rff').onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); const v = (k) => String(f.get(k) || '').trim();
        try { const r = await api.requestRefund(S.team.id, { for_what: v('for_what'), period: v('period'), invoice_ref: v('invoice_ref'), amount: Number(v('amount')),
            currency: v('currency'), reason_category: v('reason_category'), explanation: v('explanation') });
          d.querySelector('.mcard').innerHTML = `<h3>✅ Thanks, we've got your request</h3><p>Your refund request number is <b class="code">${esc(r.ref)}</b>. We'll look at it within 2 business days and let you know by email.</p>
            <div class="mfoot"><button class="btn p" id="ok">Done</button></div>`;
          d.querySelector('#ok').onclick = () => { close(); renderHome(); };
        } catch (err) { d.querySelector('#rferr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; } };
    });
  }
  // A business that Riyeser has closed (or suspended): a plain message at log-in.
  function closedScreen(b) {
    $app.className = 'acct'; document.title = 'Riyeser'; tabIcon(false);
    $app.innerHTML = `<div class="gate"><div class="gcard"><div class="glogo">${wordmark()}</div>
      <h1>${esc(b.name)}</h1><p>This business is closed. Contact Riyeser support.</p>
      <button class="btn p w" id="gh">💬 Contact Riyeser support</button>
      <div class="alt"><button class="linkbtn" id="so">Log out</button></div></div></div>`;
    $app.querySelector('#gh').onclick = async () => { if (S.tickets === undefined) S.tickets = await api.myTickets().catch(() => null); getHelp(b.id); };
    $app.querySelector('#so').onclick = async () => { await api.signOut(); gate(); };
  }

  // The browser tab shows Riyeser's logo on the account screens, and Riyeser Link Chat's icon once inside chat.
  function tabIcon(team) {
    Theme.scope(team ? 'link' : 'acct');
    const l = document.getElementById('favicon'); if (!l) return;
    l.type = 'image/svg+xml'; l.href = team ? 'icon.svg' : '/assets/favicon.svg';
  }
  // ================================================================== the Riyeser Link Chat workspace (phase 1)
  // Concept A: a slim top bar (business, search, Calls, People, your status, you) · one list (channels and people together)
  // · the chat or a view (Calls, People, My phone and devices, Settings, Management) · details (ⓘ) only when asked for.
  // On a phone, one screen at a time, with Chats · Calls · People · Settings along the bottom.
  const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[n] || ''}</svg>`;
  const IC = {
    print: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M7 14h10v6H7z"/>', download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>', chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>', users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><path d="M16 4.5a3 3 0 0 1 0 6M18 14c2 .8 3 2.8 3 6"/>',
    hash: '<path d="M9 3 7 21M17 3l-2 18M4 8h17M3 16h17"/>', desk: '<rect x="3" y="9" width="18" height="11" rx="2"/><path d="M6 9c0-3 2.5-5 6-5s6 2 6 5"/><path d="M7 13h4M7 16h4M15 13h2M15 16h2"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    more: '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>', clip: '<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>', send: '<path d="M4 12 20 4l-6 16-3-7z"/><path d="m11 13 9-9"/>',
    pin: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', plus: '<path d="M12 5v14M5 12h14"/>', down: '<path d="m6 9 6 6 6-6"/>', back: '<path d="m15 5-7 7 7 7"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    micoff: '<path d="m3 3 18 18M9 9v2a3 3 0 0 0 5 2.2M15 10V6a3 3 0 0 0-5.8-1"/><path d="M5 11a7 7 0 0 0 11 5.7M19 11a7 7 0 0 1-.5 2.5M12 18v3"/>',
    pause: '<path d="M8 5v14M16 5v14"/>', speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
    hang: '<path d="M3 15c5-5 13-5 18 0l-2.5 2.5-3.5-1.5v-2.5a10 10 0 0 0-6 0V16L5.5 17.5z"/>', xfer: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>', conf: '<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><path d="M2 20c0-3 2.5-5 6-5s6 2 6 5M14 15.3c.6-.2 1.3-.3 2-.3 3.5 0 6 2 6 5"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', chart: '<path d="M5 20V10M12 20V4M19 20v-7"/>', file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
    dl: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', cam: '<path d="M4 7h3l2-2h6l2 2h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>', grid: '<path d="M5 5h2v2H5zM11 5h2v2h-2zM17 5h2v2h-2zM5 11h2v2H5zM11 11h2v2h-2zM17 11h2v2h-2zM5 17h2v2H5zM11 17h2v2h-2zM17 17h2v2h-2z"/>',
    vm: '<circle cx="6.5" cy="12" r="3.5"/><circle cx="17.5" cy="12" r="3.5"/><path d="M6.5 15.5h11"/>', card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', shield: '<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/>', building: '<path d="M4 21V5l8-2v18M12 9h8v12M7 8h2M7 12h2M7 16h2M15 13h2M15 17h2"/>',
    branch: '<circle cx="6" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="9" r="2"/><path d="M6 8v8M18 11c0 4-6 3-12 5"/>', out: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7"/>', palette: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-2 0-3 2-1 3-1a4 4 0 0 0 4-4c0-4.5-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
    navshut: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M16 10l-2 2 2 2"/>', navopen: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M14 10l2 2-2 2"/>',
    panelr: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    note: '<path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h8M8 17h5"/>', archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
    mute: '<path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l2 2H8"/><path d="M10 20a2 2 0 0 0 4 0M3 3l18 18"/>', leave: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
    in: '<path d="M18 6 6 18M6 9v9h9"/>', outc: '<path d="M6 18 18 6M9 6h9v9"/>', missed: '<path d="M18 6 6 18M6 9v9h9"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  };
  const personOf = (uid) => S.people.find((p) => p.user_id === uid) || null;

  // ---- in-page yes/no boxes and messages (never the browser's own pop-ups: they can stop typing in the Windows app)
  function ask(text, { yes = 'OK', no = 'Cancel', danger = false, title = '' } = {}) {
    return new Promise((resolve) => {
      modal(`${title ? `<h3>${esc(title)}</h3>` : ''}<p class="askp">${esc(text)}</p><div class="mfoot"><button class="btn" id="askno">${esc(no)}</button><button class="btn p${danger ? ' danger' : ''}" id="askyes">${esc(yes)}</button></div>`, (d, close) => {
        const done = (v) => { close(); resolve(v); };
        d.querySelector('#askno').onclick = () => done(false); d.querySelector('#askyes').onclick = () => done(true);
        d.onclick = (e) => { if (e.target === d) done(false); }; d.querySelector('#askyes').focus();
      });
    });
  }
  const tell = (text, cls = 'bad') => phMsg(esc(text), cls);

  // ---- your status: Available, Busy / Do not disturb, At lunch, Away, Unavailable (you choose, optionally "until" a time).

  // ---- Management (owners and admins): locked. Opening it asks for a fresh code from the authenticator app (two-step
  // log-in), every time; it locks again after 15 minutes without anything done in it, and when you log out or reload.
  // The database still checks two-step log-in (aal2) for every change, whatever this page shows.
  const Mgmt = (() => {
    const IDLE = 15 * 60000; let last = 0; let fake = null; let timer = null;
    const now = () => fake || Date.now();
    const open = () => !!last && canMgmt() && now() - last < IDLE;
    const inside = () => S.nav === 'manage' || S.nav === 'rings' || S.view === 'phones' || S.view === 'connections' || !!document.querySelector('.modal[data-mgmt]');
    function touch() { if (open() && inside()) last = now(); }
    function lock() {
      const was = !!last; last = 0;
      document.querySelectorAll('.modal[data-mgmt]').forEach((m) => m.remove());
      if (S.view === 'phones' || S.view === 'connections') { clearInterval(S.loTimer); S.view = null; S.cn = null; S.nav = 'manage'; if (S.home) { S.home = false; } render(); }
      else if ((S.nav === 'manage' || S.nav === 'rings') && document.getElementById('lkshell')) renderMain();
      if (was) renderTop();
    }
    function check() { if (last && now() - last >= IDLE) lock(); }
    function begin() { last = now(); fake = null; if (!timer) timer = setInterval(check, 20000); }
    // A fresh code (Supabase Auth MFA: a new challenge and verify). In the demo, the code is 123456.
    async function unlock(code) {
      const c = String(code || '').replace(/\s+/g, '');
      if (!/^\d{6}$/.test(c)) throw new Error('Type the 6 numbers your authenticator app shows.');
      await api.stepUp(c); S.aal = 'aal2'; begin();
    }
    ['pointerdown', 'keydown'].forEach((e) => addEventListener(e, () => { if (last) { check(); touch(); } }, { capture: true, passive: true }));
    return { open, lock, unlock, begin, touch, reset() { last = 0; }, idle: IDLE, tick(at) { fake = at; check(); }, get left() { return last ? Math.max(0, IDLE - (now() - last)) : 0; } };
  })();
  // Opens a Management tool once Management is unlocked (asks for the code first when it isn't).
  function mg(fn) {
    return (...a) => { if (!isAdmin()) return; if (Mgmt.open()) return fn(...a); return unlockBox(() => fn(...a)); };
  }
  async function unlockBox(then) {
    if (S.tsOff) { Mgmt.begin(); renderTop(); if (then) then(); return; }   // two-step is off for customers: no code
    const facs = await api.factors().catch(() => []);
    if (!facs.length) { S.mfaOn = false; if (optionalNoApp()) { Mgmt.begin(); renderTop(); if (then) then(); return; } return security(); }   // no two-step log-in yet: setting it up is the only step (unless the owner made it optional)
    // a trusted browser inside its window: no code (Riyeser's server checks the window)
    if (TS.mine() && (await TS.tryDevice())) { Mgmt.begin(); renderTop(); phMsg(`Unlocked: this ${thisKind()} is trusted.`, 'ok'); if (then) then(); return; }
    if (!S.ts) await tsLoad();
    modal(`<h3>${ic('lock')} Management is locked</h3><p data-ts-say data-app="Type the 6 numbers your authenticator app shows for Riyeser. It locks again after 15 minutes without use." data-backup="Type one of your backup codes. Each one works once." data-email="Type the 6 numbers from the email Riyeser sent you. It locks again after 15 minutes without use.">Type the 6 numbers your authenticator app shows for Riyeser. It locks again after 15 minutes without use.</p>
      <form id="mguf">${codeBoxHtml('mgu')}<p class="ferr" id="mguerr" role="alert" hidden></p>
      <div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p" id="mgugo">Unlock</button></div></form>`, (d, close) => {
      // The owner: nothing may show behind this box. It covers the whole page until the code is typed (Cancel, too,
      // goes back to a page that was already showing; clicking beside it does nothing).
      d.classList.add('mglock'); d.onclick = null;
      d.querySelector('#cl').onclick = close; d.querySelector('#mgucode').focus(); const box = wireCodeBox(d, 'mgu');
      d.querySelector('#mguf').onsubmit = async (e) => { e.preventDefault(); const err = d.querySelector('#mguerr');
        try {
          if (box.mode() === 'app') { await Mgmt.unlock(box.code()); await TS.afterCode(box.trust()); } else { await box.other(); Mgmt.begin(); tsAfterNote(); }
          close(); renderTop(); if (then) then();
        } catch (x) { err.textContent = plainError(x); err.hidden = false; box.focus(); } };
    });
  }

  // ---- Easier two-step log-in (owner, 5 Dec 2026): "Trust this browser", backup codes, an emailed code, the owner's
  // log-in rules and your own Settings → Login and security page. Riyeser's server decides every time (team-chat.sql,
  // "Easier two-step"): a trusted browser only skips the code inside the window the business chose since a real code was
  // last typed on it, and billing, owner level and the log-in rules still need a code from the app.
  const WINDOWS = [[0, 'Every time'], [8, '8 hours'], [24, '1 day'], [168, '7 days']];
  const windowName = (h) => (WINDOWS.find((w) => w[0] === Number(h)) || [0, `${h} hours`])[1];
  const thisKind = () => (/Electron/.test(navigator.userAgent) ? 'PC' : 'browser');
  const TS = (() => {
    const KEY = 'riyeser.twostep.device';   // { [person]: { token, id } }: this browser's trusted-device key (Riyeser keeps only its SHA-256)
    const all = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
    const put = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* private window: not remembered */ } };
    const mine = () => (S.user ? all()[S.user.id] || null : null);
    const forget = () => { const o = all(); if (S.user) delete o[S.user.id]; put(o); };
    const key = () => { const b = new Uint8Array(32); crypto.getRandomValues(b); return [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); };
    function label() {
      const ua = navigator.userAgent;
      const br = /Electron/.test(ua) ? 'Riyeser app' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
      const os = /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
      return `${br}${os ? ` on ${os}` : ''}`;
    }
    // Logged in with the password: does this browser's trust unlock it without a code? (the server checks the window)
    async function tryDevice() {
      const m = mine(); if (!m || !api.tsUseDevice) return false;
      try {
        const r = await api.tsUseDevice(m.token);
        if (r && r.ok) { S.grant = 'device'; S.grantUntil = r.until; return true; }
        if (r && r.why === 'not_trusted') forget();
      } catch { /* an older database: a code, as before */ }
      return false;
    }
    // A real code (or a backup code) was just typed: trust this browser if asked; a trusted one's window starts again.
    async function afterCode(trust) {
      const m = mine(); if (!api.tsTrust || (!trust && !m)) return;
      const token = m ? m.token : key();
      try { const r = await api.tsTrust(token, label()); const o = all(); o[S.user.id] = { token, id: r && r.id }; put(o); }
      catch { if (m) forget(); }
    }
    return { mine, forget, tryDevice, afterCode, label };
  })();
  const twoOk = () => !!S.tsOff || S.aal === 'aal2' || !!S.grant;   // S.tsOff: two-step is off for customers (7 Dec 2026)
  // the owner made two-step optional for admins and this person hasn't turned it on: Management opens with the password
  const optionalNoApp = () => !!S.tsOff || !!S.tsPolicy && S.tsPolicy.admins_required === false && S.mfaOn === false;
  async function tsLoad() { if (!api.tsStatus) return null; try { const r = await api.tsStatus(); S.ts = r && typeof r === 'object' && !Array.isArray(r) ? r : null; } catch { S.ts = null; } return S.ts; }
  async function tsPolicyLoad() { if (!api.tsPolicyGet || !S.team) return null; try { const r = await api.tsPolicyGet(S.team.id); S.tsPolicy = r && typeof r === 'object' && !Array.isArray(r) ? r : null; } catch { S.tsPolicy = null; } return S.tsPolicy; }

  // The code box: the app's 6 numbers, "Trust this browser for 30 days" (unless the business wants a code every time),
  // "Use a backup code" and, once email sending is set up and the business allows it, "Email me a code".
  function codeBoxHtml(p, { trust = true, intro = '' } = {}) {
    const st = S.ts || {}; const w = Number(((st.rules || {}).window_hours) ?? 8); const hasApi = !!api.tsUseBackup && !!S.ts;   // an older database: just the app's code
    return `<div class="ts-box" data-ts="${p}" data-mode="app">${intro}
      <label class="f ts-app"><span>Code from your authenticator app</span><input name="code" id="${p}code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" class="dpn" aria-label="6-number code"></label>
      <label class="f ts-bk" hidden><span>Backup code</span><input name="backup" id="${p}backup" autocomplete="off" spellcheck="false" autocapitalize="none" maxlength="12" class="dpn ts-bkin" placeholder="xxxxx-xxxxx" aria-label="Backup code"><small class="fhint">One of the 10 codes you saved when you turned two-step log-in on. Each works once.</small></label>
      <div class="ts-em" hidden><p class="ts-emnote" id="${p}emnote" role="status"></p><label class="f"><span>Code from the email</span><input name="ecode" id="${p}ecode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" class="dpn" aria-label="6-number code from the email"></label></div>
      ${trust && hasApi && w > 0 ? `<label class="ts-trust"><input type="checkbox" name="trust" id="${p}trust"><span><b>Trust this ${thisKind()} for 30 days</b><small>No code here for ${esc(windowName(w))} after each code you type. Only on a ${thisKind()} that's yours.</small></span></label>` : ''}
      ${hasApi ? `<div class="ts-alts"><button type="button" class="linkbtn" data-ts-mode="backup">Use a backup code</button>${st.email_available ? '<button type="button" class="linkbtn" data-ts-mode="email">Can’t use your app? Email me a code</button>' : ''}<button type="button" class="linkbtn" data-ts-mode="app" hidden>Use my authenticator app</button></div>` : ''}
      ${DEMO ? '<p class="muted small mghint">Demo: the app code is <b>123456</b>, a backup code is <b>demo2-codes</b>, the emailed code is <b>246810</b>.</p>' : ''}</div>`;
  }
  function wireCodeBox(root, p) {
    const box = root.querySelector(`[data-ts="${p}"]`); if (!box) return null;
    const q = (s) => box.querySelector(s);
    const show = (mode) => {
      box.dataset.mode = mode; q('.ts-app').hidden = mode !== 'app'; q('.ts-bk').hidden = mode !== 'backup'; q('.ts-em').hidden = mode !== 'email';
      const t = q('.ts-trust'); if (t) t.hidden = mode === 'email';   // an emailed code never makes a device trusted
      box.querySelectorAll('[data-ts-mode]').forEach((b) => { b.hidden = b.dataset.tsMode === mode; });
      const f = q(mode === 'app' ? `#${p}code` : mode === 'backup' ? `#${p}backup` : `#${p}ecode`); if (f && !narrow()) f.focus();
      const say = (box.closest('form, .mcard') || root).querySelector('[data-ts-say]'); if (say && say.dataset[mode]) say.textContent = say.dataset[mode];
    };
    box.querySelectorAll('[data-ts-mode]').forEach((b) => b.onclick = () => { show(b.dataset.tsMode); if (b.dataset.tsMode === 'email') sendEmailCode(box, p); });
    return {
      mode: () => box.dataset.mode, trust: () => !!(q(`#${p}trust`) || {}).checked, code: () => String(q(`#${p}code`).value || '').replace(/\s+/g, ''),
      focus: () => { const f = q(box.dataset.mode === 'app' ? `#${p}code` : box.dataset.mode === 'backup' ? `#${p}backup` : `#${p}ecode`); if (f) f.select(); },
      // a backup code or an emailed code (the app's code is checked by the caller, its own way). Returns how it was unlocked.
      async other() {
        if (box.dataset.mode === 'backup') {
          const r = await api.tsUseBackup(q(`#${p}backup`).value);
          if (!r || !r.ok) throw new Error((r && r.error) || 'That backup code isn’t right.');
          S.grant = 'backup'; S.grantUntil = r.until; await TS.afterCode(!!(q(`#${p}trust`) || {}).checked);
          S.afterNote = `Backup code used. ${r.left === 1 ? '1 backup code is' : `${r.left} backup codes are`} left.${r.left <= 3 ? ' Make new ones in Settings → Login and security.' : ''}`;
          return 'backup';
        }
        const r = await api.tsEmailVerify(q(`#${p}ecode`).value);
        if (!r || !r.ok) throw new Error((r && r.error) || 'That code isn’t right.');
        S.grant = 'email'; S.grantUntil = r.until; return 'email';
      },
    };
  }
  async function sendEmailCode(box, p) {
    const n = box.querySelector(`#${p}emnote`); n.textContent = 'Sending a code to your email…';
    try { const r = await api.tsEmailSend(); n.innerHTML = `We’ve emailed a code to <b>${esc(r.to || 'your email')}</b>. It works for 10 minutes. Not there? Check the junk folder. <button type="button" class="linkbtn" data-ts-resend>Send another</button>`; }
    catch (e) { n.innerHTML = `<span class="ts-bad">${esc(plainError(e))}</span> <button type="button" class="linkbtn" data-ts-resend>Try again</button>`; }
    const rs = n.querySelector('[data-ts-resend]'); if (rs) rs.onclick = () => sendEmailCode(box, p);
  }
  // Show S.afterNote (e.g. "Backup code used. 7 left.") once the page is up.
  function tsAfterNote() { if (S.afterNote) { phMsg(esc(S.afterNote), S.afterNote.includes('Make new ones') ? 'warn' : 'ok'); S.afterNote = null; } }

  // Something that needs a fresh code from the app (new backup codes, turning two-step off, the log-in rules): ask for it, then go on.
  function freshCode(why, then, { appOnly = false } = {}) {
    modal(`<h3>${ic('shield')} Type a code first</h3><p>${esc(why)}</p><form id="fcf">${codeBoxHtml('fc', { trust: false })}<p class="ferr" id="fcerr" role="alert" hidden></p>
      <div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">Continue</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close; const box = wireCodeBox(d, 'fc');
      d.querySelectorAll(appOnly ? '[data-ts-mode="email"], [data-ts-mode="backup"]' : '[data-ts-mode="email"]').forEach((b) => b.remove());   // an emailed code isn't enough for these (nor a backup code for the rules)
      if (!narrow()) d.querySelector('#fccode').focus();
      d.querySelector('#fcf').onsubmit = async (e) => { e.preventDefault(); const err = d.querySelector('#fcerr');
        try {
          if (box.mode() === 'app') { if (!/^\d{6}$/.test(box.code())) throw new Error('Type the 6 numbers your authenticator app shows.'); await api.stepUp(box.code()); S.aal = 'aal2'; await TS.afterCode(false); }
          else await box.other();
          close(); await then();
        } catch (x) { err.textContent = plainError(x); err.hidden = false; box.focus(); } };
    });
  }
  const needsFresh = (e) => /Type a code from your authenticator app|type a code from your authenticator app/.test(String((e && e.message) || e));

  // ---- backup codes: shown once, to print or download
  function showBackupCodes(codes, { fresh = false } = {}) {
    const txt = `Riyeser backup codes for ${S.user.email || 'your account'}\nMade ${new Date().toLocaleString('en-AU')}\n\nEach code works once, when you can't use your authenticator app.\nKeep them somewhere safe, away from your phone.\n\n${codes.map((c, i) => `${String(i + 1).padStart(2, ' ')}. ${c}`).join('\n')}\n`;
    modal(`<h3>${ic('shield')} Your backup codes</h3>
      <p>${fresh ? 'Two-step log-in is on. ' : ''}If you lose your phone, each of these codes lets you log in <b>once</b>. Print them or save them somewhere safe, away from your phone. <b>This is the only time Riyeser shows them.</b></p>
      <ol class="ts-codes" id="tscodes">${codes.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ol>
      <div class="ts-codebtns"><button class="btn" id="tsprint">${ic('print')} Print</button><button class="btn" id="tsdl">${ic('download')} Download</button><button class="btn" id="tscopy">Copy</button></div>
      <p class="muted small">New codes replace these. Settings → Login and security shows how many are left.</p>
      <div class="mfoot"><button class="btn p" id="cl">I’ve saved them</button></div>`, (d, close) => {
      d.querySelector('#cl').onclick = close; d.onclick = null;   // not closed by a stray click: they're shown once
      d.querySelector('#tsdl').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = 'riyeser-backup-codes.txt'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
      d.querySelector('#tscopy').onclick = async () => { try { await navigator.clipboard.writeText(txt); phMsg('Backup codes copied.', 'ok'); } catch { /* select them instead */ } };
      d.querySelector('#tsprint').onclick = () => {
        const w = window.open('', '_blank', 'width=640,height=720'); if (!w) return tell('Allow pop-ups to print, or use Download.');
        w.document.write(`<!doctype html><title>Riyeser backup codes</title><style>body{font:15px/1.5 Segoe UI,Arial,sans-serif;margin:32px;color:#111}h1{font-size:20px}ol{columns:2;font:16px/2 Consolas,monospace}small{color:#555}</style><h1>Riyeser backup codes</h1><p>${esc(S.user.email || '')}<br><small>Made ${esc(new Date().toLocaleString('en-AU'))}. Each code works once.</small></p><ol>${codes.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>`);
        w.document.close(); w.focus(); w.print(); };
    });
  }
  async function newBackupCodes(fresh = false) {
    const go = async () => { const r = await api.tsBackupNew(); showBackupCodes(r.codes || [], { fresh }); await tsLoad(); if (S.nav === 'signin') renderMain(); };
    try { await go(); } catch (e) { if (needsFresh(e)) freshCode('New backup codes replace the old ones. Type a code from your authenticator app (or a backup code) first.', () => go().catch((x) => tell(plainError(x)))); else tell(plainError(e)); }
  }

  // ---- Settings → Login and security: methods, trusted devices, backup codes left, turning it off, help
  const TS_EV = { device_trusted: 'Trusted a device', device_removed: 'Removed a trusted device', device_used: 'Logged in on a trusted device', backup_made: 'Made new backup codes',
    backup_used: 'Used a backup code', email_sent: 'An email code was sent', email_used: 'Logged in with an emailed code', two_step_off: 'Turned two-step log-in off', wrong_code: 'A wrong code was typed' };
  const when = (t) => (t ? new Date(t).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  function signinHtml() {
    const st = S.ts; const on = !!(st ? st.app : S.mfaOn); const mine = TS.mine();
    if (!st) return `<div class="lk-set">${card('Two-step log-in', `${setRow('shield', 'Two-step log-in', twoOk() ? 'On: logging in needs a code from your authenticator app.' : 'Off. Turn it on so a stolen password isn\'t enough.', `<button class="btn sm" id="ts-manage">${twoOk() ? 'Manage' : 'Turn on'}</button>`)}
      ${setRow('lock', 'Password', '', '<button class="btn sm" id="ts-pw">Change</button>')}`)}<p class="muted small">Reading your log-in settings…</p></div>`;
    const r = st.rules || {}; const w = Number(r.window_hours ?? 8); const left = (st.backup || {}).left || 0; const devs = st.devices || [];
    const viaTxt = { device: `this ${thisKind()} is trusted${st.until ? `, until ${when(st.until)}` : ''}`, backup: 'a backup code', email: 'an emailed code' }[st.via] || (st.aal === 'aal2' ? 'your authenticator app' : 'your password only');
    const tick = (ok, t, sub, right = '') => `<div class="ts-m"><span class="ts-mi ${ok ? 'on' : ''}">${ic(ok ? 'check' : 'x')}</span><span><b>${t}</b><small>${sub}</small></span>${right}</div>`;
    const emailSub = st.email_available ? 'If you can’t use your app, Riyeser can email you a code. Your business’s owner and admins are told each time.'
      : !r.email_codes ? 'Your business has turned email codes off.' : 'Not available yet: Riyeser hasn’t switched on instant email sending.';
    return `<div class="lk-set ts-page">
      ${card('Two-step log-in', `<div class="ts-head"><span class="ts-badge ${on ? 'on' : 'off'}">${ic('shield')}${on ? 'On' : 'Off'}</span>
          <p>${on ? 'Logging in needs your password <b>and</b> something only you have. That stops someone who learns your password.' : 'Only your password protects your account. Turn two-step log-in on so a stolen password isn’t enough.'}</p></div>
        ${on ? `<div class="ts-ms">${tick(true, 'Authenticator app', 'Microsoft Authenticator, Google Authenticator or similar on your phone. Your main way in.')}
          ${tick(left > 0, `Backup codes: ${left} of 10 left`, left ? `For when your phone isn’t to hand. Made ${when((st.backup || {}).made_at)}.` : 'None yet. Make some now, in case you lose your phone.', `<button class="btn sm" id="ts-bk">${left ? 'Make new codes' : 'Make codes'}</button>`)}
          ${tick(!!st.email_available, 'Email code', emailSub)}</div>
          <p class="ts-now">${ic('info')}<span>This log-in was unlocked with ${esc(viaTxt)}.</span></p>` : ''}
        <div class="ts-foot">${on ? (st.can_turn_off ? '<button class="btn" id="ts-off">Turn off two-step log-in</button>' : `<span class="ts-req">${ic('lock')}Your business needs two-step log-in for owners and admins, so it stays on.</span>`) : '<button class="btn p" id="ts-on">Turn on (2 minutes)</button>'}
          <button class="btn" id="ts-pw">${ic('lock')} Change password</button></div>`, '', 'ts-main')}
      ${on ? card('Trusted devices', `<p class="ts-p">${w > 0 ? `A trusted ${thisKind()} doesn’t ask for a code for <b>${esc(windowName(w))}</b> after each code you type there (your business’s choice). Trust lasts 30 days. Remove any you don’t use or don’t recognise.` : 'Your business asks for a code every time, so trusted devices don’t skip the code at the moment.'}</p>
        ${devs.length ? `<ul class="ts-devs" role="list">${devs.map((d) => `<li class="ts-dev"><span class="ts-di">${ic('monitor')}</span><span class="ts-dt"><b>${esc(d.label)}${mine && mine.id === d.id ? ` <span class="ts-this">This ${thisKind()}</span>` : ''}</b>
            <small>Trusted until ${esc(when(d.expires_at))}${d.last_used_at ? ` · last used ${esc(Date.now() - Date.parse(d.last_used_at) < 864e5 ? ago(d.last_used_at) : when(d.last_used_at))}` : ''}</small></span><button class="btn sm" data-ts-rm="${esc(d.id)}" aria-label="Remove ${esc(d.label)}">Remove</button></li>`).join('')}</ul>
          ${devs.length > 1 ? '<div class="ts-foot"><button class="btn sm" id="ts-rmall">Remove all</button></div>' : ''}`
        : `<div class="empty"><b>No trusted devices</b>Tick “Trust this ${thisKind()} for 30 days” when you type a code.</div>`}`, '', 'ts-devices') : ''}
      ${on && (st.recent || []).length ? card('Recent activity', `<ul class="ts-act" role="list">${st.recent.slice(0, 8).map((e) => `<li><span>${esc(TS_EV[e.kind] || e.kind)}${e.kind === 'backup_used' && e.detail && e.detail.left != null ? ` (${e.detail.left} left)` : ''}</span><time>${esc(when(e.at))}</time></li>`).join('')}</ul>`) : ''}
      ${card('Help', `<ul class="ts-help">
        <li><b>Lost your phone?</b> Log in with a backup code, then turn two-step log-in off and on again with your new phone. No backup codes? Ask your business’s owner or Riyeser Support to reset it.</li>
        <li><b>New phone?</b> Turn two-step log-in off and on again, and scan the new QR code with the new phone.</li>
        <li><b>Shared or public computer?</b> Don’t tick “Trust this ${thisKind()}”, and log out when you finish.</li>
        <li><b>Email code arrived you didn’t ask for?</b> Someone may know your password. Change it now and tell your business’s owner.</li></ul>`)}
    </div>`;
  }
  function wireSignin(el) {
    const on = (id, fn) => { const b = el.querySelector(id); if (b) b.onclick = fn; };
    on('#ts-manage', security); on('#ts-on', security); on('#ts-pw', changePassword); on('#ts-bk', () => newBackupCodes(false));
    on('#ts-off', async () => {
      if (!(await ask('Without it, your password alone gets into your account. Your backup codes and trusted devices stop working too.', { title: 'Turn off two-step log-in?', yes: 'Turn it off', danger: true }))) return;
      const go = async () => { await api.tsOff(); S.aal = 'aal1'; S.mfaOn = false; S.grant = null; TS.forget(); Mgmt.lock(); await tsLoad(); renderSide(); renderMain(); phMsg('Two-step log-in is off.', 'ok'); };
      try { await go(); } catch (e) { if (needsFresh(e)) freshCode('To turn two-step log-in off, type a code from your authenticator app (or a backup code) first.', () => go().catch((x) => tell(plainError(x)))); else tell(plainError(e)); }
    });
    const rm = async (id) => { try { await api.tsDeviceRemove(id); const m = TS.mine(); if (!id || (m && m.id === id)) TS.forget(); await tsLoad(); renderMain(); phMsg(id ? 'Removed. It asks for a code next time.' : 'Removed. Every device asks for a code next time.', 'ok'); } catch (e) { tell(plainError(e)); } };
    el.querySelectorAll('[data-ts-rm]').forEach((b) => b.onclick = () => rm(b.dataset.tsRm));
    on('#ts-rmall', async () => { if (await ask('Every trusted device asks for a code next time, this one too.', { title: 'Remove all trusted devices?', yes: 'Remove all' })) rm(null); });
    if (!S.ts || Date.now() - (S.tsAt || 0) > 30000) { S.tsAt = Date.now(); tsLoad().then(() => { if (S.nav === 'signin' && document.getElementById('mview')) renderMain(); }); }
  }

  // ---- your look: Dark (navy/purple, the default), Light, or Match my computer, and an accent colour.
  // Kept with your account (riyeser_prefs), and in this browser so it shows straight away. Log-in and Riyeser home stay Riyeser blue.
  const ACCENTS = [['purple', 'Purple (Riyeser Link Chat)', '#7c3aed'], ['blue', 'Blue', '#2563eb'], ['teal', 'Teal', '#0f766e'], ['green', 'Green', '#15803d'], ['orange', 'Orange', '#c2410c'], ['pink', 'Pink', '#be185d']];
  const THEMES = [['dark', 'Dark', 'Navy and purple. Easy on the eyes.'], ['light', 'Light', 'Bright and clear, like Riyeser Link Chat has always been.'], ['system', 'Match my computer', 'Dark or light, the same as Windows or your phone.']];
  const Theme = (() => {
    const KEY = 'riyeser.link.look'; let pref = { theme: 'dark', accent: 'purple' }; let scope = 'acct';
    try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v) pref = { ...pref, ...v }; } catch { /* private mode */ }
    const mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
    const resolved = () => (pref.theme === 'system' ? (mq && mq.matches ? 'dark' : 'light') : pref.theme === 'light' ? 'light' : 'dark');
    function apply() {
      const h = document.documentElement; const link = scope === 'link';
      h.dataset.theme = link ? resolved() : 'light'; h.dataset.scope = link ? 'link' : 'acct';
      if (link) h.dataset.accent = ACCENTS.some((a) => a[0] === pref.accent) ? pref.accent : 'purple'; else delete h.dataset.accent;
      const m = document.querySelector('meta[name=color-scheme]'); if (m) m.content = h.dataset.theme;
    }
    if (mq) (mq.addEventListener ? mq.addEventListener('change', apply) : mq.addListener(apply));
    function keep() { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch { /* private mode */ } }
    function set(p, save = true) {
      pref = { ...pref, ...p }; keep(); apply();
      if (save && S.user) api.savePrefs({ theme: pref.theme, accent: pref.accent }).then((u) => { if (u && u.user_metadata) S.user.user_metadata = u.user_metadata; }).catch(() => {});
    }
    function fromAccount(user) { const p = ((user && user.user_metadata) || {}).riyeser_prefs; if (p && typeof p === 'object') { pref = { ...pref, ...(p.theme ? { theme: p.theme } : {}), ...(p.accent ? { accent: p.accent } : {}) }; keep(); apply(); } }
    return { set, fromAccount, get: () => ({ ...pref }), resolved, scope(s) { scope = s; apply(); } };
  })();
  function appearance() {
    const p = Theme.get();
    const prev = (t) => `<span class="tprev tp-${t}" aria-hidden="true"><i class="tp-n"></i><i class="tp-l"><b></b><b></b><b></b></i><i class="tp-m"><b></b><b></b><b class="tp-a"></b></i></span>`;
    modal(`<h3>${ic('palette')} Appearance</h3><p>Choose how Riyeser Link Chat looks for you. It follows you to every PC and phone you log in on.</p>
      <div class="tpick" role="radiogroup" aria-label="Theme">${THEMES.map(([k, n, d]) => `<label class="tcard"><input type="radio" name="theme" value="${k}"${p.theme === k ? ' checked' : ''}>
        ${k === 'system' ? `<span class="tprev tp-split" aria-hidden="true">${prev('dark')}${prev('light')}</span>` : prev(k)}<b>${n}</b><small>${d}</small></label>`).join('')}</div>
      <h4 class="ahh">Accent colour</h4><div class="apick" role="radiogroup" aria-label="Accent colour">${ACCENTS.map(([k, n, c]) => `<label class="acc" title="${esc(n)}"><input type="radio" name="accent" value="${k}"${p.accent === k ? ' checked' : ''}><i style="background:${c}"></i><span>${esc(n)}</span></label>`).join('')}</div>
      <p class="muted small">Log-in and your Riyeser home page keep Riyeser's own blue.</p>
      <div class="mfoot"><button class="btn p" id="cl">Done</button></div>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      d.querySelectorAll('input[name=theme]').forEach((r) => r.onchange = () => Theme.set({ theme: r.value }));
      d.querySelectorAll('input[name=accent]').forEach((r) => r.onchange = () => Theme.set({ accent: r.value }));
    });
  }

  // ---- what you folded away: the list's sections (Pinned, Channels, Direct messages, Archived), the details panel, and the

  // ---- the account's pages (Settings, Login and security, My devices, Management) in a simple frame: a top bar with
  function render(force) {
    if (!S.nav || !TITLES[S.nav]) { S.nav = null; S.home = true; return renderHome(); }
    S.view = null; tabIcon(false);
    if (!force && document.getElementById('lkshell')) { paneClasses(); renderTop(); renderMain(); return; }
    $app.className = 'lk';
    $app.innerHTML = `${demoBar()}<div class="shell inview acct-pages" id="lkshell"><header class="lk-top" id="lktop"></header>
      <section class="main" id="main"></section></div>`;
    renderTop(); renderMain(); paneClasses();
  }
  const narrow = () => matchMedia('(max-width: 760px)').matches;
  function paneClasses() {
    const sh = document.getElementById('lkshell'); if (!sh) return;
    sh.dataset.nav = S.nav;
    sh.classList.toggle('incc', !!document.querySelector('#mview.cc-host'));   // the Control centre: its own menu
  }

  // The phone's Back button goes from a page back to the Riyeser home instead of leaving riyeser.com/account.
  const Hist = (() => {
    let stack = []; let applying = false;
    const top = () => stack[stack.length - 1];
    function start(key) { stack = [key]; history.replaceState({ lk: key, i: 0 }, ''); }
    function move(key) {
      if (applying || !stack.length || key === top()) return;
      if (key !== 'home') { stack.push(key); history.pushState({ lk: key, i: stack.length - 1 }, ''); return; }
      const j = stack.lastIndexOf(key);
      if (j >= 0) { applying = true; stack.length = j + 1; history.go(j - (history.state && Number.isInteger(history.state.i) ? history.state.i : j + 1)); setTimeout(() => { applying = false; }, 400); }
      else { stack[stack.length - 1] = key; history.replaceState({ lk: key, i: stack.length - 1 }, ''); }
    }
    function show(key) {
      if (key === 'home') { if (!S.home) { S.home = true; S.view = null; renderHome(); } return; }
      if (S.home || S.view || !document.getElementById('lkshell')) { S.home = false; render(); }
    }
    addEventListener('popstate', (e) => {
      const st = e.state; if (!st || !st.lk || !stack.length) return;
      stack.length = Math.min(stack.length, st.i + 1); while (stack.length < st.i + 1) stack.push(st.lk); stack[st.i] = st.lk;
      document.querySelectorAll('.modal').forEach((m) => m.remove());
      const was = applying; applying = true; try { show(st.lk); } finally { applying = was; }
    });
    return { start, move, get top() { return top(); } };
  })();

  // the top bar again, after something it shows changed (the business, join requests, two-step)
  function renderSide() { if (document.getElementById('lkshell')) renderTop(); }
  const TITLES = { devices: 'My devices', settings: 'Settings', signin: 'Login and security', manage: 'Management' };
  // ---- the top bar: logo, business, you
  function renderTop() {
    const el = document.getElementById('lktop'); if (!el) return;
    const me = personOf(S.user.id) || {};
    if (!el.dataset.ready) {
      el.dataset.ready = '1';
      el.innerHTML = `<div class="lk-brand"><span class="lk-ccwm" aria-hidden="true">${wordmark(false)}</span><span class="lk-biz" id="lkbiz"></span></div>
        <b class="lk-ptitle" id="ptitle"></b>
        <span class="lk-sp"></span>
        <button class="lk-user" id="umenu" aria-haspopup="true" aria-label="You: Settings and more"><span id="umav"></span></button>`;
      el.querySelector('#umenu').onclick = (e) => userMenu(e.currentTarget);
    }
    el.querySelector('#lkbiz').innerHTML = S.teams.length > 1
      ? `<select id="tsw" aria-label="Switch company">${S.teams.map((t) => `<option value="${t.id}"${t.id === S.team.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`
      : `<b>${esc(S.team.name)}</b>`;
    const sw = el.querySelector('#tsw'); if (sw) sw.onchange = () => loadTeam(sw.value);
    el.querySelector('#ptitle').textContent = TITLES[S.nav] || '';
    el.querySelector('#umav').innerHTML = `<span class="lk-av">${av(S.user.id, me.display_name || S.user.email)}</span>`;
  }

  // A small menu under a button. Closes on Escape or a click elsewhere.
  // at: { x, y } opens it at that point instead (a right-click).
  function popMenu(anchor, html, wire, cls = '', at = null) {
    closePops();
    const d = document.createElement('div'); d.className = `lk-pop lk-menu ${cls}`; d.setAttribute('role', 'menu'); d.innerHTML = html;
    document.body.appendChild(d);
    const r = at ? { top: at.y, bottom: at.y, left: at.x, right: at.x + Math.min(d.offsetWidth || 280, innerWidth - 16) } : anchor.getBoundingClientRect();
    const w = Math.min(d.offsetWidth || 280, innerWidth - 16); const h = d.offsetHeight || 200;
    d.style.top = `${Math.round(r.bottom + 6 + h > innerHeight - 8 && r.top - h - 6 > 8 ? r.top - h - 6 : Math.min(r.bottom + 6, Math.max(8, innerHeight - h - 8)))}px`; d.style.left = `${Math.round(Math.max(8, Math.min(r.right - w, innerWidth - w - 8)))}px`;
    const close = () => d.remove();
    setTimeout(() => { const off = (e) => { if (!d.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) { close(); document.removeEventListener('pointerdown', off, true); } };
      document.addEventListener('pointerdown', off, true); }, 0);
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); anchor.focus(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {   // move between the menu's items with the arrow keys
        const items = [...d.querySelectorAll('button.mi:not(:disabled), a.mi')]; if (!items.length) return;
        e.preventDefault(); const i = items.indexOf(document.activeElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      }
    });
    wire(d, close); const f = d.querySelector('button, input'); if (f) f.focus();
    return d;
  }
  const closePops = () => document.querySelectorAll('.lk-menu').forEach((x) => x.remove());

  // One tap on your picture: Settings, Management (owners and admins), Help, Riyeser home, Log out.
  function userMenu(anchor) {
    const me = personOf(S.user.id) || {}; const waiting = isAdmin() ? S.requests.length : 0;
    const html = () => `<div class="mh mhu">${av(S.user.id, me.display_name || 'You')}<span><b>${esc(me.display_name || 'You')}</b><small>${esc(S.user.email || '')}</small></span></div>
      <button class="mi" id="coset">${ic('cog')}<span>Settings</span></button>
      ${canMgmt() ? `<button class="mi" id="um-mgmt">${ic(Mgmt.open() ? 'shield' : 'lock')}<span>${isAdmin() ? 'Management' : 'Shops'}<small>${Mgmt.open() ? 'Unlocked' : 'Locked: needs your code'}</small></span>${waiting ? `<span class="badge" title="${waiting} asking to join">${waiting}</span>` : ''}</button>` : ''}
      <button class="mi" id="um-help">${ic('help')}<span>Ask Riyeser for help</span></button>
      <button class="mi" id="tohome">${ic('back')}<span>Riyeser home</span></button>
      <button class="mi" id="um-join">${ic('plus')}<span>Join another business</span></button>
      <button class="mi" id="out">${ic('out')}<span>Log out</span></button>`;
    popMenu(anchor, html(), (d, close) => {
      const on = (id, fn) => { const b = d.querySelector(id); if (b) b.onclick = () => { close(); fn(); }; };
      on('#coset', () => setNav('settings')); on('#um-mgmt', () => setNav('manage'));
      on('#um-help', () => getHelp()); on('#tohome', () => { S.home = true; renderHome(); Hist.move('home'); });
      on('#um-join', () => setupTeam('', 'join')); on('#out', signOut);
    }, 'usermenu');
  }
  async function signOut() { Mgmt.lock(); await api.signOut(); S.team = null; gate(); }
  function setNav(k) {
    if (k === 'manage' && !canMgmt()) k = 'settings';
    if (!TITLES[k]) { S.nav = null; S.home = true; renderHome(); Hist.move('home'); return; }   // the chat views were deleted: the Riyeser home
    S.nav = k; closePops();
    if (S.home || S.view || !document.getElementById('lkshell')) { S.home = false; render(); } else { renderTop(); renderMain(); }
    paneClasses(); Hist.move(k);
    const m = document.getElementById('main'); if (m) m.scrollTop = 0;
  }

  // ---- the page
  function renderMain() {
    const el = document.getElementById('main'); if (!el) return;
    const k = S.nav;
    el.innerHTML = `<div class="lk-view" id="mview" data-view="${k}"><div class="lk-vtop"><h1>${esc(TITLES[k] || '')}</h1>
      <button class="lk-ib lk-vclose" id="vclose" aria-label="Back to the Riyeser home" title="Back to the Riyeser home">${ic('x')}</button></div>${viewHtml(k)}</div>`;
    el.querySelector('#vclose').onclick = () => { S.home = true; renderHome(); Hist.move('home'); };
    el.querySelector('#mview').classList.toggle('cc-host', k === 'manage' && canMgmt() && Mgmt.open() && !(needs2step() && !S.mfaOn));
    wireView(el); paneClasses();
  }
  function card(title, body, cls = '', id = '') { return `<section class="lk-card ${cls}"${id ? ` id="${id}"` : ''}>${title ? `<h3>${title}</h3>` : ''}${body}</section>`; }
  // a small row of settings: what it is, what it says now, and a button
  const setRow = (icon, title, sub, btn = '') => `<div class="lk-srow">${ic(icon)}<span><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${btn}</div>`;
  function viewHtml(k) {
    const me = personOf(S.user.id) || {};
    if (k === 'devices') return `<p class="lk-sub">The PCs and apps you're logged in on.</p><div class="lk-cards two"><div id="vdesk" hidden></div>${card(`${ic('monitor')} My PCs`, '<div id="vpcs"><p class="muted">Loading…</p></div>')}</div>`;
    if (k === 'settings') return settingsHtml(me);
    if (k === 'signin') return signinHtml();
    if (k === 'manage') return manageHtml();
    return '';
  }
  // Settings: about you (everyone). The business's own settings are in Management (owners and admins).
  function settingsHtml(me) {
    const th = Theme.get(); const look = `${(THEMES.find((t) => t[0] === th.theme) || THEMES[0])[1]} · ${(ACCENTS.find((a) => a[0] === th.accent) || ACCENTS[0])[1].replace(' (Riyeser Link Chat)', '')}`;
    const desk = /Electron/.test(navigator.userAgent) || DEMO; const twoOn = twoOk() || S.mfaOn === true;
    const role = S.team.role === 'owner' ? 'Owner' : S.team.role === 'admin' ? 'Admin' : jobName(me.job_role || 'staff');
    return `<div class="lk-set">
      ${card('', `<div class="lk-me"><span class="lk-av">${av(S.user.id, me.display_name || 'You', 'big')}</span>
        <span><b>${esc(me.display_name || 'You')}</b><small>${esc(S.user.email || '')} · ${esc(role)}</small></span>
        <button class="btn sm" id="set-prof">${ic('edit')} Edit</button><button class="btn sm" id="set-email">Change my email</button></div>`, '', 'setme')}
      ${card('Appearance', setRow('palette', 'Theme and colour', esc(look), '<button class="btn sm" id="set-look">Change</button>'))}
      ${card('Login and security', `${needs2step() ? '<button class="mfa-nag" id="mfanag">🔐 Owners and admins need <b>two-step log-in</b> to use Management. <u>Turn it on (2 minutes)</u></button>' : ''}
        ${setRow('shield', 'Two-step log-in', twoOn ? `On: your authenticator app${S.ts && S.ts.backup ? `, ${S.ts.backup.left} backup code${S.ts.backup.left === 1 ? '' : 's'} left` : ''}${S.ts && (S.ts.devices || []).length ? `, ${S.ts.devices.length} trusted device${S.ts.devices.length === 1 ? '' : 's'}` : ''}.` : 'Off. Turn it on so a stolen password isn\'t enough.', `<button class="btn sm" id="set-2fa">${twoOn ? 'Manage' : 'Turn on'}</button>`)}
        ${setRow('lock', 'Password', '', '<button class="btn sm" id="set-pw">Change</button>')}`)}
      ${card('My devices', setRow('monitor', 'My PCs', 'The PCs and apps you\'re logged in on.', '<button class="btn sm" id="set-dev">Devices</button>'))}
      ${card('Company', `${setRow('building', esc(S.team.name), `Company ID <b class="mono">${esc(S.team.company_code || '')}</b>`, `<button class="btn sm" id="inv">${ic('plus')} Invite people</button>${isAdmin() ? '' : '<button class="btn sm" id="set-co">Details</button>'}`)}
        ${canShops() ? setRow(Mgmt.open() ? 'shield' : 'lock', 'Shops', 'Takings, reports and stock at the shops People → Access lets you see.', '<button class="btn sm" id="set-mgmt">Open</button>') : ''}
        ${isAdmin() ? setRow(Mgmt.open() ? 'shield' : 'lock', 'Management', `People, invitations, join requests, branches, security and history.${S.requests.length ? ` <b>${S.requests.length} waiting to join.</b>` : ''}`, '<button class="btn sm" id="set-mgmt">Open</button>') : ''}`)}
      ${card('Help', setRow('help', 'Ask Riyeser for help', 'We usually reply within one business day.', '<button class="btn sm" id="set-help">Ask us</button>'))}
      <div class="lk-setfoot">${desk ? '' : `<button class="btn" id="tohome">${ic('back')} Riyeser home</button>`}<button class="btn" id="joinother">${ic('plus')} Join another business</button><button class="btn" id="out">${ic('out')} Log out</button></div></div>`;
  }
  // Management: locked until a fresh code; then every tool for the business. Owners and admins only.
  function manageHtml() {
    if (!canMgmt()) return '';
    if (needs2step() && !S.mfaOn) return `<div class="lk-lockcard" id="mglocked">${ic('shield')}<h2>Enable two-factor authentication first</h2>
      <p>Management changes who can do what in ${esc(S.team.name)}, so it needs a code from an authenticator app on your phone as well as your password.</p>
      <button class="btn p" id="mg-setup">${ic('shield')} Enable two-factor authentication</button></div>`;
    if (!Mgmt.open() && optionalNoApp()) Mgmt.begin();   // the owner made two-step optional and you haven't turned it on
    if (!Mgmt.open()) return `<form class="lk-lockcard" id="mglocked">${ic('lock')}<h2>Management is locked</h2>
      <p data-ts-say data-app="Type the 6 numbers your authenticator app shows for Riyeser. It locks again after 15 minutes without use." data-backup="Type one of your backup codes. Each one works once." data-email="Type the 6 numbers from the email Riyeser sent you. It locks again after 15 minutes without use.">Type the 6 numbers your authenticator app shows for Riyeser. It locks again after 15 minutes without use.</p>
      ${codeBoxHtml('mg')}<p class="ferr" id="mgerr" role="alert" hidden></p>
      <button class="btn p" id="mgunlock">Unlock</button></form>`;
    // Unlocked: the Control centre (control-centre.js, the same layout as Riyeser Central). mountCc() fills it.
    return `<div class="cc-root" id="mgopen"><nav class="cc-nav" data-cc-navbox aria-label="Control centre"></nav>
      <div class="cc-main" data-cc-main><div data-cc-body><p class="cc-p cc-meta" id="ccloading">Reading your business…</p></div></div>
      <nav class="cc-bar" data-cc-bar aria-label="Control centre sections"></nav></div>`;
  }
  // ---- Control centre (phase 1): Management, laid out like Riyeser Central's. It reuses this page's own tools (People &
  // access, Join requests, Company, Branches, Ring groups, Desk phones, Connections, Security, History, Billing): they
  // are the tiles on its Overview and the buttons in its sections. Nothing new on the server: every change still goes
  // through the same functions, which check the business, the role and two-step log-in again.
  const CCX = window.RiyeserCC;
  if (CCX && CCX.setIcons) CCX.setIcons((k) => `/assets/icons/${k}.svg`);
  async function loadCc() {
    const ws = S.team.id; const soft = (p) => p.catch(() => null);
    const today = new Date(); const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const to = iso(today); const from = iso(new Date(Date.now() - 34 * 864e5)); const has = (f) => (api[f] ? true : false);
    const [devs, lic, hist, tix, acc, inv, seats, shops, shopEvents, shopStock, accessCtl] = await Promise.all([soft(api.devicesFull ? api.devicesFull(ws) : api.devices(ws)), soft(api.licence(ws)), soft(api.history(ws)), soft(api.myTickets()),
      soft(api.personAccess ? api.personAccess(ws) : Promise.resolve(null)), soft(api.personInvites ? api.personInvites(ws) : Promise.resolve(null)),
      soft(api.usersLicences && isAdmin() ? api.usersLicences(ws) : Promise.resolve(null)),
      soft(has('shopsOverview') ? api.shopsOverview(ws, from, to) : Promise.resolve(null)), soft(has('shopsEvents') ? api.shopsEvents(ws, from, to) : Promise.resolve(null)),
      soft(has('shopsStock') ? api.shopsStock(ws) : Promise.resolve(null)), soft(has('accessOverview') ? api.accessOverview(ws) : Promise.resolve(null))]);
    const link = await soft(has('linkOverview') ? api.linkOverview(ws) : Promise.resolve(null));
    if (isOwner() && S.billing === undefined) await loadBilling().catch(() => {});
    // easier two-step: the log-in rules (Security → Log-in rules) and emailed-code sign-ins to check (Needs you)
    const [tsAlerts] = await Promise.all([soft(api.tsAlerts && isAdmin() ? api.tsAlerts(ws) : Promise.resolve(null)), tsPolicyLoad()]);
    if (S.team && S.team.id === ws) S.ccData = { ws, devs, lic, hist, tix, acc, inv, seats, at: Date.now(), tsAlerts: Array.isArray(tsAlerts) ? tsAlerts : [],
      shops: shops && Array.isArray(shops.sites) ? { ...shops, today: to, eventsFrom: from, events: Array.isArray(shopEvents) ? shopEvents : [], stock: Array.isArray(shopStock) ? shopStock : [] } : null,
      accessCtl: accessCtl && Array.isArray(accessCtl.people) ? accessCtl : null, link: link && Array.isArray(link.codes) ? link : null };
  }
  function ccCtx() {
    const d = S.ccData || {};
    return { host: 'web', chat: true, admin: isAdmin() && Mgmt.open(), viewer: canShops() && Mgmt.open(), perms: (S.myAccess || {}).perms || null, accessRole: (S.myAccess || {}).role || '', owner: isOwner(), biz: true, online: navigator.onLine !== false && [d.devs, d.lic, d.hist].some((x) => x != null), loading: !S.ccData || S.ccData.ws !== S.team.id, locked: true,
      shops: !!(d.shops && (d.shops.sites || []).length), prices: { ...PRICE, ...Object.fromEntries(PLANS.flatMap((p) => p.mods.map((m) => [m, planPrice(p.id)]))) }, now: Date.now(), demo: DEMO, tools: mgToolsHtml(), notice: mgNoticeHtml() };
  }
  function ccModel() {
    const d = S.ccData || {}; const t = S.team; const me = personOf(S.user.id) || {}; const arr = (x) => (Array.isArray(x) ? x : null);
    const real = S.requests.filter((r) => r.id);
    const b = isOwner() && S.billing ? S.billing : null; const sub = b ? realSub() : null;
    return {
      business: { name: t.name, code: t.company_code || '', legal_name: t.legal_name || '', tax_number: t.tax_number || '', address: t.address || '', phone: t.phone || '', email: t.email || '', country: t.country || '', require_approval: t.require_approval !== false },
      me: { id: S.user.id, name: me.display_name || '', email: S.user.email || '', role: t.role },
      people: S.people.map((p) => ({ id: p.user_id, name: p.display_name, role: p.role, job: p.job_role || 'staff', ext: '' })),
      requests: real.map((r) => ({ id: r.id, name: r.display_name || '', email: r.email || '', branchId: r.branch_id || null, note: r.note || '', at: r.created_at })),
      branches: S.branches.map((x) => ({ id: x.id, name: x.name, ext: x.extension == null ? '' : String(x.extension), people: x.people || [] })),
      pcs: arr(d.devs) && d.devs.map((x) => ({ id: x.id, name: x.device_name || 'A PC', userId: x.user_id, platform: x.platform || '', version: x.app_version || '', linkedAt: x.linked_at || null, lastSeen: x.last_seen,
        programs: (arr(x.programs) || []).filter((p) => p && p.id), programsAt: x.programs_at || null })),
      plan: CCX.planFrom(d.lic && d.lic.modules && d.lic.seats ? d.lic : null),
      comms: null,   // Riyeser Link Office (desk phones) was deleted, 9 Dec 2026
      audit: arr(d.hist),
      tickets: arr(d.tix) && d.tix.map((x) => ({ ref: x.ref || '', subject: x.subject || '', status: x.status || 'new', updated: x.updated_at || x.created_at })),
      billing: b ? { subscription: sub, orders: b.orders || [], payments: b.payments || [], modules: (b.licence || {}).modules || {}, paypalReady: !!(S.paypal && S.paypal.ready) && !sub, manageUrl: manageUrl() } : null,
      billingOff: isOwner() && !b,
      access: arr(d.acc) && Object.fromEntries(d.acc.map((m) => [m.user_id, { programs: arr(m.programs), levels: m.levels && typeof m.levels === 'object' ? m.levels : null, joinedWith: m.joined_with || '' }])),
      invites: arr(d.inv) && d.inv.map((c) => { const open = !c.used_at && !c.cancelled_at && !!c.expires_at && new Date(c.expires_at).getTime() > Date.now();
        return { id: c.id, code: c.code || '', email: c.email || '', sent: c.sent_count || 0, name: c.display_name || '', job: c.job_role || 'staff', admin: !!c.make_admin, programs: arr(c.programs), at: c.created_at, expires: c.expires_at, usedAt: c.used_at || null, usedBy: c.used_by || null, cancelled: !!c.cancelled_at, open }; }),
      seats: d.seats && Array.isArray(d.seats.plans) ? d.seats : null,
      shops: d.shops || null, shopsOff: !!S.ccData && !d.shops, accessControl: d.accessCtl || null, accessOff: !!S.ccData && !d.accessCtl, link: d.link || null,
      twoStep: { policy: S.tsPolicy || null, alerts: d.tsAlerts || [], off: !!S.ccData && !S.tsPolicy },
    };
  }
  // This page's own tools, as tiles on the Control centre's Overview (the same ids as before, so every one is still there).
  function mgToolsHtml() {
    const tile = (id, icon, title, sub, extra = '') => `<button class="lk-tile" id="${id}">${ic(icon)}<span><b>${title}</b><small>${sub}</small></span>${extra}</button>`;
    const n = S.requests.length;
    return `<div class="lk-tiles cc-tools">
      ${tile('coppl', 'users', 'People &amp; access', 'Job roles, admins and branches')}
      ${tile('coreq', 'user', 'Join requests', n ? `${n} waiting for you` : 'No one waiting', n ? `<span class="badge">${n}</span>` : '')}
      ${tile('coinfo', 'building', 'Company', 'Business details and Company ID')}
      ${tile('mgbr', 'branch', 'Branches', 'Branch join codes and who\'s in each')}
      ${tile('cosec', 'shield', 'Security', 'Two-step log-in and your password')}
      ${tile('cohist', 'clock', 'History', 'Who changed what, and when')}
      </div><p class="cc-p cc-meta lk-mgnote">Admins are for the owner and IT staff. Only the owner can make someone an admin.</p>`;
  }
  function mgNoticeHtml() { return ''; }
  const MG_TOOLS = { people: () => peopleAccess(), requests: () => joinRequests(), company: () => companyInfo(false), branches: () => manageBranches(),
    security: () => security(), history: () => showHistory(), billing: () => planBilling() };
  function wireMgTools(el) {
    const on = (id, fn) => { const b = el.querySelector(id); if (b) b.onclick = fn; };
    const t = (id, fn) => on(id, () => (Mgmt.open() ? fn() : renderMain()));
    t('#coppl', MG_TOOLS.people); t('#coreq', MG_TOOLS.requests); t('#coinfo', MG_TOOLS.company); t('#mgbr', MG_TOOLS.branches); t('#cophones', MG_TOOLS.phones); t('#coconn', MG_TOOLS.connections);
    t('#cosec', MG_TOOLS.security); t('#cohist', MG_TOOLS.history); t('#coplan', MG_TOOLS.billing); t('#mgrg', MG_TOOLS.rings); on('#rgnotego', MG_TOOLS.rings);
  }
  function mountCc(root) {
    const cc = CCX.create(root, { model: ccModel, ctx: ccCtx, act: (...a) => act(...a), afterRender: () => wireMgTools(root) });
    if (S.ccState) Object.assign(cc.state, S.ccState, { billForm: null }); S.ccState = cc.state;
    const act = CCX.actions(cc, {
      model: ccModel, toast: (text) => phMsg(esc(text), 'ok'),
      confirm: ({ title, body, ok, cancel }) => ask(body, { title, yes: ok, no: cancel || 'Cancel', danger: true }),
      reload: async () => { await refreshCompany().catch(() => {}); await loadCc(); },
      api: { setAccess: (f) => api.setAccess(S.team.id, f.id, f.job, f.admin, f.branches), removePerson: (f) => api.removePerson(S.team.id, f.id),
        decideJoin: (f) => api.decideJoin(f.id, !!f.approve, f.job, !!f.admin, f.branches || []), removePc: (f) => api.unlinkDevice(f.id),
        personInvite: (f) => api.personInvite(S.team.id, f), personInviteCancel: (f) => api.personInviteCancel(f.id), personInviteEmail: api.personInviteEmail ? (f) => api.personInviteEmail(S.team.id, f) : null, personInviteResend: (f) => api.personInviteResend(f.id, f.send),
        personInviteEdit: (f) => api.personInviteEdit(f), setMemberName: (f) => api.setMemberName(S.team.id, f.id, f.name),
        ...Object.fromEntries(['shopsAck', 'siteSave', 'groupSave', 'pcJoin', 'pcLeave', 'accessRoleSave', 'accessPersonSave', 'linkCodeNew', 'linkDecide', 'linkSettingsSave', 'linkInviteNew', 'linkInviteEmail', 'linkInviteCancel'].map((n) => [n, (f) => api.shopsAct(S.team.id, n, f)])), setPersonAccess: (f) => api.setPersonAccess(S.team.id, f.id, f.programs, f.levels),
        twoStepPolicySave: async (f) => { await api.tsPolicySet(S.team.id, f); await Promise.all([tsPolicyLoad(), tsLoad()]); }, twoStepSeen: (f) => api.tsAlertSeen(S.team.id, f.id) },
      async own(name, data) {
        if (!Mgmt.open()) { renderMain(); return true; }
        if (name === 'lock') { Mgmt.lock(); return true; }
        if (name === 'link') { S.home = true; renderHome(); Hist.move('home'); return true; }   // Riyeser home (the portal)
        // plans, billing, programs and PCs live in Riyeser home (the Riyeser Link Chat program opens it in the browser)
        if (name === 'home') { if (/Electron/.test(navigator.userAgent)) window.open('https://riyeser.com/account/#cx-billing', '_blank', 'noopener'); else { S.home = true; renderHome(); Hist.move('home'); } return true; }
        if (name === 'copy') { try { await navigator.clipboard.writeText(data.text || ''); phMsg(data.what === 'link' ? 'Link code copied. Give it to the new PC by phone or text.' : data.what === 'joinlink' ? 'Join link copied. They open it, log in or make a free account, and you approve them.' : /^https:/.test(data.text || '') ? 'Invitation link copied.' : /^JOIN-/.test(data.text || '') ? 'Join code copied.' : 'Company ID copied.', 'ok'); } catch { /* select it instead */ } return true; }
        if (name === 'invite') { invite(); return true; }
        // shop linking: the QR maker loads the first time a code's QR is shown (it's drawn here, nothing is sent anywhere)
        if ((name === 'link-qr' || name === 'link-print') && !window.qrcode) { await qrSvg('x').catch(() => {}); return false; }
        if (name === 'report') { reportIssue(); return true; }
        if (name === 'gethelp') { getHelp(); return true; }
        if (name === 'ticket-open') { const x = ((S.ccData || {}).tix || []).find((y) => y.ref === data.ref); if (x) openTicket(x.id); return true; }
        if (name === 'tool') { if (MG_TOOLS[data.tool]) MG_TOOLS[data.tool](); return true; }
        // the log-in rules need a real code from the app: ask for one here, then show the form again
        if (name === 'twostep-code') { freshCode('To change the log-in rules, type a code from your authenticator app.', async () => { await tsPolicyLoad(); cc.draw({ keep: true }); }, { appOnly: true }); return true; }
        // paying uses this page's own, tested flow (Add to my plan, PayPal, bank transfer, receipts)
        if (name === 'bill-add') { addToPlan({}); return true; }
        if (name === 'bill-cancel') { cancelSubscription(); return true; }
        if (name === 'bill-manage') { window.open(manageUrl(), '_blank', 'noopener'); return true; }
        return false;
      },
    });
    S.ccDraw = () => { if (document.body.contains(root)) cc.draw({ keep: true }); };
    cc.draw();   // straight away with what this page already has; the rest is read and drawn in a moment
    if (!S.ccData || S.ccData.ws !== S.team.id || Date.now() - S.ccData.at > 60000) loadCc().then(() => { if (document.body.contains(root)) cc.draw({ keep: true }); });
  }
  function wireView(el) {
    const on = (id, fn) => { const b = el.querySelector(id); if (b) b.onclick = fn; };
    if (el.querySelector('#vpcs')) fillDevices(el);
    // Settings
    const me = personOf(S.user.id) || {};
    on('#set-prof', () => editMyDetails(me)); on('#set-email', changeMyEmail); on('#set-look', appearance);
    on('#set-2fa', () => (twoOk() || S.mfaOn === true ? setNav('signin') : security())); on('#mfanag', security);
    if (S.nav === 'signin') wireSignin(el); on('#set-pw', changePassword); on('#set-dev', () => setNav('devices'));
    on('#inv', invite); on('#set-co', () => companyInfo(false)); on('#set-mgmt', () => setNav('manage')); on('#set-help', getHelp);
    on('#tohome', () => { S.home = true; renderHome(); Hist.move('home'); }); on('#out', signOut); on('#joinother', () => setupTeam('', 'join'));
    // Management
    on('#mg-setup', security); on('#mglock', () => Mgmt.lock());
    const lf = el.querySelector('form#mglocked');
    if (lf) {
      if (S.mfaOn === undefined) api.factors().then((f) => { S.mfaOn = f.length > 0; if (!S.mfaOn && S.nav === 'manage') renderMain(); }).catch(() => {});
      if (!narrow()) setTimeout(() => { const c = el.querySelector('#mgcode'); if (c) c.focus(); }, 0);
      const box = wireCodeBox(el, 'mg');
      if (!S.ts && api.tsStatus && !S.tsAsked) { S.tsAsked = true; tsLoad().then((st) => { if (st && S.nav === 'manage' && !Mgmt.open() && document.getElementById('mglocked')) renderMain(); }); }
      // a trusted browser inside its window: opens without a code (Riyeser's server checks the window)
      if (TS.mine() && Date.now() - (S.mgTriedAt || 0) > 30000) { S.mgTriedAt = Date.now();
        TS.tryDevice().then((yes) => { if (yes && !Mgmt.open() && S.nav === 'manage') { Mgmt.begin(); renderMain(); renderTop(); phMsg(`Unlocked: this ${thisKind()} is trusted.`, 'ok'); } }); }
      lf.onsubmit = async (e) => { e.preventDefault(); const err = el.querySelector('#mgerr'); el.querySelector('#mgunlock').disabled = true;
        try {
          if (box.mode() === 'app') { await Mgmt.unlock(box.code()); await TS.afterCode(box.trust()); } else { await box.other(); Mgmt.begin(); tsAfterNote(); }
          await refreshCompany().catch(() => {}); renderMain(); renderTop();
        } catch (x) { err.textContent = plainError(x); err.hidden = false; el.querySelector('#mgunlock').disabled = false; box.focus(); } };
    }
    const ccRoot = el.querySelector('#mgopen.cc-root'); if (ccRoot) mountCc(ccRoot);
  }
  async function fillDevices(el) {
    const devs = await api.devices(S.team.id).catch(() => []);
    const mine = (devs || []).filter((d) => d.user_id === S.user.id);
    const pcHtml = mine.length ? mine.map((d) => `<div class="mi"><span class="lk-chic sm">${ic('monitor')}</span><span>${esc(d.device_name || 'A PC')}<small>${esc(d.platform || '')}${d.app_version ? ' · ' + esc(d.app_version) : ''} · seen ${esc(ago(d.last_seen))}</small></span></div>`).join('')
      : '<p class="muted">No PCs linked yet. A Riyeser program links a PC when you log in on it.</p>';
    const vp = el.querySelector('#vpcs'); if (vp) vp.innerHTML = `<div class="lk-mini">${pcHtml}<div class="mi"><span class="lk-chic sm">${ic('monitor')}</span><span>This browser<small>Logged in now</small></span><span class="lk-pill ok">Online</span></div></div>`;
  }

  // Plan & billing (the owner only): Riyeser home's plan section, with the file storage bar. Later: My Riyeser's Billing.
  async function planBilling() {
    if (!isOwner()) return;
    S.home = true; await renderHome();
    const x = document.getElementById('hbill') || document.getElementById('hplanv'); if (x) x.scrollIntoView({ block: 'start' });
  }

  function modal(html, wire) {
    const d = document.createElement('div'); d.className = 'modal'; d.innerHTML = `<div class="mcard" role="dialog" aria-modal="true">${html}</div>`;
    // opened from Management: closes when Management locks again
    if (S.nav === 'manage' && !S.home && !S.view && Mgmt.open()) d.dataset.mgmt = '1';
    d.onclick = (e) => { if (e.target === d) d.remove(); };
    document.body.appendChild(d); wire(d, () => d.remove());
  }
  function invite() {
    const link = () => `${location.origin}/account/?join=${S.team.company_code || S.team.invite_code}`;
    const admin = S.team.role === 'owner' || S.team.role === 'admin';
    modal(`<h3>Invite people to ${esc(S.team.name)}</h3><p>Send them this link, or the Company ID <b>${esc(S.team.company_code || '')}</b>. They create a free account and ask to join, then you approve them under 👋 Requests.</p>
      <div class="copyrow"><input id="il" readonly value="${esc(link())}"><button class="btn p" id="cp">Copy</button></div>
      <p style="margin:14px 0 0">Or give them the code: <span class="code" id="ic">${esc(S.team.invite_code)}</span></p>
      ${S.branches.length ? `<p style="margin:16px 0 6px"><b>Joining a branch?</b> Use its code instead: they're put in that branch.</p>
      <div class="brcodes">${S.branches.map((b) => `<div><span>${esc(b.name)}</span><span class="code sm">${esc(b.code || '')}</span></div>`).join('')}</div>` : ''}
      <div class="mfoot">${admin ? '<button class="btn" id="nc" title="The old link stops working">New code</button>' : ''}<button class="btn" id="cl">Done</button></div>`, (d, close) => {
      d.querySelector('#cp').onclick = async () => { try { await navigator.clipboard.writeText(link()); d.querySelector('#cp').textContent = 'Copied'; } catch { d.querySelector('#il').select(); } };
      d.querySelector('#cl').onclick = close;
      const nc = d.querySelector('#nc'); if (nc) nc.onclick = async () => {
        if (!(await ask('Make a new code? The old invite link will stop working.'))) return;
        S.team.invite_code = await api.newInvite(S.team.id); d.querySelector('#il').value = link(); d.querySelector('#ic').textContent = S.team.invite_code; };
    });
  }


  // Owners and admins: branches, who's in each, their join codes, and everyone's extension.
  function manageBranches() {
    const body = () => `<h3>Branches</h3><p>Each branch has its own code: someone who asks to join with it goes into that branch once you approve them.</p>
      ${S.branches.map((b) => `<details class="brm"><summary><b>${esc(b.name)}</b> <span class="code sm">${esc(b.code || '')}</span></summary>
        <div class="pick">${S.people.map((p) => `<label class="pk"><input type="checkbox" data-br="${b.id}" value="${p.user_id}"${b.people.includes(p.user_id) ? ' checked' : ''}>${av(p.user_id, p.display_name)}<span>${esc(p.display_name)}</span></label>`).join('')}</div>
        <div class="row2"><button class="btn sm" data-save="${b.id}">Save who's in it</button><button class="btn sm" data-code="${b.id}">New join code</button></div></details>`).join('')}
      <form id="nb" class="row2" style="margin-top:10px"><input name="name" required maxlength="60" placeholder="New branch, e.g. Parramatta branch" class="inl"><button class="btn sm">+ Add branch</button></form>
      <div class="mfoot"><button class="btn" id="cl">Close</button></div>`;
    modal(body(), function wire(d, close) {
      const refresh = async () => { [S.people, S.branches] = await Promise.all([api.people(S.team.id), api.branches(S.team.id)]); renderSide();
        d.querySelector('.mcard').innerHTML = body(); wire(d, close); };
      const run = async (fn) => { try { await fn(); } catch (err) { tell(plainError(err)); } await refresh(); };
      d.querySelector('#cl').onclick = close;
      d.querySelectorAll('[data-save]').forEach((b) => b.onclick = () => run(async () => {
        const br = S.branches.find((x) => x.id === b.dataset.save);
        const now = [...d.querySelectorAll(`input[data-br="${br.id}"]:checked`)].map((x) => x.value);
        await api.setBranchPeople(br.id, now.filter((u) => !br.people.includes(u)), br.people.filter((u) => !now.includes(u))); }));
      d.querySelectorAll('[data-code]').forEach((b) => b.onclick = async () => { if (await ask('Make a new join code for this branch? The old one stops working.', { yes: 'Make a new code' })) run(() => api.newBranchCode(b.dataset.code)); });
      d.querySelector('#nb').onsubmit = (e) => { e.preventDefault(); const nm = String(new FormData(e.target).get('name')).trim(); if (nm) run(() => api.createBranch(S.team.id, nm)); };
    });
  }

  // ---- a short message at the bottom of the page
  function phMsg(html, cls = '') {
    let el = document.getElementById('phmsg');
    if (!el) { el = document.createElement('div'); el.id = 'phmsg'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.className = `phmsg ${cls}`; el.innerHTML = html; el.hidden = false;
    clearTimeout(phMsg.t); if (cls === 'ok' || cls === 'bad' || cls === 'warn') phMsg.t = setTimeout(() => { el.hidden = true; }, cls === 'ok' ? 3500 : 9000);
  }

  /** Lazily load the QR code maker (vendor/qrcode-1.4.4.js, MIT), only when one is needed (a shop's link code). */
  function qrSvg(text) {
    const make = () => { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); };
    if (window.qrcode) return Promise.resolve(make());
    return new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'vendor/qrcode-1.4.4.js'; sc.onload = () => res(make()); sc.onerror = () => rej(new Error('The QR code couldn\'t be made. Type the details in instead.')); document.head.appendChild(sc); });
  }


  // ⚙ Settings: the Settings view (about you; the business's own settings are in Management).
  function settingsMenu() { setNav('settings'); }


  // ------------------------------------------------------------------ start
  async function start() {
    try {
      const s = await api.session();
      if (!s) { const gone = S.signedOutNote; S.signedOutNote = false;
        if (AUTH.error) { const why = AUTH.errorText; AUTH.error = ''; clearAuthLink();
          return gate('in', `<div class="err">${/expired|invalid/i.test(why) || !why ? 'That link has expired or has already been used. Log in, or press Forgot password? for a new link.' : esc(why)}</div>`); }
        if (params.has('contact')) return contactForm();
        return gate(params.has('signup') ? 'up' : 'in', gone ? '<div class="err">That log-in has ended (the account may have been removed). Log in again, or create a new account.</div>' : ''); }
      S.user = s.user; Theme.fromAccount(S.user);
      S.home = true;
      const [still, lv, teams, tsReq] = await Promise.all([api.stillThere(), api.aal().catch(() => ({ currentLevel: 'aal1', nextLevel: 'aal1' })), api.teams(S.user.id).catch((e) => e),
        api.twoStepRequired().catch(() => true)]);
      if (!still) return start();
      S.aal = lv.currentLevel; S.tsOff = tsReq === false;
      if (!S.tsOff && lv.nextLevel === 'aal2' && lv.currentLevel !== 'aal2') {
        // easier two-step: this log-in may already be unlocked (a reload), or this browser is trusted inside its window
        const st = await tsLoad();
        if (st && st.via) { S.grant = st.via; S.grantUntil = st.until; } else if (!(await TS.tryDevice())) return codeScreen();
      }
      if (AUTH.recovery) return newPasswordScreen();   // the reset link: choose a new password first
      if (params.get('invite') && !DEMO) { AUTH.confirmed = false; return inviteScreen(params.get('invite')); }   // Phase 5: an email invitation
      if (AUTH.confirmed) { AUTH.confirmed = false; return confirmedScreen(); }
      if (teams instanceof Error) throw teams;
      S.teams = teams;
      touchActivity();
      // S59: removed from the business since last time: say so (once) instead of a bare set-up screen
      let goneNote = '';
      try { const k = 'riyeser.member.' + S.user.id; const was = JSON.parse(localStorage.getItem(k) || 'null');
        if (was && was.id && !S.teams.some((t) => t.id === was.id)) { localStorage.removeItem(k);
          goneNote = `<div class="warn" id="gonenote">You're no longer part of <b>${esc(was.name || 'that business')}</b>. Ask the owner if this is a mistake.</div>`; } } catch { /* private mode */ }
      const su0 = (S.user.user_metadata || {}).riyeser_signup || {};
      if (!params.get('join') && su0.joining && su0.join && !S.teams.length) params.set('join', String(su0.join));   // signed up with a join code: ask to join, not a business of their own
      const jc = (params.get('join') || '').toUpperCase();
      if (jc && !S.teams.some((t) => t.invite_code === jc || t.company_code === jc)) return setupTeam(goneNote);
      if (!S.teams.length && !jc) { const closed = (await api.closedBusinesses().catch(() => []))[0]; if (closed) return closedScreen(closed); }
      if (!S.teams.length) { const r = (await api.myRequests().catch(() => []))[0];
        if (r && r.status === 'pending') return waiting(r.company_name);
        const d = (S.user.user_metadata || {}).riyeser_signup;
        if (goneNote) return setupTeam(goneNote, 'join');
        if (d && (d.v === 2 || Array.isArray(d.plans)) && !jc && !d.joining) {   // the sign-up page: the server sets up one business, once
          try { const r = await api.provisionSignup();
            if (r.status === 'verify') return checkEmail(S.user.email || '');
            if (r.status === 'ready' || r.status === 'member') { S.teams = await api.teams(S.user.id); if (S.teams.length) { S.welcome = r.status === 'ready' && !r.again; return loadTeam(S.teams[0].id); } }
          } catch (err) { return provisionFailed(err); }
        }
        if (d && d.you && !jc && !d.joining && d.v !== 2 && !Array.isArray(d.plans)) {   // an older sign-up (details given when the account was made): set it up now
          try { await api.createTeam(d.biz || d.you, d.you, { kind: d.biz ? 'business' : 'personal', country: d.country || '', phone: d.phone || '', email: d.email || S.user.email || '',
            legal_name: d.legal_name || '', tax_number: d.tax_number || '', address: d.address || '' });
            S.teams = await api.teams(S.user.id); if (S.teams.length) return loadTeam(S.teams[0].id);
          } catch (err) { return setupTeam(`<div class="err">${esc(plainError(err))}</div>`); }
        }
        return setupTeam(); }
      let last = null; try { last = localStorage.getItem('riyeser.team.last'); } catch { /* private mode */ }
      await loadTeam(S.teams.some((t) => t.id === last) ? last : S.teams[0].id);
      if (goneNote) phMsg(goneNote.replace(/<\/?div[^>]*>/g, ''), 'warn');
      // S7: the link in "… asked to join" emails opens Join requests (two-step log-in first)
      if (params.has('requests') && isAdmin()) { dropParams('requests'); if (!S.home) setNav('manage'); mg(joinRequests)(); }
      tsAfterNote();
    } catch (e) { $app.className = 'acct'; $app.innerHTML = `<div class="gate"><div class="gcard"><div class="glogo">${wordmark()}</div><div class="err">${esc(plainError(e))}</div><button class="btn p w" onclick="location.reload()">Try again</button></div></div>`; }
  }
  // Once per visit (at most hourly): tells Riyeser the account is in use, so it isn't closed for being inactive.
  function touchActivity() {
    let due = true; const k = 'riyeser.active.' + S.user.id;
    try { due = Date.now() - Number(localStorage.getItem(k) || 0) > 3600e3; if (due) localStorage.setItem(k, String(Date.now())); } catch { /* private mode */ }
    if (due) Promise.resolve().then(() => api.touch()).catch(() => {});
  }
  setInterval(async () => { if (S.team && isAdmin() && !document.hidden) { const n = await loadRequests().catch(() => S.requests); if (n.length !== S.requests.length) { S.requests = n; renderSide(); if (S.home && !S.view && $app.querySelector('.hmain')) drawHome(false); } } }, 60000);
  window.RiyeserTeam = { state: S, demo: DEMO, companyInfo, peopleAccess, joinRequests, security, showHistory, getHelp, reportIssue, requestRefund, settingsMenu,
    theme: Theme, appearance, changePassword, setNav,
    // tests: the Management lock (tick moves its clock on, e.g. 16 minutes, to check it locks again)
    management: { get open() { return Mgmt.open(); }, lock: () => Mgmt.lock(), tick: (at) => Mgmt.tick(at), idle: Mgmt.idle } };
  api.onAuth((ev) => { if (ev === 'PASSWORD_RECOVERY') AUTH.recovery = true; });
  start();
})();
