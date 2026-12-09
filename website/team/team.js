/* Riyeser Link Chat (formerly Riyeser Team): chat for a business. Channels, direct messages, live updates and unread counts.
   Served at riyeser.com/link/ and, unchanged, at its old address riyeser.com/team/ (older desktop apps and links).
   Runs on its own Supabase project (config.js, database in team-chat.sql). With ?demo, or before it's
   set up, it runs on sample data in this browser only, so anyone can try it. */
(() => {
  'use strict';
  // Owner, 3 Dec 2026: Riyeser Link Chat is chat only while Riyeser Link Office is redesigned. Calls, desk phones,
  // extensions and ring groups are hidden; their code stays, so setting CALLS_ON back to true brings them back.
  // window.__RIYESER_CALLS_ON is a switch for the calls tests only (team/test), set before the page loads.
  const CALLS_ON = window.__RIYESER_CALLS_ON === true; const NOCALL = CALLS_ON ? '' : ' style="display:none"';
  // Owner, 9 Dec 2026: "remove apps, we're going to start fresh, all new". While Riyeser is rebuilt, no programs, plans,
  // downloads or billing are shown (APPS_ON) and Riyeser Link Chat is closed (CHAT_ON): signing in opens the account
  // home (business details, people, security, help). Accounts, trials and records stay in the database untouched.
  // The code stays: set a switch back to true to bring it back. window.__RIYESER_APPS_ON / __RIYESER_CHAT_ON are for
  // the tests of the old screens only (team/test/apps-on.js), set before the page loads.
  const APPS_ON = window.__RIYESER_APPS_ON === true; const CHAT_ON = window.__RIYESER_CHAT_ON === true;
  const CFG = window.RIYESER_TEAM || {};
  const CONFIGURED = !!(CFG.supabaseUrl && CFG.supabaseKey);
  const params = new URLSearchParams(location.search);
  // A link from one of our account emails (Supabase): #access_token=…&type=signup (confirm your email), type=recovery
  // (reset your password), or #error_code=otp_expired&error_description=… when the link is old or was used already.
  // Read now: the sign-in library takes these out of the address as it signs in.
  const AUTH = (() => { const h = new URLSearchParams(location.hash.replace(/^#/, '')); const type = h.has('access_token') ? (h.get('type') || '') : '';
    return { type, recovery: type === 'recovery', confirmed: ['signup', 'email_change', 'invite'].includes(type),
      error: h.has('access_token') ? '' : (h.get('error_code') || h.get('error') || params.get('error_code') || ''), errorText: h.get('error_description') || params.get('error_description') || '' }; })();
  const DEMO = params.has('demo') || !CONFIGURED;
  const $app = document.getElementById('app');
  const NAME = 'Riyeser Link Chat';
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
  const PRICE_LINK = PRICE.plan_business_founding;   // Riyeser Link Chat comes with Business Suite
  const PRICE_EXTRA_USER = PRICE.extra_user;   // each user after the 5 included, a month, per plan
  const STORAGE_GB = { link: 20 };   // Riyeser Link Chat files per business (the database enforces it: link_storage_limit)
  const GB = 1073741824;
  const usd = (n) => `US$${n % 1 ? n.toFixed(2) : n}`;
  const MSG_MAX = 4000;   // the longest message (messages.body in team-chat.sql); longer text goes as a .txt file (S9)
  // This page's own folder (/link/ or the old /team/), so signing out and the demo stay where they are.
  const HERE = location.pathname.replace(/[^/]*$/, '') || '/link/';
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
    if (/Email not confirmed/i.test(m)) return 'Please confirm your email first: open the link we emailed you, then sign in.';
    if (/already registered/i.test(m)) return 'There\'s already an account with that email. Sign in instead.';
    if (/Password should be/i.test(m)) return 'Choose a password of at least 8 characters.';
    if (/should be different from the old|same_password/i.test(m + ' ' + code)) return 'That\'s the password you have now. Choose a different one.';
    // Supabase's sender stops after a few emails an hour ("email rate limit exceeded"), or can't send at all
    if (/email rate limit|over_email_send_rate_limit|error sending .*email|email_send|smtp/i.test(m + ' ' + code)) return 'We couldn\'t send the email just now. Try again in a few minutes or contact info@riyeser.com';
    if (/over_request_rate_limit|request rate limit|for security purposes, you can only request/i.test(m + ' ' + code)) return 'Too many tries just now. Wait a minute, then try again.';
    if (/friendly name .* already exists|mfa_factor_name_conflict/i.test(m + ' ' + code)) return 'Two-step sign-in couldn\'t start just now. Close this box and press Enable two-factor authentication again.';
    if (/Signups not allowed/i.test(m)) return 'New accounts aren\'t open yet. Ask Riyeser to turn on sign-ups.';
    if (/Invalid TOTP|mfa_verification_failed|expired/i.test(m)) return 'That code isn\'t right. Type the 6 numbers your authenticator app shows now (they change every 30 seconds).';
    if (/created_by_fkey|JWT|sub claim/i.test(m)) return 'Your sign-in has ended. Sign out, then sign in again.';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'Can\'t reach Riyeser Link Chat. Check your internet connection and try again.';
    if (/messages_body_check/i.test(m)) return `That message is too long. Messages can be up to ${MSG_MAX.toLocaleString('en')} characters: send long text as a file.`;
    if (/PGRST202|Could not find the function/i.test(m)) return 'This part of Riyeser is still being switched on. Use Get help for now.';
    return m;
  };

  // ------------------------------------------------------------------ the online service (Supabase)
  function onlineBackend() {
    const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, storageKey: 'riyeser.team.session' } });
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
      // The browser can remember a sign-in for an account that was since removed: ask the server, and sign out if it's gone.
      // (Asked at the same time as the account's businesses, S4.)
      async stillThere() {
        const { error } = await sb.auth.getUser();
        if (error && [401, 403, 404].includes(error.status)) { await sb.auth.signOut({ scope: 'local' }).catch(() => {}); S.signedOutNote = true; return false; }
        return true;
      },
      onAuth(fn) { sb.auth.onAuthStateChange((ev, s) => fn(ev, s)); },
      // A new password: from the reset link, or Change password. Every other sign-in of this account (other devices) ends.
      async setPassword(password) { ok(await sb.auth.updateUser({ password })); await sb.auth.signOut({ scope: 'others' }).catch(() => {}); },
      // Change password asks for the current one: checked with a separate, throwaway sign-in so this page's own stays as it is.
      async checkPassword(email, password) {
        const c = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'riyeser.pwcheck' } });
        const r = await c.auth.signInWithPassword({ email, password });
        if (r.error) { if (/Invalid login/i.test(r.error.message || '')) throw new Error('Your current password isn\'t right.'); throw r.error; }
        await c.auth.signOut({ scope: 'local' }).catch(() => {});
      },
      async signIn(email, password) { return ok(await sb.auth.signInWithPassword({ email, password })); },
      async signUp(email, password, details) {
        // details (name, contact, optional business) are kept with the account and used to set it up after the email is confirmed
        return ok(await sb.auth.signUp({ email, password, options: { data: details ? { riyeser_signup: details } : {}, emailRedirectTo: location.origin + location.pathname + location.search } }));
      },
      async resetPassword(email) { return ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); },
      // Customer experience (2 Dec 2026): sign up first, set up after the email is confirmed (one business, exactly once)
      async resendSignup(email) { return ok(await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: location.origin + location.pathname + location.search } })); },   // keeps ?join=CODE
      async publishedPrices() { return ok(await sb.rpc('published_prices')); },
      async provisionSignup() { return ok(await sb.rpc('provision_signup')); },
      async subscription(ws) { return ok(await sb.rpc('my_subscription', { ws })); },
      async products(ws) { return ok(await sb.rpc('my_products', { ws })); },   // "Your products" (programs without Central, 9 Dec 2026)
      async startPlanTrial(ws, plan) { return ok(await sb.rpc('start_plan_trial', { ws, pl: plan })); },
      async emailMeDownload() { return ok(await sb.rpc('email_me_download')); },
      // S3: a help request without signing in (a ticket; the reply comes by email)
      async guestTicket(name, email, topic, subject, message) { return ok(await sb.rpc('guest_ticket', { your_name: name, your_email: email, help_topic: topic, help_subject: subject, message })); },
      async signOut() { if (sub) sb.removeChannel(sub); if (sub2) sb.removeChannel(sub2); await sb.auth.signOut(); },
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
      // S7: just the number waiting, for owners and admins before two-step sign-in (null: an older database)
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
      // Your own sign-in email: Supabase emails a link to confirm the change
      async changeEmail(email) { ok(await sb.auth.updateUser({ email }, { emailRedirectTo: location.origin + location.pathname })); },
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
      // Two-step sign-in off for customers (owner, 7 Dec 2026; team-chat.sql two_step_required()): false = never ask for a code.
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
        if (!f) throw new Error('Enable two-factor authentication first (Settings, Sign-in and security).');
        ok(await sb.auth.mfa.challengeAndVerify({ factorId: f.id, code }));
      },
      async unenrol(factorId) { ok(await sb.auth.mfa.unenroll({ factorId })); },
      // Easier two-step sign-in (team-chat.sql "Easier two-step"; the emailed code through the two-step-email function)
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
      async joinTeam(code, you) { return ok(await sb.rpc('join_team', { code, your_name: you })); },
      async newInvite(ws) { return ok(await sb.rpc('new_invite_code', { ws })); },
      async people(ws) { return ok(await sb.from('members').select('user_id, display_name, role, job_role, extension').eq('workspace_id', ws).order('display_name')); },
      async channels(ws) {
        // archived channels come too (the list shows them under Archived, read-only)
        const chans = ok(await sb.from('channels').select('id, kind, name, topic, created_by, archived').eq('workspace_id', ws).order('name'));
        const dms = chans.filter((c) => c.kind !== 'channel').map((c) => c.id);
        const cm = dms.length ? ok(await sb.from('channel_members').select('channel_id, user_id').in('channel_id', dms)) : [];
        return chans.map((c) => ({ ...c, people: cm.filter((x) => x.channel_id === c.id).map((x) => x.user_id) }));
      },
      async createChannel(ws, uid, name, topic) {
        return ok(await sb.from('channels').insert({ workspace_id: ws, kind: 'channel', name, topic: topic || null, created_by: uid }).select('id').single()).id;
      },
      async createPrivate(ws, name, topic, people) {
        return ok(await sb.rpc('create_private_channel', { ws, channel_name: name, channel_topic: topic || '', people }));
      },
      async setPeople(ch, add, remove) { ok(await sb.rpc('set_channel_people', { ch, add_people: add, remove_people: remove })); },
      async leave(ch, uid) { ok(await sb.from('channel_members').delete().eq('channel_id', ch).eq('user_id', uid)); },
      // The channel menu. channelPrefs is null on a database without this release's team-chat.sql (Mute, Leave and the
      // rest then hide). The database checks who may rename, change the topic or archive, and protects #general.
      async channelPrefs(_ws, uid) {
        const r = await soft(sb.from('channel_prefs').select('channel_id, muted, muted_until, left_at').eq('user_id', uid));   // muted_until: part 2
        return r !== null ? r : soft(sb.from('channel_prefs').select('channel_id, muted, left_at').eq('user_id', uid));
      },
      async renameChannel(ch, name, topic) { ok(await sb.rpc('channel_rename', { ch, new_name: name, new_topic: topic })); },
      async archiveChannel(ch, on) { ok(await sb.rpc('channel_archive', { ch, archive: !!on })); },
      // until: undefined = until turned back on (or a database without channel_mute_until); else an ISO time, or null for "until I turn it back on"
      async muteChannel(ch, on, until) {
        if (on && until !== undefined) {
          const r = await sb.rpc('channel_mute_until', { ch, until_at: until });
          if (!r.error) return true; if (!missing(r.error)) throw r.error;
        }
        ok(await sb.rpc('channel_mute', { ch, mute_on: !!on })); return !on || until == null;
      },
      async leaveChannel(ch) { ok(await sb.rpc('channel_leave', { ch })); },
      async rejoinChannel(ch) { ok(await sb.rpc('channel_rejoin', { ch })); },
      async openDm(ws, person) { return ok(await sb.rpc('open_dm', { ws, person })); },
      async messages(ch) {
        const rows = ok(await sb.from('messages').select('*').eq('channel_id', ch).order('created_at', { ascending: false }).limit(200));
        return rows.reverse();
      },
      async send(ws, ch, body, files) { return ok(await sb.from('messages').insert({ workspace_id: ws, channel_id: ch, body, ...(files && files.length ? { files } : {}) }).select('*').single()); },
      // ---- the Link workspace: your look (kept with your account), presence, reactions, pins, files, search
      async savePrefs(p) {
        const u = (ok(await sb.auth.getUser()) || {}).user || {}; const cur = (u.user_metadata || {}).riyeser_prefs;
        const r = ok(await sb.auth.updateUser({ data: { riyeser_prefs: { ...(cur && typeof cur === 'object' ? cur : {}), ...p } } }));
        return (r && r.user) || null;
      },
      async presence(ws) { return soft(sb.rpc('link_presence', { ws })); },
      async setPresence(ws, p) {
        const r = await sb.rpc('link_status_set', { ws, st: p.status, manual_choice: p.manual || null, custom: p.text || '', on_a_call: !!p.on_call, until_at: p.until || null });
        if (!r.error || !/PGRST202|Could not find|schema cache/i.test(String(r.error.message || r.error.code))) return ok(r);
        // a database before "your status": At lunch and Unavailable are Away there, with no "until"
        const old = (x) => (x === 'lunch' || x === 'unavailable' ? 'away' : x);
        ok(await sb.rpc('link_presence_set', { ws, st: old(p.status), manual_choice: p.manual ? old(p.manual) : null, custom: p.text || '', on_a_call: !!p.on_call }));
      },
      async reactions(ch) { return soft(sb.from('message_reactions').select('message_id, user_id, emoji').eq('channel_id', ch)); },
      async react(_ws, msg, uid, emoji, on) {
        if (on) ok(await sb.from('message_reactions').insert({ message_id: msg, emoji }));
        else ok(await sb.from('message_reactions').delete().eq('message_id', msg).eq('user_id', uid).eq('emoji', emoji));
      },
      async pins(_ws, uid) { const r = await soft(sb.from('channel_pins').select('channel_id').eq('user_id', uid)); return r && r.map((x) => x.channel_id); },
      async pin(_ws, ch, uid, on) {
        if (on) ok(await sb.from('channel_pins').upsert({ channel_id: ch, user_id: uid }, { onConflict: 'user_id,channel_id', ignoreDuplicates: true }));
        else ok(await sb.from('channel_pins').delete().eq('channel_id', ch).eq('user_id', uid));
      },
      async lastMessages(ws) {
        const rows = ok(await sb.from('messages').select('*').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(300));
        const out = {}; for (const m of rows) if (!out[m.channel_id]) out[m.channel_id] = m; return out;
      },
      async search(ws, q) {
        const like = '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
        return ok(await sb.from('messages').select('*').eq('workspace_id', ws).eq('deleted', false).ilike('body', like).order('created_at', { ascending: false }).limit(20));
      },
      // Files go to the private "link-files" store, in a folder for this business and chat; only people in the chat can get them.
      async upload(ws, ch, file, name) {
        const rnd = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/[^0-9a-f]/gi, '').slice(0, 20);
        const path = `${ws}/${ch}/${rnd}/${name}`;
        ok(await sb.storage.from('link-files').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false }));
        return { path, name, size: file.size, type: file.type || '' };
      },
      async fileUrl(path, name) { return ok(await sb.storage.from('link-files').createSignedUrl(path, 120, { download: name })).signedUrl; },
      // File storage (20 GB with Riyeser Link Chat): null on a database without this release's team-chat.sql.
      async storage(ws) { return soft(sb.rpc('link_storage_json', { ws })); },
      async storageFits(ws, size) { return soft(sb.rpc('link_storage_fits', { ws, size })); },
      liveExtra(ws, fns) {
        if (sub2) sb.removeChannel(sub2);
        sub2 = sb.channel('link-' + ws);
        if (fns.presence) sub2.on('postgres_changes', { event: '*', schema: 'public', table: 'presence', filter: 'workspace_id=eq.' + ws }, (p) => fns.presence(p.new));
        if (fns.reaction) {
          sub2.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions', filter: 'workspace_id=eq.' + ws }, (p) => fns.reaction(p.new));
          sub2.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'message_reactions' }, (p) => fns.reaction(p.old));   // deletes carry only the key
        }
        sub2.subscribe();
      },
      async edit(id, body) { ok(await sb.from('messages').update({ body }).eq('id', id)); },
      async remove(id) { ok(await sb.from('messages').update({ deleted: true, body: '(deleted)' }).eq('id', id)); },
      // M9: when the other person last read a direct message (null on a database without this release's team-chat.sql)
      async dmSeen(ch) { return soft(sb.rpc('dm_seen', { ch })); },
      async markRead(ch, uid) { await sb.from('reads').upsert({ channel_id: ch, user_id: uid, last_read_at: new Date().toISOString() }); },
      async unread(ws) { const r = ok(await sb.rpc('unread_counts', { ws })); return Object.fromEntries(r.map((x) => [x.channel_id, Number(x.unread)])); },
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
      async setExtension(ws, person, ext) { ok(await sb.rpc('set_extension', { ws, person, ext })); },
      // Ring groups (who answers each branch number and each group's own number). null on a database without them yet.
      async ringGroups(ws) { return soft(sb.rpc('ring_groups_list', { ws })); },
      async ringGroupSave(ws, grp, info, people) { return ok(await sb.rpc('ring_group_save', { ws, grp: grp || null, info, people })); },
      async ringGroupDelete(ws, grp) { ok(await sb.rpc('ring_group_delete', { ws, grp })); },
      async ringGroupsConfirm(ws) { return ok(await sb.rpc('ring_groups_confirm', { ws })); },
      async ringPlan(ws, grp) { return soft(sb.rpc('ring_group_plan', { ws, grp })); },
      async signal(ws, call, to, kind, payload) {
        ok(await sb.from('call_signals').insert({ workspace_id: ws, call_id: call, to_user: to, kind, payload: payload || null }));
      },
      async tidyCall(call) { await sb.from('call_signals').delete().eq('call_id', call); },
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
        // Signed in: always with the person's sign-in, status too (OWNER-PAYOFF: the function shows practice mode only to HQ's owner)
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
      // Riyeser Link Office (desk phones). null = the database hasn't had this release's team-chat.sql yet.
      async linkStatus(ws) { try { return ok(await sb.rpc('link_status', { ws })); } catch (e) { if (/PGRST202|Could not find the function|schema cache/i.test(e.message || '')) return null; throw e; } },
      async linkCommand(ws, office, kind, data) { return ok(await sb.rpc('link_command', { ws, office_id: office, kind, data: data || {} })); },
      async linkCommandState(id) { return ok(await sb.rpc('link_command_state', { command: id })); },
      async linkRevealTake(id) { return ok(await sb.rpc('link_reveal_take', { command: id })); },
      // My phone (everyone): null = the database hasn't had this release's team-chat.sql yet
      async linkMyPhone(ws) { try { return ok(await sb.rpc('link_my_phone', { ws })); } catch (e) { if (/PGRST202|Could not find the function|schema cache/i.test(e.message || '')) return null; throw e; } },
      async linkMyReveal(ws, key) { return ok(await sb.rpc('link_my_reveal', { ws, pub_key: key })); },
      async linkMyDnd(ws, on) { return ok(await sb.rpc('link_my_dnd', { ws, dnd_on: !!on })); },
      async linkSupport(ws, allow) { return ok(await sb.rpc(allow ? 'link_support_allow' : 'link_support_end', { ws })); },
      // The Riyeser relay (sites on different internet connections, phones at home, TURN for calls). null = the
      // database hasn't had this release's team-chat.sql yet.
      async linkRelayStatus(ws) { try { return ok(await sb.rpc('link_relay_status', { ws })); } catch (e) { if (/PGRST202|Could not find the function|schema cache/i.test(e.message || '')) return null; throw e; } },
      async linkRelaySet(ws, on) { return ok(await sb.rpc('link_relay_set', { ws, enabled: !!on })); },
      async linkRelayRevoke(ws, office, allow) { return ok(await sb.rpc('link_relay_revoke', { ws, office_id: office, allow: !!allow })); },
      async linkRelayDeviceAdd(ws, ext, label) { return ok(await sb.rpc('link_relay_device_add', { ws, extension: String(ext), label: label || '' })); },
      async linkRelayDeviceRemove(ws, id) { return ok(await sb.rpc('link_relay_device_remove', { ws, device: id })); },
      // 1.3.1: change or remove the relay PC (two-step sign-in), and a set-up code for a new relay PC
      async linkRelayManage(ws, relay, action, confirm) { return ok(await sb.rpc('link_relay_manage', { ws, relay_id: relay, action, confirm: !!confirm })); },
      async linkRelayEnrollCode(ws, region, replaces, host) { return ok(await sb.rpc('link_relay_enroll_code', { ws, region: region || '', replaces: replaces || null, host: host || null })); },
      async linkRelayTurn(ws) { try { return ok(await sb.rpc('link_relay_turn', { ws })); } catch (e) { if (/PGRST202|Could not find the function|schema cache/i.test(e.message || '')) return null; throw e; } },
      // Management › Connections: the api_* functions (owners and admins with two-step sign-in). On a database without
      // them the error is PGRST202 and the page says Connections aren't set up yet.
      async conn(fn, args) { return ok(await sb.rpc(fn, args)); },
      async requestRefund(ws, r) { return ok(await sb.rpc('request_refund', { ws, for_what: r.for_what, period: r.period, invoice_ref: r.invoice_ref,
        amount: r.amount, currency: r.currency, reason_category: r.reason_category, explanation: r.explanation, ticket: null })); },
      onSignals(uid, fn) {
        sb.channel('calls-' + uid)
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_signals', filter: 'to_user=eq.' + uid }, (p) => fn(p.new))
          .subscribe();
      },
      live(ws, onChange) {
        if (sub) sb.removeChannel(sub);
        sub = sb.channel('team-' + ws)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: 'workspace_id=eq.' + ws }, (p) => onChange(p.new))
          .subscribe();
      },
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
    // easier two-step (made up): Sam's laptop is trusted, 7 backup codes left, and Alex signed in with an emailed code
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
    // Ring groups: each branch's number with the people who were in the branch (an upgraded business: "check these"),
    // and a branch added in the demo starts with nobody chosen.
    const rgs = brs.map((b) => ({ id: 'g-' + b.id.slice(2), branch_id: b.id, name: b.name, extension: b.extension, strategy: 'all', ring_seconds: 15, timeout_seconds: 30,
      fallback: 'missed', fallback_group: null, fallback_user: null, needs_review: true, next: 0, members: b.people.map((user_id) => ({ user_id })) }));
    const syncRgs = () => { for (const b of brs) { const g = rgs.find((x) => x.branch_id === b.id);
      if (g) Object.assign(g, { name: b.name, extension: b.extension });
      else rgs.push({ id: 'g-' + b.id.slice(2), branch_id: b.id, name: b.name, extension: b.extension, strategy: 'all', ring_seconds: 15, timeout_seconds: 30, fallback: 'missed', fallback_group: null, fallback_user: null, needs_review: false, next: 0, members: [] }); } };
    const rgJson = (g) => ({ id: g.id, branch_id: g.branch_id, name: g.name, extension: g.extension, strategy: g.strategy, ring_seconds: g.ring_seconds, timeout_seconds: g.timeout_seconds,
      fallback: g.fallback, fallback_group: g.fallback_group, fallback_user: g.fallback_user, needs_review: g.needs_review,
      members: g.members.map((x) => { const q = x.user_id && ppl.find((y) => y[0] === x.user_id); return x.user_id ? (q ? { user_id: x.user_id, name: q[1], extension: q[3] == null ? null : String(q[3]) } : null) : { phone_ext: x.phone_ext, name: x.phone_name || 'Desk phone ' + x.phone_ext, extension: x.phone_ext }; }).filter(Boolean) });
    // Calls in the demo travel between browser tabs (open the demo again with ?demo&as=u-sam to be Sam).
    const bus = 'BroadcastChannel' in window ? new BroadcastChannel('riyeser-team-demo-calls') : null;
    const online = new Set([AS]); let onSig = null; let onPres = null;
    const now = Date.now(); const ago = (m) => new Date(now - m * 60000).toISOString();
    // Who's around in the demo. Other demo tabs (?demo&as=u-sam) tell each other their real status.
    const pres = { 'u-sam': { user_id: 'u-sam', status: 'available', custom_text: '', on_call: false, fresh: true },
      'u-jordan': { user_id: 'u-jordan', status: 'available', custom_text: '', on_call: false, desk_call: true, fresh: true },   // on a desk phone call
      'u-alex': { user_id: 'u-alex', status: 'away', custom_text: '', on_call: false, away_since: ago(10), fresh: true },
      'u-ana': { user_id: 'u-ana', status: 'lunch', manual: 'lunch', custom_text: '', on_call: false, until_at: new Date(now + 40 * 60000).toISOString(), fresh: true },
      'u-me': { user_id: 'u-me', status: 'available', custom_text: 'In the office today', on_call: false, fresh: true } };
    let myPres = null;
    if (bus) {
      bus.onmessage = (e) => { const m = e.data || {};
        if (m.hello) { online.add(m.hello); if (!m.reply) bus.postMessage({ hello: AS, reply: true }); if (myPres) bus.postMessage({ presence: myPres }); return; }
        if (m.presence) { pres[m.presence.user_id] = { ...m.presence, fresh: m.presence.status !== 'offline' }; if (onPres) onPres(pres[m.presence.user_id]); return; }
        if (m.to === AS && onSig) onSig(m); };
      bus.postMessage({ hello: AS });
      addEventListener('pagehide', () => { if (myPres) bus.postMessage({ presence: { ...myPres, status: 'offline', on_call: false } }); });
    }
    const chans = [{ id: 'c-general', kind: 'channel', name: 'general', topic: 'Everyone in the team', people: [], created_by: 'u-me' },
      { id: 'c-jobs', kind: 'channel', name: 'jobs', topic: 'Jobs, bookings and what\'s on today', people: [], created_by: 'u-jordan' },
      { id: 'c-office', kind: 'channel', name: 'office', topic: 'Invoices, bills and paperwork', people: [], created_by: 'u-me' },
      { id: 'c-exec', kind: 'private', name: 'executives', topic: 'Owners and managers only', people: ['u-me', 'u-sam'], created_by: 'u-me' },
      { id: 'd-sam', kind: 'dm', name: null, topic: null, people: ['u-me', 'u-sam'] },
      { id: 'd-alex', kind: 'dm', name: null, topic: null, people: ['u-me', 'u-alex'] }];
    let n = 0; const msg = (ch, u, body, m) => ({ id: 'm' + (++n), channel_id: ch, workspace_id: ws, user_id: u, body, created_at: ago(m), edited_at: null, deleted: false });
    const msgs = [
      msg('c-general', 'u-sam', 'Morning all ☀️ Toolbox talk at 7:15 in the yard.', 1500),
      msg('c-general', 'u-alex', 'Van 2 is booked in for a service Thursday, so I\'ll take van 3.', 1480),
      msg('c-jobs', 'u-me', 'New job: Booking 12 for Jo Smith, hot water service at 4 Elm St, 10:00 today. @Jordan can you take it?', 95),
      msg('c-jobs', 'u-jordan', 'On it 👍 Heading there after the Harbour Cafe call-out.', 90),
      msg('c-jobs', 'u-jordan', 'Booking 12 done. Old unit removed, new 315L installed and tested. Photos in As Built.', 18),
      msg('c-office', 'u-sam', 'INV-1047 from Sample Customer Pty Ltd is 4 days overdue ($880). I\'ll give them a call.', 60),
      msg('c-office', 'u-sam', 'They paid! INV-1047 is cleared ✅', 8),
      msg('c-exec', 'u-sam', 'Q3 numbers are in. Margins up 4% on last quarter. Can we talk pricing for next year on Friday?', 240),
      msg('d-sam', 'u-sam', 'Can you approve the timesheets before 3? Pay run goes tonight.', 30),
      msg('d-alex', 'u-alex', 'Back from the yard in 20 min, then I\'ll call the supplier.', 12),
      msg('c-general', 'u-me', 'Morning team 👋 Quick update: the Hill Rd fit-out is on track. Please post your site notes by 4pm.', 50),
      msg('c-general', 'u-jordan', 'Got it. I\'ll send the final test results this afternoon.', 44),
      { ...msg('c-jobs', 'u-jordan', 'Job sheet for Booking 12, signed by the customer.', 16), files: [{ path: 'demo/c-jobs/sample/Job_12_sheet.pdf', name: 'Job_12_sheet.pdf', size: 188416, type: 'application/pdf' }] },
      msg('c-general', 'u-sam', 'Site visit tomorrow at 8am. Gear is ready and the access team knows we\'re coming ✅', 6),
      msg('c-general', 'u-sam', 'Bring your hard hats and hi-vis, please.', 5)];
    const read = { 'c-general': ago(10), 'c-jobs': ago(92), 'c-office': ago(61), 'c-exec': ago(200), 'd-sam': ago(40), 'd-alex': ago(60) };
    // reactions, pinned chats and files in the demo
    const rx = [['m1', 'u-alex', '👍'], ['m1', 'u-jordan', '👍'], ['m1', 'u-sam', '🎉'], ['m4', 'u-me', '👍'], ['m5', 'u-sam', '✅'], ['m5', 'u-alex', '✅'], ['m5', 'u-me', '🎉'],
      ['m7', 'u-me', '🎉'], ['m7', 'u-jordan', '🎉'], ['m7', 'u-alex', '❤️'], ['m11', 'u-sam', '👍'], ['m11', 'u-alex', '👍'], ['m11', 'u-jordan', '👍'], ['m11', 'u-ana', '🎉'],
      ['m14', 'u-jordan', '✅']].map(([message_id, user_id, emoji]) => ({ message_id, user_id, emoji }));
    let pinned = ['c-jobs', 'd-sam']; let onRx = null;
    // the channel menu in the demo: owner (You) and admin (Sam) manage every channel they can see; others only the ones they made
    const dprefs = {};
    const dchan = (ch) => { const c = chans.find((x) => x.id === ch && (x.kind === 'channel' || x.people.includes(AS))); if (!c) throw new Error('That channel isn\'t there any more.'); return c; };
    const dgen = (c) => c.kind === 'channel' && c.name === 'general';
    const dmanage = (c) => c.kind !== 'dm' && (c.created_by === AS || AS === 'u-me' || AS === 'u-sam');
    // a line in the chat for each change, like the database's channel_note ("You renamed #office to #paper-work")
    const dhist = []; const dlog = (action, details) => dhist.push({ id: 100 + dhist.length, at: new Date().toISOString(), actor: AS, action, details });
    const dnote = (c, kind, details, body) => { const act = { rename: 'channel.rename', topic: 'channel.topic', archive: 'channel.archive', unarchive: 'channel.unarchive', add: 'channel.members', remove: 'channel.members' }[kind];
      if (act) dlog(act,
        kind === 'rename' ? { name: '#' + details.now, was: '#' + details.was } : kind === 'add' || kind === 'remove' ? { name: c.name, [kind === 'add' ? 'added' : 'removed']: details.people.map(dname) }
          : kind === 'topic' ? { name: '#' + c.name, topic: details.topic } : { name: '#' + c.name }); const m = msg(c.id, AS, body, 0); m.created_at = new Date().toISOString(); m.system = { ...details, kind }; msgs.push(m); if (listener) listener({ ...m }); };
    const dname = (u) => (ppl.find((q) => q[0] === u) || [u, u])[1];
    const files = { 'demo/c-jobs/sample/Job_12_sheet.pdf': 'data:text/plain;charset=utf-8,' + encodeURIComponent('A sample job sheet from the Riyeser Link Chat demo.') };
    let listener = null;
    // a message Riyeser started (from HQ's "Message customer"): it waits for the customer's reply
    const tix = [{ id: 't0', ref: 'T-10230', topic: 'other', subject: 'Welcome to Riyeser', status: 'waiting_customer', who_acts: 'customer', mine: true, from_riyeser: true, business: 'Sample Plumbing',
      created_at: ago(300), updated_at: ago(300), read: '', messages: [{ id: 1, staff: true, mine: false, from: 'Riyeser Support', body: 'Hi! We\'re here if you need a hand setting up Riyeser Central or bringing your customers across. Just reply here.', at: ago(300) }] }];
    const refs = [];
    const lo = { office_id: 'lo-demo', pc_name: 'OFFICE-PC', version: '1.2.3', state: 'running', addresses: ['192.168.1.20'], sip_port: 5060, address_stable: true, pc_mac: '3C:52:82:1A:2B:3C',
      licence: { active: true, state: 'trial', text: 'Free trial · 74 days left' }, first_seen: ago(20000), last_seen: ago(1),
      counts: { people: 4, groups: 2, phones_assigned: 3, phones_connected: 2, new_phones: 1, calls_in_progress: 0, calls_made: 12 },
      phones: [{ mac: '0015654a1b2c', vendor: 'Yealink', model: 'T31P', extension: '101', assigned: true, registered: true, last_registered: ago(0), ip: '192.168.1.31', name: 'Front desk', location: 'Head office', provisioned_at: ago(2000) },
        { mac: '0015654a1b2d', vendor: 'Yealink', model: 'T33G', extension: '102', assigned: true, registered: true, last_registered: ago(0), ip: '192.168.1.32', name: 'Manager', location: 'Head office', provisioned_at: ago(2000) },
        { mac: '000b82c1d2e3', vendor: 'Grandstream', model: 'GRP2601P', extension: '201', assigned: true, registered: false, last_registered: ago(300), ip: '192.168.1.41', name: 'Workshop', location: 'Lautoka branch', provisioned_at: ago(2000) },
        { mac: '0015657d8e9f', vendor: 'Yealink', model: 'T31P', extension: null, assigned: false, registered: false, last_registered: null, ip: '192.168.1.44' },
        { mac: '000b82c1d2f0', vendor: 'Grandstream', model: 'GRP2602P', extension: null, assigned: false, registered: false, last_registered: null, ip: '192.168.1.45' }],
      extensions: [{ extension: '100', name: 'Head office', type: 'group', members: 2 }, { extension: '101', name: 'You', type: 'person', registered: 1, desk_phones: 1, app_users: 0, dnd: false },
        { extension: '150', name: 'Reception', type: 'person', registered: 1, desk_phones: 1, app_users: 0, dnd: false },
        { extension: '102', name: 'Sam Taylor', type: 'person', registered: 2, desk_phones: 1, app_users: 1, dnd: false }, { extension: '200', name: 'Lautoka branch', type: 'group', members: 2 },
        { extension: '201', name: 'Jordan Lee', type: 'person', registered: 0, desk_phones: 1, app_users: 0, dnd: false }, { extension: '202', name: 'Alex Nguyen', type: 'person', registered: 0, desk_phones: 0, app_users: 0, dnd: true }] };
    const loCmds = {}; const loPw = {}; let loN = 0; let loSupport = null;
    // Link Office 1.2.3 in the demo: many phones at once, and each phone's page (the office's summary comes back)
    const demoPhones = (kind, data, mac) => {
      const B = window.LinkBulk; const VN = { yealink: 'Yealink', grandstream: 'Grandstream', snom: 'Snom', polycom: 'Polycom' };
      const ph = (m) => lo.phones.find((x) => x.mac === m); const person = (e) => lo.extensions.find((x) => x.extension === String(e) && x.type === 'person');
      const newExt = (name, start) => { const [e] = B.nextFree(start || 201, lo.extensions.map((x) => x.extension)); lo.extensions.push({ extension: e, name, type: 'person', shared: true, registered: 0, desk_phones: 0, app_users: 0, dnd: false }); lo.extensions.sort((a, b) => a.extension.localeCompare(b.extension)); return e; };
      const give = (p, e) => { Object.assign(p, { assigned: true, ignored: false, extension: e }); setTimeout(() => { p.provisioned_at = new Date().toISOString(); }, 4000); setTimeout(() => { p.registered = true; p.last_registered = new Date().toISOString(); }, 9000); };
      const done = []; const skipped = []; const failed = []; const out = (verb, extra = '') => ({ status: 'done', done_at: new Date().toISOString(), result: { summary: B.summary({ verb, done: done.length, skipped, failed }).replace(/\.$/, `${extra}.`), done: done.length, skipped, failed } });
      if (kind === 'phone_settings') { const p = ph(mac); if (!p || !p.assigned) return { status: 'failed', error: 'Give the phone to someone first.' }; p.settings = B.cleanSettings((p.vendor || '').toLowerCase(), data.settings).settings; return { status: 'done', result: { applied: Object.keys(p.settings) } }; }
      if (kind === 'phone_action') {
        const p = ph(mac); if (!p) return { status: 'failed', error: 'That phone isn\'t on the list.' };
        if (data.action === 'find' && !p.registered) return { status: 'failed', error: 'That phone isn\'t connected right now, so it can\'t ring.' };
        if (data.action === 'ignore') p.ignored = true; if (data.action === 'unignore') p.ignored = false;
        if (data.action === 'remove') lo.phones = lo.phones.filter((x) => x !== p);
        if (data.action === 'move') give(p, data.extension || newExt(data.shared_name));
        return { status: 'done' };
      }
      const act = data.action; let start = Number(data.start) || 201;
      if (act === 'add') {
        const pv = B.preview(data.rows || [], { phones: lo.phones.filter((p) => p.assigned).map((p) => ({ mac: p.mac, ext: p.extension })), found: lo.phones.filter((p) => !p.assigned).map((p) => ({ mac: p.mac })),
          people: lo.extensions.filter((x) => x.type === 'person').map((x) => ({ ext: x.extension, name: x.name })), used: lo.extensions.map((x) => x.extension), start, auto: data.auto, shared: data.shared });
        for (const r of pv.rows) {
          if (r.state === 'skip') { skipped.push({ mac: r.mac, why: r.dup ? 'duplicates' : 'already added' }); continue; }
          if (r.state === 'error') { failed.push({ mac: r.macText, why: r.notes[0] }); continue; }
          const p = ph(r.mac) || (lo.phones.push({ mac: r.mac, vendor: VN[r.vendor] || r.vendorName || '', model: r.model.replace(/^\S+\s*/, '') || '', extension: null, assigned: false, registered: false, last_registered: null, ip: null }), ph(r.mac));
          Object.assign(p, { name: r.name || p.name || '', location: r.location || p.location || '' });
          if (r.ext) give(p, r.newExt && !person(r.ext) ? (lo.extensions.push({ extension: r.ext, name: r.extName, type: 'person', shared: !r.person, registered: 0, desk_phones: 0, app_users: 0, dnd: false }), r.ext) : r.ext);
          done.push(r.mac);
        }
        return out('Added');
      }
      for (const m of data.macs || []) {
        const p = ph(m); if (!p) { skipped.push({ mac: m, why: 'not on the list' }); continue; }
        if ((act === 'give' || act === 'shared') && p.assigned) { skipped.push({ mac: m, why: 'already given to someone' }); continue; }
        if (act === 'give') { const e = (data.to || {})[m] || (data.auto ? newExt(p.name || `Phone ${start}`, start) : null); if (!e) { skipped.push({ mac: m, why: 'no person chosen' }); continue; } if (data.auto) start = Number(e) + 1; give(p, e); }
        if (act === 'shared') { const e = newExt(p.name || p.location || `Shared phone ${start}`, start); start = Number(e) + 1; give(p, e); }
        if (act === 'ignore') { if (p.assigned) { skipped.push({ mac: m, why: 'given to someone (take it back first)' }); continue; } p.ignored = true; }
        if (act === 'unignore') p.ignored = false;
        if (act === 'unassign') { if (!p.assigned) { skipped.push({ mac: m, why: 'not given to anyone' }); continue; } lo.phones = lo.phones.filter((x) => x !== p); }
        if (act === 'remove') lo.phones = lo.phones.filter((x) => x !== p);
        if (act === 'location') p.location = data.location || '';
        if ((act === 'restart' || act === 'resync') && !p.ip) { skipped.push({ mac: m, why: 'not on the network now' }); continue; }
        done.push(m);
      }
      lo.extensions.forEach((x) => { x.desk_phones = lo.phones.filter((p) => p.assigned && p.extension === x.extension).length; });
      const VERB = { give: 'Gave out', shared: 'Added as shared', ignore: 'Ignored', unignore: 'Brought back', restart: 'Restarted', resync: 'Re-sent settings to', unassign: 'Took back', remove: 'Removed', location: 'Moved' };
      return out(VERB[act] || 'Changed', act === 'location' ? ` to ${data.location || 'no location'}` : '');
    };
    const demoRelay = { enabled: false, admin: true, api: 2, relays: [{ id: 'syd1', host: 'relay.riyeser.com', region: 'Sydney', online: true, priority: 1 }, { id: 'mel1', host: 'relay2.riyeser.com', region: 'Melbourne', online: true, priority: 2 }],
      manage: [{ id: 'syd1', host: 'relay.riyeser.com', region: 'Sydney', online: true, priority: 1, managed: true, last_seen: new Date().toISOString(), version: '1.1.0' }, { id: 'mel1', host: 'relay2.riyeser.com', region: 'Melbourne', online: true, priority: 2, shared: true, last_seen: new Date().toISOString(), version: '1.1.0' }],
      offices: [{ office_id: 'lo-demo-suva', pc_name: 'SUVA-OFFICE', relay: { state: 'off' }, revoked: false }, { office_id: 'lo-demo-nadi', pc_name: 'NADI-BRANCH', relay: { state: 'off' }, revoked: false }], devices: [] };
    // Demo file storage and Riyeser Link Chat. sessionStorage 'riyeser.demo.storage': 'nearly' = 85% of the 20 GB, 'full' = 1 MB
    // left, 'off' = Riyeser Link Chat paused (its 30 days over, not paid: chat read-only).
    const demoStore = (() => { let k = ''; try { k = sessionStorage.getItem('riyeser.demo.storage') || ''; } catch { /* private window */ }
      return k === 'full' ? { used: 20 * GB - 1048576, limit: 20 * GB, plus: true } : k === 'nearly' ? { used: 17 * GB, limit: 20 * GB, plus: true }
        : k === 'off' ? { used: 1.2 * GB, limit: 20 * GB, plus: false } : { used: 1.2 * GB, limit: 20 * GB, plus: true }; })();
    // Management › Connections in the demo: sample keys, post box, request log and webhooks (this browser only)
    const cn = (() => {
      const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
      const key = (id, name, kind, mode, scopes, origins, used) => ({ id, name, kind, mode, scopes, prefix: `rk_${kind === 'widget' ? 'pub_' : ''}${mode}_${hex(4)}…`, allowed_origins: origins, allowed_ips: [],
        created_at: ago(60 * 24 * 12), created_by_name: 'You', last_used_at: used, revoked_at: null, status: 'active', requests_24h: used ? 38 : 0 });
      const st = { keys: [key('k1', 'Website booking form', 'widget', 'live', ['availability:read', 'bookings:write', 'enquiries:write'], ['https://www.sampleplumbing.test'], ago(4)),
          key('k2', 'Online shop', 'secret', 'live', ['catalog:read', 'customers:write', 'orders:write', 'prices:read', 'stock:read'], [], ago(31))],
        hooks: [{ id: 'h1', url: 'https://crm.sampleplumbing.test/hooks/riyeser', events: ['booking.received', 'enquiry.received'], mode: 'live', description: 'Our CRM', active: true, disabled_reason: null,
          secret_hint: 'whsec_…3f9a', created_at: ago(60 * 24 * 9), last_success_at: ago(4), last_failure_at: null, failing_since: null, pending: 0 }],
        inbox: [['booking', 'waiting', 'widget', 'k1', 'Mele Tui', 2, null], ['enquiry', 'done', 'widget', 'k1', 'Ravi Prasad', 50, { reference: 'EQ-311', state: 'received' }],
          ['order', 'done', 'api', 'k2', 'Litia Naca', 180, { reference: 'S-2041', state: 'accepted', message: 'Ready for pick-up after 3 pm.' }],
          ['booking', 'failed', 'widget', 'k1', 'Sam Lee', 600, null, 'Riyeser Bookings was closed on every PC for an hour.'],
          ['booking', 'rejected', 'widget', 'k1', 'Ana Ruiz', 1500, { state: 'slot_taken', message: 'Sorry, that time was just taken.' }, 'The time was booked at the counter.']]
          .map(([kind, status, source, kid, customer_name, m, result, error], i) => ({ id: `ev-${i + 1}`, kind, test: false, status, source, key_name: st0(kid), attempts: status === 'failed' ? 5 : 1, error: error || null,
            result: result || {}, customer_name, taken_by_pc: status === 'done' ? 'Head office PC' : null, created_at: ago(m), updated_at: ago(Math.max(0, m - 1)) })),
        reqs: [] };
      function st0(kid) { return kid === 'k1' ? 'Website booking form' : 'Online shop'; }
      [['GET', '/v1/availability', 200, null], ['GET', '/v1/availability/slots', 200, null], ['POST', '/v1/bookings', 202, null], ['POST', '/v1/bookings', 409, 'slot_not_available'], ['GET', '/v1/prices', 200, null], ['POST', '/v1/orders', 202, null], ['POST', '/v1/orders', 422, 'invalid_payload']]
        .forEach(([method, path, status, code], i) => st.reqs.push({ id: 900 - i, key_id: /orders|prices/.test(path) ? 'k2' : 'k1', key_name: /orders|prices/.test(path) ? 'Online shop' : 'Website booking form', method, path, status, ms: 40 + i * 13, ip: '203.0.113.0', code, at: ago(i * 7 + 2) }));
      const need = () => { if (!mfa.on) throw new Error('Only the business\'s owner or an admin, signed in with two-step sign-in, can manage online connections.'); if (!/^u-(me|sam)$/.test(AS)) throw new Error('Only the business\'s owner or an admin, signed in with two-step sign-in, can manage online connections.'); };
      const find = (id) => { const k = st.keys.find((x) => x.id === id); if (!k) throw new Error('That key isn\'t there.'); return k; };
      const hook = (id) => st.hooks.find((x) => x.id === id);
      return (fn, a) => { need(); const now = new Date().toISOString();
        switch (fn) {
          case 'api_overview': { const box = (s) => st.inbox.filter((x) => x.status === s).length;
            return { keys: { active: st.keys.filter((k) => k.status === 'active').length, revoked: st.keys.filter((k) => k.status !== 'active').length }, inbox: { waiting: box('waiting'), taken: box('taken'), failed: box('failed'), rejected_7d: box('rejected'), done_7d: box('done') },
              published: { catalog_items: 42, stock_items: 40, open_times: 64, staff: 3, catalog_at: ago(20), stock_at: ago(6), availability_at: ago(9) }, webhooks: { active: st.hooks.filter((h) => h.active).length, failing: st.hooks.filter((h) => h.failing_since).length },
              requests_24h: 213, errors_24h: 4, allowed: { any: true, bookings: true, orders: true } }; }
          case 'api_keys_list': return st.keys.map((k) => ({ ...k }));
          case 'api_key_create': { if (!String(a.key_name || '').trim()) throw new Error('Give the key a name (up to 60 letters), like "Website shop".');
            if (a.key_kind === 'widget' && !(a.origins || []).length) throw new Error('Add the website address the widget is on (like https://www.example.com).');
            const raw = `rk_${a.key_kind === 'widget' ? 'pub_' : ''}${a.key_mode}_${hex(24)}`;
            const k = { ...key('k' + Date.now(), a.key_name.trim(), a.key_kind, a.key_mode, [...a.key_scopes].sort(), a.origins || [], null), allowed_ips: a.ips || [], created_at: now, prefix: raw.slice(0, raw.length - 40) + '…' };
            st.keys.unshift(k); return { ...k, key: raw }; }
          case 'api_key_rename': return Object.assign(find(a.key_id), { name: a.key_name });
          case 'api_key_set_access': return Object.assign(find(a.key_id), { allowed_origins: a.origins, allowed_ips: a.ips });
          case 'api_key_revoke': return Object.assign(find(a.key_id), { status: 'revoked', revoked_at: now });
          case 'api_inbox_recent': return st.inbox.filter((x) => !a.status || x.status === a.status).map((x) => ({ ...x }));
          case 'api_inbox_retry': { const e = st.inbox.find((x) => x.id === a.event_id); Object.assign(e, { status: 'waiting', attempts: 0, updated_at: now }); return { id: e.id, status: 'waiting' }; }
          case 'api_requests_list': return st.reqs.filter((r) => !a.key_id || r.key_id === a.key_id).filter((r) => !a.before_id || r.id < a.before_id);
          case 'api_webhooks_list': return st.hooks.map((h) => ({ ...h }));
          case 'api_webhook_create': { const h = { id: 'h' + Date.now(), url: a.url, events: a.events, mode: a.hook_mode, description: a.description, active: true, disabled_reason: null, secret_hint: 'whsec_…' + hex(2), created_at: now, last_success_at: null, last_failure_at: null, failing_since: null, pending: 0 };
            st.hooks.push(h); return { ...h, secret: 'whsec_' + hex(24) }; }
          case 'api_webhook_update': { const h = hook(a.hook_id); if (a.url) h.url = a.url; if (a.events) h.events = a.events; if (a.active !== null && a.active !== undefined) { h.active = a.active; if (a.active) { h.failing_since = null; h.disabled_reason = null; } } return { ...h }; }
          case 'api_webhook_rotate': return { ...hook(a.hook_id), secret: 'whsec_' + hex(24) };
          case 'api_webhook_delete': st.hooks = st.hooks.filter((h) => h.id !== a.hook_id); return null;
          case 'api_webhook_ping': { const h = hook(a.hook_id); (h.log = h.log || []).unshift({ id: 'dl' + Date.now(), event: 'ping', event_id: 'e' + Date.now(), status: 'delivered', attempts: 1, next_at: null, last_status: 200, last_error: null, created_at: now, delivered_at: now }); return { queued: 1 }; }
          case 'api_webhook_deliveries_list': { const h = hook(a.hook_id); return (h.log || []).concat([{ id: 'dl0', event: 'booking.received', event_id: 'ev-1', status: 'delivered', attempts: 1, last_status: 200, last_error: null, created_at: ago(2), delivered_at: ago(2) }]); }
          case 'api_status': return { set_up: true, keys: { active: st.keys.filter((k) => k.status === 'active').length, widget: 1, test: 0 }, webhooks: { active: 1, failing: 0 }, requests_24h: 213, last_request_at: ago(3),
            inbox: { waiting: st.inbox.filter((x) => x.status === 'waiting').length, taken: 0, failed: 1, test_waiting: 0, done_total: 2 },
            published: { catalog_items: 42, catalog_at: ago(20), stock_at: ago(6), availability_at: ago(9) }, sync_pc: { name: 'Head office PC', this_pc: false }, allowed: { any: true, bookings: true, orders: true }, checked_at: now };
          case 'api_send_test': { const e = { id: 'ev-t' + Date.now(), kind: a.kind === 'order' ? 'enquiry' : a.kind, test: true, status: 'waiting', source: 'test', key_name: null, attempts: 0, error: null, result: {},
            customer_name: 'Test Customer (from Riyeser)', taken_by_pc: null, created_at: now, updated_at: now, at: Date.now() }; st.inbox.unshift(e);
            return { id: e.id, kind: e.kind, status: 'waiting', test: true, created_at: now }; }
          case 'api_event_status': { const e = st.inbox.find((x) => x.id === a.event_id); if (!e) throw new Error('That test isn\'t in the post box.');
            if (e.test && e.status === 'waiting' && Date.now() - e.at > 4000) Object.assign(e, { status: 'done', taken_by_pc: 'Head office PC', result: { state: 'received', message: 'Thanks, we\'ll be in touch. (test)' } });
            return { id: e.id, kind: e.kind, status: e.status, test: e.test, result: e.result, taken_by_pc: e.taken_by_pc, created_at: e.created_at, updated_at: now }; }
          // the booking page (riyeser.com/book/…): off until switched on
          case 'booking_page_get': return bpGet();
          case 'booking_page_slug_check': { const v = String(a.slug || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
            if (v.length < 3) return { ok: false, slug: null, message: 'The address needs at least 3 letters or numbers.' };
            if (['admin', 'riyeser', 'book', 'demo', 'help', 'support'].includes(v)) return { ok: false, slug: null, message: `"${v}" is kept for Riyeser. Try your business's name.` };
            if (v === 'harbour-hair') return { ok: false, slug: v, message: `riyeser.com/book/${v} is taken. Try adding your town, like ${v}-suva.` };
            return { ok: true, slug: v, message: null }; }
          case 'booking_page_save': { const x = a.settings || {}; const pg = st.page || (st.page = { slug: 'sample-plumbing', enabled: false, intro: null, colour: '#0e7c86', logo: null, show_prices: true, show_staff: true, show_contact: true });
            if ('slug' in x) { const v = String(x.slug || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); if (v.length < 3) throw new Error('The address needs at least 3 letters or numbers.'); if (v === 'harbour-hair') throw new Error(`riyeser.com/book/${v} is taken. Try another address.`); pg.slug = v; }
            ['enabled', 'colour', 'show_prices', 'show_staff', 'show_contact'].forEach((k) => { if (k in x && x[k] != null) pg[k] = x[k]; });
            if ('intro' in x) pg.intro = String(x.intro || '').trim() || null; if ('logo' in x) pg.logo = x.logo || null;
            pg.updated_at = now; pg.working = pg.enabled; return bpGet(); }
          default: throw new Error(`Could not find the function public.${fn}`);
        }
      };
      function bpGet() { return { page: st.page ? { ...st.page } : null, suggested_slug: st.page ? st.page.slug : 'sample-plumbing', business: { name: 'Sample Plumbing', address: '14 Victoria Parade, Suva', phone: '330 1234' },
        allowed: true, published: { services: 6, open_times: 64, availability_at: ago(9) }, bookings_7d: st.page && st.page.enabled ? 3 : 0 }; }
    })();
    const demoAcc = {}; const demoInv = [{ id: 'i-1', code: 'JOIN-T8VA-2QHK', display_name: 'Ana Kioa', job_role: 'staff', make_admin: false, programs: ['pos'], created_at: ago(30), expires_at: new Date(Date.now() + 6.9 * 864e5).toISOString() }];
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
    const reply = (ch, from, body, ms) => setTimeout(() => { const m = msg(ch, from, body, 0); m.created_at = new Date().toISOString(); msgs.push(m); listener && listener(m); }, ms);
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
      async conn(fn, args) { return cn(fn, args || {}); },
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
        demoInv.unshift(c); return { id: c.id, email: e, link: 'https://riyeser.com/link/?invite=demo-link-not-real', emailed: true, expires_at: c.expires_at, display_name: c.display_name }; },
      async personInviteEdit(f) { const c = demoInv.find((x) => x.id === f.id); if (!c) throw new Error('That invitation isn’t waiting any more.');
        if (f.email && c.email && f.email !== c.email) { c.cancelled_at = new Date().toISOString(); const n = { ...c, id: `i-${Date.now()}`, email: f.email, display_name: f.name, job_role: f.job, make_admin: !!f.admin, programs: f.programs, cancelled_at: null, sent_count: 1, created_at: new Date().toISOString() };
          demoInv.unshift(n); return { replaced: true, id: n.id, email: n.email }; }
        Object.assign(c, { display_name: f.name, job_role: f.job, make_admin: !!f.admin, programs: f.programs }); return { id: c.id, edited: true }; },
      async setMemberName(_w, person, name) { const q = ppl.find((x) => x[0] === person); if (q) q[1] = name; },
      async changeEmail() {},
      async personInviteResend(id, send) { const c = demoInv.find((x) => x.id === id); if (c && send !== false) c.sent_count = (c.sent_count || 0) + 1; if (c) c.expires_at = new Date(Date.now() + 7 * 864e5).toISOString();
        return { id, link: 'https://riyeser.com/link/?invite=demo-link-not-real', emailed: send !== false, expires_at: c && c.expires_at }; },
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
      async stepUp(code) { if (!mfa.on) throw new Error('Enable two-factor authentication first (Settings, Sign-in and security).');
        if (code !== '123456') throw new Error('That code isn\'t right. In the demo, the code is 123456.'); demoTs.via = null; },
      async unenrol() { mfa.on = false; },
      // easier two-step in the demo: made-up trusted devices, backup codes and sign-in rules, kept in memory only.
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
      async tsPolicySet(_w, f) { if (AS !== 'u-me') throw new Error('Only the business’s owner can change the sign-in rules.');
        if (demoTs.via || !mfa.on) throw new Error('To change the sign-in rules, type a code from your authenticator app first.');
        if (String(f.why || '').trim().length < 3) throw new Error('Say why you’re changing it (a few words). It goes in the history.');
        const was = { ...demoTs.policy }; Object.assign(demoTs.policy, { admins_required: !!f.required, code_window_hours: Number(f.window), email_codes: !!f.email, updated_at: new Date().toISOString(), updated_by: 'You' });
        dlog('two_step.policy', { admins_required: { was: was.admins_required, now: demoTs.policy.admins_required }, code_window_hours: { was: was.code_window_hours, now: demoTs.policy.code_window_hours }, email_codes: { was: was.email_codes, now: demoTs.policy.email_codes }, why: String(f.why).trim() });
        return this.tsPolicyGet(); },
      async tsOff() { if ((AS === 'u-me' || AS === 'u-sam') && demoTs.policy.admins_required) throw new Error('Your business needs two-step sign-in for owners and admins, so it stays on. The owner can change that under Security → Sign-in rules.');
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
      async setExtension(_w, person, ext) {
        if (ppl.some((q) => q[3] === ext && q[0] !== person) || brs.some((b) => b.extension === ext) || rgs.some((g) => g.extension === ext)) throw new Error(`Extension ${ext} is already used`);
        ppl.find((q) => q[0] === person)[3] = ext; },
      // ---- ring groups in the demo: like an upgraded business (each branch's people, "check these" once)
      async ringGroups() { syncRgs(); return JSON.parse(JSON.stringify(rgs.map(rgJson))); },
      async ringGroupSave(_w, grp, info, people) {
        if (!mfa.on || !['u-me', 'u-sam'].includes(AS)) throw new Error('Only the owner or an admin (with two-step sign-in) can change ring groups.');
        syncRgs(); let g = rgs.find((x) => x.id === grp);
        if (grp && !g) throw new Error('That ring group isn\'t there any more.');
        const fb = info.fallback || 'missed';
        if (fb === 'voicemail') throw new Error('Voicemail is coming with Riyeser Link Office voicemail. Choose another way for now.');
        if (fb === 'group' && (!info.fallback_group || info.fallback_group === grp)) throw new Error('Choose another group to try.');
        if (fb === 'person' && !info.fallback_user) throw new Error('Choose the person to ring.');
        if (!g || !g.branch_id) {
          const nm = String(info.name || '').trim(); const ext = String(info.extension || '');
          if (!nm || nm.length > 60) throw new Error('Give the group a name (up to 60 letters), e.g. Sales.');
          if (!/^[0-9]{3}$/.test(ext) || +ext < 100 || +ext > 899) throw new Error('Group numbers are 3 digits, 100 to 899, so desk phones can dial them too.');
          if (ppl.some((q) => q[3] === +ext) || brs.some((b) => b.extension === +ext) || rgs.some((x) => x.extension === +ext && x !== g)) throw new Error(`${ext} is already used by a person, a branch or another group. Choose another number.`);
          if (!g) { g = { id: 'g-' + Date.now(), branch_id: null, next: 0 }; rgs.push(g); }
          Object.assign(g, { name: nm, extension: +ext });
        }
        Object.assign(g, { strategy: info.strategy || 'all', ring_seconds: +info.ring_seconds || 15, timeout_seconds: +info.timeout_seconds || 30, fallback: fb,
          fallback_group: fb === 'group' ? info.fallback_group : null, fallback_user: fb === 'person' ? info.fallback_user : null, needs_review: false,
          members: (people || []).map((x) => (x.user_id ? { user_id: x.user_id } : { phone_ext: String(x.phone_ext), phone_name: x.phone_name || '' })) });
        dlog(grp ? 'ring_group.update' : 'ring_group.insert', { name: g.name, extension: g.extension, strategy: g.strategy, members: g.members.length });
        return g.id; },
      async ringGroupDelete(_w, grp) { const g = rgs.find((x) => x.id === grp); if (!g) return; if (g.branch_id) throw new Error('This is a branch\'s number. It goes when the branch goes; choose who answers it instead.');
        rgs.forEach((x) => { if (x.fallback_group === grp) { x.fallback = 'missed'; x.fallback_group = null; } }); rgs.splice(rgs.indexOf(g), 1); },
      async ringGroupsConfirm() { let k = 0; rgs.forEach((g) => { if (g.needs_review) { g.needs_review = false; k++; } }); return k; },
      async ringPlan(_w, grp) { syncRgs(); const g = rgs.find((x) => x.id === grp); if (!g) throw new Error('That ring group isn\'t there any more.');
        let ids = g.members.filter((x) => x.user_id && x.user_id !== AS && ppl.some((q) => q[0] === x.user_id)).map((x) => x.user_id);
        if (g.strategy === 'rotate' && ids.length) { const k = g.next % ids.length; ids = [...ids.slice(k), ...ids.slice(0, k)]; g.next = (k + 1) % ids.length; }
        return { ...rgJson(g), ring: ids, skipped: [], phones: g.members.filter((x) => x.phone_ext).map((x) => ({ extension: x.phone_ext, name: x.phone_name })) }; },
      // ---- the Link workspace in the demo
      async savePrefs(p) { me.user_metadata = { ...(me.user_metadata || {}), riyeser_prefs: { ...((me.user_metadata || {}).riyeser_prefs || {}), ...p } }; return me; },
      async presence() { return Object.values(pres).filter((x) => ppl.some((q) => q[0] === x.user_id)).map((x) => ({ ...x, manual: x.user_id === AS ? x.manual : null })); },
      async setPresence(_w, p) { myPres = { user_id: AS, status: p.status, manual: p.manual || null, custom_text: p.text || '', on_call: !!p.on_call, away_since: p.away_since || null, until_at: p.until || null };
        pres[AS] = { ...myPres, fresh: true }; if (bus) bus.postMessage({ presence: myPres }); },
      async reactions(ch) { const ids = new Set(msgs.filter((m) => m.channel_id === ch).map((m) => m.id)); return rx.filter((r) => ids.has(r.message_id)).map((r) => ({ ...r })); },
      async react(_w, msgId, uid, emoji, on) {
        const i = rx.findIndex((r) => r.message_id === msgId && r.user_id === uid && r.emoji === emoji);
        if (on && i < 0) rx.push({ message_id: msgId, user_id: uid, emoji }); if (!on && i >= 0) rx.splice(i, 1); },
      async pins() { return pinned.slice(); },
      async pin(_w, ch, _u, on) { pinned = pinned.filter((x) => x !== ch); if (on) pinned.push(ch); },
      async lastMessages() { const out = {}; for (const m of [...msgs].sort((a, b) => b.created_at.localeCompare(a.created_at))) if (!out[m.channel_id]) out[m.channel_id] = { ...m }; return out; },
      async search(_w, q) { const t = q.toLowerCase(); return msgs.filter((m) => !m.deleted && m.body.toLowerCase().includes(t)).slice(-20).reverse().map((m) => ({ ...m })); },
      async upload(_w, ch, file, name) { const path = `demo/${ch}/${Date.now().toString(36)}/${name}`; files[path] = URL.createObjectURL(file); demoStore.used += file.size; return { path, name, size: file.size, type: file.type || '' }; },
      async storage() { const d = demoStore; return { used: d.used, limit: d.limit, pct: Math.round(d.used * 1000 / d.limit) / 10, plus: d.plus, extra_gb: 0 }; },
      async storageFits(_w, size) { return demoStore.used + size <= demoStore.limit; },
      async fileUrl(path) { return files[path] || 'data:text/plain,' + encodeURIComponent('This demo file is gone. Files only last while the demo is open.'); },
      liveExtra(_w, fns) { onPres = fns.presence || null; onRx = fns.reaction || null; },
      callHistory() { const t = (m) => new Date(Date.now() - m * 60000).toISOString();
        return [{ id: 'h1', dir: 'in', peer: 'u-alex', at: t(35), dur: 0, result: 'missed' }, { id: 'h2', dir: 'out', peer: 'u-sam', at: t(80), dur: 252, result: 'answered' },
          { id: 'h3', dir: 'in', peer: 'u-jordan', at: t(200), dur: 95, result: 'answered' }, { id: 'h4', dir: 'out', branch: 'b-lau', label: 'Lautoka branch', at: t(1500), dur: 0, result: 'no answer' }]; },
      async signal(_w, call, to, kind, payload) {
        const q = pres[to];   // like the database: no ringing someone on Busy / Do not disturb, At lunch or Unavailable
        if (kind === 'ring' && q && ['dnd', 'busy', 'lunch', 'unavailable'].includes(q.manual || q.status) && !(q.until_at && Date.parse(q.until_at) <= Date.now()))
          throw new Error('new row violates row-level security policy for table "call_signals"');
        const rg = kind === 'ring' && payload && payload.group ? rgs.find((g) => g.id === payload.group) : null;   // a group call: only who's chosen for it
        if (kind === 'ring' && payload && payload.group && !(rg && (rg.members.some((x) => x.user_id === to) || (rg.fallback === 'person' && rg.fallback_user === to))))
          throw new Error('new row violates row-level security policy for table "call_signals"');
        const m = { call_id: call, from_user: AS, to_user: to, to, kind, payload: payload || null, created_at: new Date().toISOString() };
        if (bus && online.has(to)) bus.postMessage(m);
        else if (kind === 'ring' && onSig && online.size === 1) setTimeout(() => onSig({ ...m, from_user: to, to_user: AS, kind: 'accept', payload: { demo: true } }), 2200);
      },
      async tidyCall() {},
      onSignals(_u, fn) { onSig = fn; },
      async channels() { return chans.filter((c) => c.kind === 'channel' || c.people.includes(AS)).map((c) => ({ ...c, archived: !!c.archived })); },
      async createChannel(_w, _u, name, topic) { if (name === 'general' && chans.some((c) => c.name === 'general')) throw new Error('There\'s already a #general. Choose another name.');
        const id = 'c-' + name; chans.push({ id, kind: 'channel', name, topic, people: [], created_by: AS }); return id; },
      async createPrivate(_w, name, topic, people) { const id = 'p-' + name; chans.push({ id, kind: 'private', name, topic, people: [AS, ...people.filter((x) => x !== AS)], created_by: AS }); return id; },
      // the channel menu, with the same checks and messages as the database
      async channelPrefs() { return Object.entries(dprefs).map(([channel_id, x]) => ({ channel_id, ...x })); },
      async renameChannel(ch, name, topic) { const c = dchan(ch); if (c.kind === 'dm') throw new Error('Direct messages don\'t have a name to change.');
        if (!dmanage(c)) throw new Error('Only whoever made this channel, or the owner or an admin, can change its name or topic.');
        if (c.archived) throw new Error('This channel is archived. Bring it back first, then change it.');
        if (name != null) { const n = String(name).trim().toLowerCase().replace(/^#+/, '').replace(/\s+/g, '-');
          if (!/^[a-z0-9_-]{1,40}$/.test(n)) throw new Error('Use up to 40 lowercase letters, numbers, - or _ for the name (no spaces), e.g. hill-rd-site.');
          if (dgen(c) && n !== 'general') throw new Error('#general keeps its name, so everyone can find it.');
          if (!dgen(c) && n === 'general') throw new Error('There\'s already a #general. Choose another name.');
          if (n !== c.name) { const was = c.name; c.name = n; dnote(c, 'rename', { was, now: n }, `renamed #${was} to #${n}`); } }
        if (topic != null) { if (String(topic).trim().length > 200) throw new Error('Keep the topic under 200 characters.'); const t = String(topic).trim() || null;
          if (t !== (c.topic || null)) { c.topic = t; dnote(c, 'topic', { topic: t }, t ? `changed the topic to: ${t}` : 'cleared the topic'); } } },
      async archiveChannel(ch, on) { const c = dchan(ch); if (c.kind === 'dm') throw new Error('Direct messages can\'t be archived.');
        if (!dmanage(c)) throw new Error('Only whoever made this channel, or the owner or an admin, can archive it or bring it back.');
        if (on && dgen(c)) throw new Error('#general is where everyone in the team talks, so it can\'t be archived.');
        if (!!c.archived !== !!on) { c.archived = !!on; dnote(c, on ? 'archive' : 'unarchive', {}, on ? 'archived this channel' : 'brought this channel back'); } },
      async muteChannel(ch, on, until) { dchan(ch); dprefs[ch] = { muted: !!on, muted_until: on && until ? until : null, left_at: (dprefs[ch] || {}).left_at || null }; return true; },
      async leaveChannel(ch) { const c = dchan(ch); if (c.kind === 'dm') throw new Error('You can\'t leave a direct message. Mute it instead.');
        if (dgen(c)) throw new Error('#general is for everyone in the team, so you can\'t leave it. Mute it instead.');
        if (c.kind === 'private') { if (!c.people.some((x) => x !== AS)) throw new Error('You\'re the only person in this channel. Add someone first, or archive it.'); dnote(c, 'left', {}, 'left'); c.people = c.people.filter((x) => x !== AS); }
        else dprefs[ch] = { muted: !!(dprefs[ch] || {}).muted, left_at: new Date().toISOString() }; },
      async rejoinChannel(ch) { dchan(ch); if (dprefs[ch]) dprefs[ch].left_at = null; },
      async setPeople(ch, add, remove) { const c = chans.find((x) => x.id === ch);
        if (!dmanage(c)) throw new Error('Only whoever made this channel, or a team owner or admin, can change who\'s in it');
        const added = add.filter((x) => !c.people.includes(x)); const gone = remove.filter((x) => c.people.includes(x));
        c.people = [...new Set([...c.people, ...add])].filter((x) => !remove.includes(x));
        const names = (l) => l.map(dname).sort().join(', ');
        if (added.length) dnote(c, 'add', { people: added }, 'added ' + names(added)); if (gone.length) dnote(c, 'remove', { people: gone }, 'removed ' + names(gone)); },
      async leave(ch) { const i = chans.findIndex((x) => x.id === ch); if (i >= 0) chans.splice(i, 1); },
      async openDm(_w, person) {
        let c = chans.find((x) => x.kind === 'dm' && x.people.includes(person));
        if (!c) { c = { id: 'd-' + person, kind: 'dm', name: null, topic: null, people: ['u-me', person] }; chans.push(c); }
        return c.id;
      },
      async messages(ch) { return msgs.filter((m) => m.channel_id === ch).sort((a, b) => a.created_at.localeCompare(b.created_at)); },
      async send(_w, ch, body, fl) {
        if ((chans.find((c) => c.id === ch) || {}).archived) throw new Error('This channel is archived, so it\'s read-only. Whoever made it, or an owner or admin, can bring it back.');
        const m = msg(ch, 'u-me', body, 0); m.created_at = new Date().toISOString(); if (fl && fl.length) m.files = fl; msgs.push(m);
        const dm = chans.find((c) => c.id === ch && c.kind === 'dm');
        if (dm) reply(ch, dm.people.find((p) => p !== 'u-me'), 'Thanks, all sorted 👍', 1800);
        else if (/@jordan/i.test(body)) reply(ch, 'u-jordan', 'No worries, I\'ll take it.', 1800);
        else if (ch === 'c-general') setTimeout(() => { rx.push({ message_id: m.id, user_id: 'u-sam', emoji: '👍' }); if (onRx) onRx({ message_id: m.id }); }, 1500);
        return m;
      },
      async edit(id, body) { const m = msgs.find((x) => x.id === id); if (m) { m.body = body; m.edited_at = new Date().toISOString(); } },
      async remove(id) { const m = msgs.find((x) => x.id === id); if (m) { m.deleted = true; m.body = '(deleted)'; } },
      async markRead(ch) { read[ch] = new Date().toISOString(); },
      async dmSeen(ch) { return ch === 'd-sam' ? new Date().toISOString() : null; },   // in the demo Sam has read everything
      async unread() {
        const out = {};
        for (const c of chans) out[c.id] = msgs.filter((m) => m.channel_id === c.id && m.user_id !== 'u-me' && !m.deleted && !m.system && m.created_at > (read[c.id] || '')).length;
        return out;
      },
      live(_w, fn) { listener = fn; },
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
      // Riyeser Link Office in the demo: one office PC, four desk phones (one just plugged in), changes done after a moment.
      async linkStatus() { return { now: new Date().toISOString(), calls: true, offices: [JSON.parse(JSON.stringify(lo))], support: loSupport && loSupport > Date.now() ? { until: new Date(loSupport).toISOString() } : null }; },
      async linkCommand(_w, _o, kind, data) {
        const id = 'cmd' + (++loN); loCmds[id] = { id, kind, status: 'pending' };
        setTimeout(async () => {
          const c = loCmds[id]; const ph = (m) => lo.phones.find((x) => x.mac === m); const mac = String(data.mac || '').replace(/[^0-9a-f]/gi, '').toLowerCase();
          if (['bulk_phones', 'phone_action', 'phone_settings'].includes(kind)) { Object.assign(c, demoPhones(kind, data, mac)); return; }
          const ext = lo.extensions.find((x) => x.extension === String(data.extension) && x.type === 'person');
          if (kind !== 'unassign_phone' && kind !== 'name_phone' && !ext) { c.status = 'failed'; c.error = `No one has extension ${data.extension} on Riyeser Link Office.`; return; }
          if (kind === 'assign_phone' || kind === 'add_phone') { const p = ph(mac) || (lo.phones.push({ mac, vendor: { yealink: 'Yealink', grandstream: 'Grandstream', snom: 'Snom', polycom: 'Polycom' }[data.vendor] || '', model: '', ip: null, registered: false, last_registered: null }), ph(mac));
            Object.assign(p, { assigned: true, extension: ext.extension });
            // in the demo the phone fetches its settings after a few seconds, then connects
            setTimeout(() => { p.provisioned_at = new Date().toISOString(); }, 4000); setTimeout(() => { p.registered = true; p.last_registered = new Date().toISOString(); }, 9000); }
          if (kind === 'name_phone') { const p = ph(mac); if (!p || !p.assigned) { c.status = 'failed'; c.error = 'That phone isn\'t given to anyone yet.'; return; } Object.assign(p, { name: data.name || '', location: data.branch || '', note: data.note || '' }); }
          if (kind === 'unassign_phone') { const p = ph(mac); if (!p || !p.assigned) { c.status = 'failed'; c.error = 'That phone isn\'t given to anyone.'; return; } lo.phones = lo.phones.filter((x) => x !== p); }
          if (kind === 'set_dnd') ext.dnd = !!data.on;
          if (kind === 'new_password') loPw[ext.extension] = 'Demo' + Math.random().toString(36).slice(2, 14);
          if (kind === 'reveal_password') {
            const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: data.key.n, e: data.key.e, alg: 'RSA-OAEP-256', ext: true }, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
            const buf = new Uint8Array(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, new TextEncoder().encode(loPw[ext.extension] || 'Kq7mPx2vRt9wHs4n')));
            c.sealed = btoa(String.fromCharCode(...buf));
          }
          lo.extensions.forEach((x) => { x.desk_phones = lo.phones.filter((p) => p.assigned && p.extension === x.extension).length; });
          c.status = 'done'; c.done_at = new Date().toISOString();
        }, 1200);
        return id; },
      async linkCommandState(id) { const c = loCmds[id]; return { ...c, ready: !!c.sealed, sealed: undefined }; },
      async linkRevealTake(id) { const c = loCmds[id]; const s = c.sealed || null; c.sealed = null; return s; },
      async linkMyPhone() { const mine = String((ppl.find((q) => q[0] === AS) || [])[3] || ''); const x = lo.extensions.find((e) => e.extension === mine);
        return { now: new Date().toISOString(), calls: true, extension: mine || null, owner_name: 'You', first_group: { extension: '100', name: 'Head office' }, dnd: !!(x && x.dnd),
          office: { office_id: lo.office_id, pc_name: lo.pc_name, state: lo.state, address: lo.addresses[0], sip_port: lo.sip_port, last_seen: new Date().toISOString(), online: true, licence: lo.licence },
          phones: lo.phones.filter((p) => p.assigned && p.extension === mine).map((p) => ({ ...p })) }; },
      async linkMyReveal(w, key) { return this.linkCommand(w, lo.office_id, 'reveal_password', { extension: String((ppl.find((q) => q[0] === AS) || [])[3]), key }); },
      async linkMyDnd(w, on) { return this.linkCommand(w, lo.office_id, 'set_dnd', { extension: String((ppl.find((q) => q[0] === AS) || [])[3]), on: !!on }); },
      async linkSupport(_w, allow) { loSupport = allow ? Date.now() + 3600e3 : null; return allow ? { until: new Date(loSupport).toISOString() } : null; },
      // the Riyeser relay in the demo: switched off until you switch it on; no TURN (demo calls are in one browser)
      async linkRelayStatus() { return JSON.parse(JSON.stringify(demoRelay)); },
      async linkRelaySet(_w, on) { demoRelay.enabled = !!on; demoRelay.offices.forEach((o) => { o.relay = on ? { state: 'connected', relay: 'syd1', region: 'Sydney', rtt_ms: 42, udp: 'ok', backup: false } : { state: 'off' }; }); return demoRelay; },
      async linkRelayRevoke(_w, office, allow) { const o = demoRelay.offices.find((x) => x.office_id === office); if (o) o.revoked = !allow; },
      async linkRelayDeviceAdd(_w, ext, label) { if (!demoRelay.enabled) throw new Error('Switch the Riyeser relay on first (Phones → Sites and the relay).');
        const d = { id: 'rd' + (demoRelay.devices.length + 1), extension: String(ext), label: label || 'Phone at home', username: 'rdemo' + String(10000 + demoRelay.devices.length).slice(-5), created_at: new Date().toISOString(), online: false };
        demoRelay.devices.push(d);
        return { ...d, password: 'DemoOnlyPassw0rd1234', server: 'relay.riyeser.com', domain: 'relay.riyeser.com', port: 5061, transport: 'TLS', realm: 'riyeser-relay', prov_url: 'https://relay.riyeser.com/prov/demo-only-link', prov_expires: new Date(Date.now() + 900e3).toISOString() }; },
      async linkRelayDeviceRemove(_w, id) { demoRelay.devices = demoRelay.devices.filter((d) => d.id !== id); },
      async linkRelayTurn() { return { ice_servers: [], ttl: 0 }; },
      async linkRelayManage(_w, id, action, confirm) {
        const x = demoRelay.manage.find((r) => r.id === id); if (!x) throw new Error('That relay isn\'t one your business uses.');
        const left = demoRelay.manage.filter((r) => !r.off && r.id !== id);
        if ((action === 'off' || action === 'remove') && !left.length && demoRelay.enabled && !confirm) throw new Error('LAST_RELAY: This is your business\'s last relay. Without it your sites can\'t call each other and phones at home stop working, so the relay will be switched off for your business. Add another relay first, or confirm.');
        if (action === 'remove' && !x.managed) throw new Error('This relay is Riyeser\'s, so it can\'t be removed from here. Switch it off for your business instead.');
        if (action === 'main') { demoRelay.manage = [x, ...demoRelay.manage.filter((r) => r !== x)]; x.off = false; }
        if (action === 'off') x.off = true; if (action === 'on') x.off = false;
        if (action === 'remove') demoRelay.manage = demoRelay.manage.filter((r) => r !== x);
        demoRelay.relays = demoRelay.manage.filter((r) => !r.off).map((r) => ({ ...r }));
        if (!demoRelay.relays.length) demoRelay.enabled = false;
        return JSON.parse(JSON.stringify(demoRelay));
      },
      async linkRelayEnrollCode(_w, region, replaces) { return { code: 'RLY-DEMO-ONLY-CODE', expires_at: new Date(Date.now() + 1800e3).toISOString(), relay_id: 'rdemo001', replaces: replaces || null }; },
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
  const WIN_APP = /\bRiyeserLinkChatApp\//.test(navigator.userAgent || '');   // the Windows Link Chat app (see manageInCentral)
  // Only the owner sees what the business pays (prices, the plan and billing). Admins run the team, not the bill.
  const isOwner = () => !!S.team && S.team.role === 'owner';
  // Owners and admins need two-step sign-in before their admin powers work (the database checks this too).
  const needs2step = () => !S.tsOff && canMgmt() && !(S.aal === 'aal2' || !!S.grant) && !(S.tsPolicy && S.tsPolicy.admins_required === false && S.mfaOn === false);
  const jobName = (j) => (JOBS.find((x) => x[0] === j) || [j, j === 'owner' ? 'Owner' : 'Staff'])[1];
  const nameOf = (uid) => (S.people.find((p) => p.user_id === uid) || {}).display_name || (S.former && S.former[uid] ? `${S.former[uid]} (left)` : 'Someone who left');
  const isGeneral = (c) => !!c && c.kind === 'channel' && c.name === 'general';
  // muted, and not past the time it was muted until (1 hour, 8 hours, until tomorrow, a week)
  const muted = (id) => { const p = (S.cprefs || {})[id]; return !!(p && p.muted && !(p.until && Date.parse(p.until) <= Date.now())); };
  const mutedUntil = (id) => (muted(id) && S.cprefs[id].until) || null;
  // Who may rename, change the topic and archive: whoever made the channel, or an owner or admin (the database checks too).
  const canManage = (c) => !!c && c.kind !== 'dm' && (c.created_by === S.user.id || isAdmin());
  const chanLabel = (c) => (c.kind === 'dm' ? nameOf(c.people.find((p) => p !== S.user.id) || S.user.id) : c.name);
  const demoBar = () => (DEMO ? `<div class="demo-bar"><span class="dbl">This is a demo with sample messages</span><span class="dbs">Demo</span>${CONFIGURED ? ` · <a href="${HERE}">Sign in for real</a>` : ''} · <a href="/programs/link.html">About Riyeser Link Chat</a></div>` : '');

  // ------------------------------------------------------------------ sign in / create account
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
    return '<p class="sumfree"><b>Try Riyeser free for 30 days.</b> No card needed. Choose what to try once you\'re signed in.</p>';
  }
  const pwScore = (pw) => { let n = 0; if (pw.length >= 8) n++; if (pw.length >= 12) n++; if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) n++; if (/\d/.test(pw)) n++; if (/[^A-Za-z0-9]/.test(pw)) n++; return pw.length < 8 ? 0 : Math.min(4, Math.max(1, n - 1)); };
  function gate(mode = 'in', note = '', email = '', keep = {}) {
    Mgmt.reset(); document.documentElement.classList.remove('oncall');   // signed out: Management locks
    S.grant = null; S.grantUntil = null; S.ts = null; S.tsPolicy = null;
    const join = params.get('join');
    const joining = !!(join || params.get('invite'));
    const up = mode === 'up';
    $app.className = 'acct'; document.title = up ? (APPS_ON ? 'Start your free trial · Riyeser' : 'Create your account · Riyeser') : 'Riyeser'; tabIcon(false);
    $app.innerHTML = `<div class="gate"><form class="gcard${up && !joining ? ' gwide' : ''}" id="gf" novalidate>${/Electron/.test(navigator.userAgent) ? '' : '<a class="gback" href="/">← Back to riyeser.com</a>'}
      <div class="glogo">${wordmark()}</div>
      ${mode !== 'reset' ? `<div class="gtabs" role="tablist"><button type="button" role="tab" data-go="in" class="${mode === 'in' ? 'on' : ''}" aria-selected="${mode === 'in'}">Sign in</button><button type="button" role="tab" data-go="up" class="${up ? 'on' : ''}" aria-selected="${up}">${joining || !APPS_ON ? 'Create account' : 'Start free trial'}</button></div>` : ''}
      <h1>${up ? (joining || !APPS_ON ? 'Create your Riyeser account' : 'Start your free trial') : mode === 'reset' ? 'Reset your password' : 'Sign in to Riyeser'}</h1>
      ${join || params.get('invite') ? '<div class="ok ginv" id="ginv" hidden></div>' : ''}
      <p>${join ? 'You\'ve been invited to a business on Riyeser. ' : ''}${up ? (joining ? 'Free. One account for every Riyeser program.' : (APPS_ON ? 'One account for you, your business and every Riyeser program.' : 'One account for you and your business.')) : mode === 'reset' ? 'We\'ll email you a link to choose a new password.' : APPS_ON ? 'One account for you, your business and all your Riyeser programs.' : 'One account for you and your business.'}</p>
      ${note}
      ${mode === 'in' && params.has('help') ? '<div class="ok ghelp"><b>Need help?</b> You don\'t have to sign in. <button type="button" class="linkbtn" id="gcontact1">Send us a message</button> and we\'ll reply by email.</div>' : ''}
      ${up ? `<label class="f"><span>Full name</span><input name="you" required maxlength="60" autocomplete="name" value="${esc(keep.you || '')}"></label>` : ''}
      <label class="f"><span>Email address</span><input type="email" name="email" autocomplete="username" required value="${esc(email)}"></label>
      ${mode !== 'reset' ? pwField('password', 'Password', up ? 'new-password' : 'current-password', up ? 'At least 8 characters. A longer one is stronger.' : '') : ''}
      ${up ? '<div class="pwmeter" id="pwmeter" aria-live="polite"><i></i><i></i><i></i><i></i><span></span></div>' : ''}
      ${up ? `<label class="f"><span>Country</span><select name="country" required autocomplete="country-name">${countryOptions(keep.country || guessCountry())}</select></label>` : ''}
      ${up ? `<label class="check terms"><input type="checkbox" name="terms" required${keep.terms ? ' checked' : ''}><span>I agree to the <a href="/terms.html" target="_blank" rel="noopener">terms of use</a> and <a href="/trust.html" target="_blank" rel="noopener">privacy policy</a>.</span></label>` : ''}
      <div id="gerr"></div>
      ${up && !joining ? `<div class="gsum" id="gsum">${signupPrice()}</div>` : ''}
      <button class="btn p w" type="submit">${up ? (joining ? 'Create my account' : 'Create my free account') : mode === 'reset' ? 'Send the link' : 'Sign in'}</button>
      ${up ? `<button type="button" class="btn w gcancel" id="gcancel">Cancel</button>` : ''}
      ${mode !== 'reset' && !join && !params.get('invite') ? `<div class="alt gjoin"><button type="button" class="linkbtn" id="gjoinbtn">Have a join code from a business?</button></div>
      <div class="gjoinbox" id="gjoinbox" hidden><label class="f"><span>Their join code</span><input id="gjoincode" maxlength="20" autocapitalize="characters" placeholder="JOIN-… or RIY-…"></label>
        <p class="fhint">A personal join code (like JOIN-T8VA-2QHK), a Company ID (like RIY-7K3M-Q2) or a branch code. Sign in or create a free account, then the business approves you.</p>
        <button type="button" class="btn w" id="gjoingo">Use this code</button></div>` : ''}
      <div class="alt">${mode === 'in' ? `<button type="button" class="linkbtn" data-go="reset">Forgot password?</button></div>
      <div class="or">New to Riyeser?</div><button type="button" class="btn w" data-go="up">${APPS_ON ? 'Start your free trial' : 'Create an account'}</button><div class="alt" hidden>`
        : `Already registered? <button type="button" class="linkbtn" data-go="in">Sign in</button>`}</div>
      <div class="alt gcontact">Can't sign in, or no account? <button type="button" class="linkbtn" id="gcontact">Contact Riyeser support</button></div></form></div>`;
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
    // S8: "Join {business} on Riyeser" on the invite link (the name only; nothing else before you sign in)
    if (params.get('invite') && !DEMO) api.invitePreview(params.get('invite')).then((r) => { const el = $app.querySelector('#ginv'); if (!el || !r) return;
      el.innerHTML = r.status === 'ok' ? `<b>${esc(r.company_name)} invited you to Riyeser</b><br>Sign in, or create a free account, with <b>${esc(r.email)}</b>. Then choose Accept.`
        : '<b>This invitation isn’t working</b><br>It may have been used, cancelled, replaced by a newer email, or be more than 7 days old. Ask for a new one.';
      el.className = r.status === 'ok' ? 'ok ginv' : 'warn ginv'; el.hidden = false; }).catch(() => {});
    if (join) inviteName(join).then((n) => { const el = $app.querySelector('#ginv'); if (n && el) { el.innerHTML = `<b>Join ${esc(n)} on Riyeser</b><br>Create a free account (or sign in), then ask to join. They'll approve you.`; el.hidden = false; } });
    // Cancel: back to riyeser.com (in the Windows app, back to Sign in)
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
            return gate('in', '<div class="warn">That email already has a Riyeser account. Sign in below, or choose <b>Forgot password?</b> to set a new one.</div>', g('email'));
          }
          if (!r.session) return checkEmail(g('email'));
        } else await api.signIn(f.get('email'), f.get('password'));
        await start();
      } catch (err) { btn.disabled = false; gate(mode, `<div class="err">${esc(plainError(err))}</div>`, String(f.get('email') || ''), { you: g('you'), country: g('country'), terms: !!f.get('terms') }); }
    };
  }
  // After signing up: "Check your email", with Resend (once a minute; Supabase limits it too) and the way back to sign in.
  function checkEmail(email, note = '') {
    $app.className = 'acct'; document.title = 'Confirm your email · Riyeser'; tabIcon(false);
    $app.innerHTML = `<div class="gate"><div class="gcard" id="checkmail">
      <div class="glogo">${wordmark()}</div>
      <h1>Confirm your email</h1><p>We've sent a link to <b>${esc(email)}</b>. Open it to confirm your email, and your account is ready straight away. Then choose what to try.</p>${note}
      <p class="fhint">Nothing there after a few minutes? Check your junk or spam folder.</p>
      <button class="btn w" id="cmresend">Send the email again</button>
      <div class="alt">Wrong email? <button type="button" class="linkbtn" id="cmback">Start again</button> · <button type="button" class="linkbtn" id="cmin">Sign in</button></div></div></div>`;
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

  // ---------------- S3: help without signing in (the sign-in page, ?help when signed out, and riyeser.com/link/?contact)
  function contactForm(note = '', v = {}) {
    $app.className = 'acct'; document.title = 'Contact Riyeser support'; tabIcon(false);
    const val = (k) => esc(v[k] || '');
    $app.innerHTML = `<div class="gate"><form class="gcard" id="ctf" novalidate>
      <div class="glogo">${wordmark()}</div>
      <h1>Contact Riyeser support</h1><p>No account or sign-in needed. We reply by email, usually within one business day.</p>${note}
      <label class="f"><span>Your name</span><input name="name" maxlength="80" autocomplete="name" value="${val('name')}"></label>
      <label class="f"><span>Your email</span><input name="email" type="email" maxlength="254" autocomplete="email" value="${val('email')}"></label>
      <label class="f"><span>What's it about?</span><select name="topic">${[['signin', 'Signing in or my account'], ['billing', 'Paying or my plan'], ['program', 'A Riyeser program'], ['other', 'Something else']]
        .map(([k, l]) => `<option value="${k}"${(v.topic || 'signin') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f"><span>Subject</span><input name="subject" maxlength="150" value="${val('subject')}"></label>
      <label class="f"><span>Your message</span><textarea name="message" rows="5" maxlength="5000">${val('message')}</textarea></label>
      <label class="hp" aria-hidden="true">Leave this empty <input name="website" tabindex="-1" autocomplete="off"></label>
      <p class="fhint">Please don't send passwords or bank details.</p>
      <button class="btn p w" type="submit">Send</button>
      <div class="alt"><button type="button" class="linkbtn" id="ctback">Back to sign in</button></div></form></div>`;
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
      <button class="btn p w" id="ctdone">Back to sign in</button></div></div>`;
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
      <h1>✅ Email confirmed</h1><p>Thanks. Your Riyeser account is ready and you're signed in as <b>${esc(S.user.email || '')}</b>.</p>
      <button class="btn p w" id="cgo">Continue</button></div></div>`;
    const b = $app.querySelector('#cgo'); b.focus(); b.onclick = () => start();
  }
  // The "Reset your password" link signs you in for this one job: choose the new password (twice).
  function newPasswordScreen(note = '') {
    clearAuthLink();
    $app.className = 'acct'; document.title = 'Choose a new password · Riyeser'; tabIcon(false);
    $app.innerHTML = `<div class="gate"><form class="gcard" id="npf">
      <div class="glogo">${wordmark()}</div>
      <h1>Choose a new password</h1><p>For <b>${esc(S.user.email || '')}</b>. Your old password stops working, and you're signed out on your other devices.</p>${note}
      ${pwField('password', 'New password', 'new-password', 'At least 8 characters.')}${pwField('password2', 'Type it again', 'new-password', '')}
      <button class="btn p w" type="submit">Save my new password</button>
      <div class="alt"><button type="button" class="linkbtn" id="so">Cancel and sign out</button></div></form></div>`;
    wirePw($app); $app.querySelector('[name=password]').focus();
    $app.querySelector('#so').onclick = async () => { AUTH.recovery = false; await api.signOut(); gate(); };
    $app.querySelector('#npf').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const pw = String(f.get('password') || '');
      if (pw.length < 8) return newPasswordScreen('<div class="err">Choose a password of at least 8 characters.</div>');
      if (pw !== f.get('password2')) return newPasswordScreen('<div class="err">The two passwords don\'t match.</div>');
      e.target.querySelector('button[type=submit]').disabled = true;
      try { await api.setPassword(pw); AUTH.recovery = false; await start(); phMsg('✅ Your new password is saved. Use it next time you sign in.', 'ok'); }
      catch (err) { newPasswordScreen(`<div class="err">${esc(plainError(err))}</div>`); }
    };
  }
  // 🔑 Change password (signed in): the current password, the new one twice, and the code when two-step sign-in is on.
  async function changePassword() {
    const mfaOn = (await api.factors().catch(() => [])).length > 0;
    modal(`<h3>🔑 Change password</h3><p>For <b>${esc(S.user.email || '')}</b>. You'll be signed out on your other devices.</p>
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
          modal('<h3>✅ Password changed</h3><p>Use your new password next time you sign in. Your other devices have been signed out.</p><div class="mfoot"><button class="btn p" id="cl">Done</button></div>', (dd, c2) => { dd.querySelector('#cl').onclick = c2; });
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
      <div class="alt">${S.team ? '<button class="linkbtn" id="sjback">Back</button>' : '<button class="linkbtn" id="so">Cancel and sign out</button>'}</div></div></div>`;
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
  /** Phase 5: accepting an email invitation, signed in. Only the invited, confirmed email can accept; the link works once. */
  async function inviteScreen(token, note = '') {
    $app.className = 'acct'; document.title = 'Accept your invitation · Riyeser'; tabIcon(false);
    const r = await api.invitePreview(token).catch(() => null);
    const ok = r && r.status === 'ok';
    $app.innerHTML = `<div class="gate"><div class="gcard" id="invcard">
      <div class="glogo">${wordmark()}</div>
      ${ok ? `<h1>Join ${esc(r.company_name)}?</h1><p>${esc(r.company_name)} added you to their business on Riyeser. You’re signed in as <b>${esc(S.user.email || '')}</b>.</p>
        ${note}<label class="f"><span>Your name, as your team will see it</span><input id="invname" maxlength="60" autocomplete="name" value="${esc(r.display_name || '')}"></label>
        <button class="btn p w" id="invok">Accept and join</button>`
        : `<h1>This invitation isn’t working</h1><p>It may have been used already, cancelled, replaced by a newer email, or be more than 7 days old. Ask the person who invited you for a new one.</p>${note}<button class="btn w" id="invskip">Continue to Riyeser</button>`}
      <div class="alt"><button class="linkbtn" id="so">Sign out</button></div></div></div>`;
    const leave = () => { dropParams('invite'); start(); };
    $app.querySelector('#so').onclick = () => signOut();
    const sk = $app.querySelector('#invskip'); if (sk) sk.onclick = leave;
    const b = $app.querySelector('#invok'); if (!b) return;
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'Joining…';
      try {
        const a = await api.acceptInvite(token, ($app.querySelector('#invname') || {}).value || '');
        if (a.status === 'member') { dropParams('invite'); S.teams = await api.teams(S.user.id); try { localStorage.setItem('riyeser.team.last', a.workspace_id); } catch { /* private mode */ }
          await start(); phMsg(`You’re in ${esc(a.company_name || 'the business')}. Sign in to Riyeser Central on your PC to open your programs.`, 'ok'); return; }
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
      <div class="alt"><button class="linkbtn" id="other">Use a different code</button> · <button class="linkbtn" id="so">Sign out</button></div></div></div>`;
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


  // ---------------- two-step sign-in
  // At sign-in, when it's turned on: the 6-number code from the authenticator app.
  async function codeScreen(note = '') {
    $app.className = 'acct'; document.title = 'Riyeser'; tabIcon(false);
    if (!S.ts) await tsLoad();   // what this sign-in may use: the code window, backup codes, an emailed code
    $app.innerHTML = `<div class="gate"><form class="gcard" id="cs">
      <div class="glogo">${wordmark()}</div>
      <h1>🔐 Enter your code</h1><p data-ts-say data-app="Open your authenticator app and type the 6 numbers shown for Riyeser." data-backup="Type one of the backup codes you saved. Each one works once." data-email="Type the 6 numbers from the email Riyeser sent you.">Open your authenticator app and type the 6 numbers shown for Riyeser.</p>${note}
      ${codeBoxHtml('cs')}
      <button class="btn p w" id="csgo">Continue</button>
      <div class="alt">No phone and no backup codes? Ask your business’s owner, or Riyeser Support, to reset it. · <button type="button" class="linkbtn" id="so">Sign out</button></div></form></div>`;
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

  // Turn two-step sign-in on (scan a QR code, type the code) or off.
  async function security() {
    const facs = await api.factors().catch(() => []); const on = facs.length > 0;
    // Turned on since this page signed in (on another device or tab): one code brings this page up to date.
    if (on && !twoOk()) {
      modal(`<h3>🔐 Two-step sign-in is on</h3><p>It was turned on for your account after this page signed in. Type the 6 numbers your authenticator app shows to use it here.</p>
        <form id="vf"><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required class="dpn" aria-label="6-number code"><div id="vferr"></div>
        <div class="mfoot"><button type="button" class="btn" id="cl">Later</button><button class="btn p">Continue</button></div></form>`, (d, close) => {
        d.querySelector('#cl').onclick = close; d.querySelector('#vf input').focus();
        d.querySelector('#vf').onsubmit = async (e) => {
          e.preventDefault();
          try { await api.verifyCode(facs[0].id, String(new FormData(e.target).get('code')).trim()); S.aal = 'aal2'; S.mfaOn = true; close(); await refreshCompany(); phMsg('✅ Two-step sign-in is on for this page too.', 'ok'); }
          catch (err) { d.querySelector('#vferr').innerHTML = `<div class="err">${esc(plainError(err))}</div>`; }
        };
      });
      return;
    }
    if (on && (await tsLoad())) { S.mfaOn = true; setNav('signin'); return; }   // Settings → Sign-in and security
    if (on) {   // an older database: the box as before
      modal(`<h3>🔐 Two-step sign-in is on</h3><p>Signing in needs your password and a code from your authenticator app. That stops someone who learns your password.</p>
        ${isAdmin() ? '<p><b>As an owner or admin you need it</b> to approve people, change access and see the history.</p>' : ''}
        <div class="mfoot"><button class="btn" id="off" style="margin-right:auto;color:#b91c1c">Turn it off</button><button class="btn" id="tocpw">🔑 Change password</button><button class="btn p" id="cl">Done</button></div>`, (d, close) => {
        d.querySelector('#cl').onclick = close; d.querySelector('#tocpw').onclick = () => { close(); changePassword(); };
        d.querySelector('#off').onclick = async () => {
          if (!(await ask(isAdmin() ? 'Turn off two-step sign-in? Your admin powers stop until you turn it on again.' : 'Turn off two-step sign-in?'))) return;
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
          modal('<h3>✅ Two-step sign-in is on</h3><p>Next time you sign in, Riyeser asks for a code from your authenticator app.</p><div class="mfoot"><button class="btn p" id="cl">Done</button></div>', (dd, c2) => { dd.querySelector('#cl').onclick = c2; }); }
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
    'two_step.policy': 'changed the sign-in rules', 'two_step.email_code': 'signed in with an emailed code',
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
  const branchTicks = (chosen, attr) => `<div class="pick">${S.branches.map((b) => `<label class="pk"><input type="checkbox" ${attr} value="${b.id}"${chosen.includes(b.id) ? ' checked' : ''}><span>${esc(b.name)}${CALLS_ON && b.extension ? ` · ${b.extension}` : ''}</span></label>`).join('') || '<p class="muted" style="padding:6px">No branches yet.</p>'}</div>`;
  const jobSelect = (cur, name = 'job') => `<select name="${name}">${JOBS.map(([k, l]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  const ago = (t) => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
  // Join requests waiting (owners and admins). Before two-step sign-in only the number can be read (S7): the bell,
  // Join requests and the home still show it, and opening them asks for two-step sign-in first.
  async function loadRequests() {
    if (!S.team || !(S.team.role === 'owner' || S.team.role === 'admin')) return [];
    if (isAdmin() && !needs2step()) return (await api.pendingRequests(S.team.id).catch(() => null)) || [];
    const n = await api.requestCount(S.team.id).catch(() => 0);
    return Array.from({ length: Math.max(0, Number(n) || 0) }, () => ({ waiting: true }));
  }
  async function refreshCompany() {
    [S.people, S.branches, S.teams, S.groups] = await Promise.all([api.people(S.team.id), api.branches(S.team.id), api.teams(S.user.id), api.ringGroups(S.team.id).catch(() => null), tsPolicyLoad()]);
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
        return `<details class="brm"><summary>${av(p.user_id, p.display_name)} <b>${esc(p.display_name)}</b> <span class="muted">${owner ? 'Owner' : jobName(p.job_role)}${p.role === 'admin' ? ' · admin' : ''}${CALLS_ON && p.extension ? ` · ${p.extension}` : ''}</span></summary>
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

  // ------------------------------------------------------------------ the chat
  async function loadTeam(id) {
    if (S.team && S.team.id !== id) { Mgmt.reset(); if (S.nav === 'manage') S.nav = 'chat'; }   // another business: Management locks
    S.team = S.teams.find((t) => t.id === id) || S.teams[0];
    try { localStorage.setItem('riyeser.team.last', S.team.id); localStorage.setItem('riyeser.member.' + S.user.id, JSON.stringify({ id: S.team.id, name: S.team.name })); } catch { /* private mode */ }
    let all;
    // S4: everything that doesn't depend on something else goes together
    [S.people, all, S.unread, , S.features, S.branches, S.requests, S.groups] = await Promise.all([api.people(S.team.id), api.channels(S.team.id), api.unread(S.team.id), loadPrefs(),
      api.features(S.team.id).catch(() => ({ calls: false })), api.branches(S.team.id).catch(() => []), loadRequests(), api.ringGroups(S.team.id).catch(() => null),
      api.formerMembers(S.team.id).catch(() => null).then((r) => { S.former = Object.fromEntries((r || []).map((x) => [x.user_id, x.display_name])); }),
      // what People → Access lets this person do (multi-shop): null on an older database
      (api.accessOverview && !['owner', 'admin'].includes(S.team.role) ? api.accessOverview(S.team.id).catch(() => null) : Promise.resolve(null)).then((a) => { S.myAccess = a && a.me ? a.me : null; }),
      tsPolicyLoad(), S.ts ? null : tsLoad(), api.factors().then((f) => { S.mfaOn = f.length > 0; }).catch(() => {})]);   // easier two-step: the business's sign-in rules and mine
    splitChans(all);
    Calls.listen();
    const first = S.chans.find(isGeneral) || S.chans[0];
    api.live(S.team.id, onLive);
    S.rxOff = false; S.ch = null;
    Hist.start(S.home ? 'home' : narrow() && S.pane === 'main' ? 'main' : 'list');
    if (S.home) {   // the Riyeser home shows now; the chat loads behind it (Open waits for it)
      renderHome();
      S.wsReady = Promise.all([loadWorkspace(), openChannel(first && first.id, false, false)]);
      await S.wsReady;
    } else { S.wsReady = null; await loadWorkspace(); await openChannel(first && first.id, false); }
    if (params.has('phones') && !S.phonesShown && isAdmin()) { S.phonesShown = true; mg(() => phonesPage(S.home ? 'home' : 'manage'))(); }
    else if (params.has('connections') && !S.connShown && isAdmin()) { S.connShown = true; mg(() => connectionsPage(S.home ? 'home' : 'manage'))(); }
    else if (params.has('rings') && !S.ringsShown && isAdmin() && Array.isArray(S.groups)) { S.ringsShown = true; S.home = false; mg(() => openRingGroups('manage'))(); }   // from Riyeser Link Office
    else if ((params.has('myphone') || params.has('phones')) && !S.myShown) { S.myShown = true; S.phonesShown = true; myPhonePage(S.home ? 'home' : 'chat'); }
  }

  // The channels: S.chans are the ones in your list; S.archived are read-only, under Archived; S.leftChans are everyone
  // channels you left (Browse channels lets you join again). S.allChans is all of them.
  function splitChans(all) {
    const left = (c) => c.kind === 'channel' && !!(S.cprefs[c.id] || {}).left;
    S.allChans = all || [];
    S.chans = S.allChans.filter((c) => !c.archived && !left(c));
    S.archived = S.allChans.filter((c) => c.archived && !left(c));
    S.leftChans = S.allChans.filter((c) => !c.archived && left(c));
  }
  async function loadChans() { splitChans(await api.channels(S.team.id)); }
  async function loadPrefs() {
    const r = await api.channelPrefs(S.team.id, S.user.id).catch(() => null);
    S.cprefsOff = r === null;
    S.cprefs = Object.fromEntries((r || []).map((x) => [x.channel_id, { muted: !!x.muted, until: x.muted_until || null, left: !!x.left_at }]));
  }

  async function openChannel(id, toChat = true, draw = true) {
    S.ch = S.chans.find((c) => c.id === id) || S.archived.find((c) => c.id === id) || null; S.editing = null;
    const ch = S.ch;
    const [msgs] = await Promise.all([ch ? api.messages(ch.id) : [], loadReactions()]);
    if (S.ch !== ch) return;   // another chat was opened meanwhile
    S.msgs = msgs;
    if (toChat) { S.inChat = true; S.home = false; S.nav = 'chat'; S.pane = 'main'; if (!wideRight()) S.details = false; }
    if (!draw) { /* drawn by whoever asked */ } else if (S.home) renderHome(); else render();
    if (toChat && narrow()) Hist.move('main');   // S49
    if (S.ch && S.ch.kind === 'dm') loadSeen();
    if (S.ch) { await api.markRead(S.ch.id, S.user.id); S.unread[S.ch.id] = 0; renderSide(); }
  }

  function onLive(m) {
    if (!m || !S.team || m.workspace_id !== S.team.id) return;
    const lm = S.last && S.last[m.channel_id]; if (S.last && (!lm || lm.id === m.id || lm.created_at <= m.created_at)) S.last[m.channel_id] = m;
    if (S.ch && m.channel_id === S.ch.id) {
      const i = S.msgs.findIndex((x) => x.id === m.id);
      if (i >= 0) S.msgs[i] = m; else S.msgs.push(m);
      renderMsgs(true); renderList();
      if (!document.hidden) api.markRead(S.ch.id, S.user.id);
    } else if (m.user_id !== S.user.id && !m.deleted && !m.edited_at && !m.system) {   // M9: an edit isn't a new message (nor a line Link adds)
      S.unread[m.channel_id] = (S.unread[m.channel_id] || 0) + 1;
      if (!S.allChans.find((c) => c.id === m.channel_id)) loadChans().then(renderSide); else renderSide();
    }
    chatTitle();
  }
  // The tab title in chat: "(3) Riyeser Link Chat". The desktop apps read the unread count from it (they also still accept
  // "(3) Riyeser Team" from before the rename). A ringing call's "📞 ..." title is left alone.
  function chatTitle() {
    if (/^📞/.test(document.title)) return;
    const total = unreadTotal();
    document.title = (total ? `(${total}) ` : '') + NAME;
  }

  // Message text: safe HTML, links, @names, and Riyeser references (INV-1047, Q-0042, Booking 12, Job #12).
  // Links are kept whole: references and @names are only marked in the text between them (a link holding INV-1047 broke).
  function fmt(body) {
    return esc(body).split(/(\bhttps?:\/\/[^\s<]+)/g).map((h, i) => i % 2 ? `<a href="${h}" target="_blank" rel="noopener">${h}</a>`
      : h.replace(/\b(INV-\d+|Q-\d+|PO-\d+)\b/g, '<span class="chip inv">$1</span>')
        .replace(/\b((?:Booking|Job) #?\d+)\b/gi, '<span class="chip bk">$1</span>')
        .replace(/(^|\s)@([A-Za-z][\w'-]*)/g, '$1<span class="at">@$2</span>')).join('');
  }
  const dayName = (d) => { const t = new Date(); const y = new Date(Date.now() - 864e5); const s = (x) => x.toDateString();
    return s(d) === s(t) ? 'Today' : s(d) === s(y) ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); };
  const timeOf = (d) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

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
    S.homeData = Promise.all([lic, (owner ? api.storage(t.id).catch(() => null) : Promise.resolve(null)).then((v) => { S.homeStore = v; }),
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
      <div><h2 id="cxcentralh">Get Riyeser Central</h2><p>Your home screen on a Windows computer. Sign in with ${esc(S.user.email || 'your email')}, and it installs your applications.</p>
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
  // Your products (owner, 9 Dec 2026: no Riyeser Central; each program runs on its own). Signing in to a program with this
  // account starts that product's 30-day free trial for the business, once (activate_product); this lists where each stands.
  const PRODUCT_PAGES = { invoices: 'invoices', pos: 'pos' };
  function productLine(p) {
    const st = p.status;
    if (st === 'trial') return `Free trial: ${p.days_left === 1 ? '1 day' : (p.days_left || 0) + ' days'} left${p.trial_ends ? ` (ends ${esc(longDay(p.trial_ends))})` : ''}.`;
    if (st === 'active') return p.paid_until ? `Paid until ${esc(longDay(p.paid_until))}.` : 'On.';
    if (st === 'cancelled') return p.active && p.paid_until ? `Cancelled. Works until ${esc(longDay(p.paid_until))}.` : 'Cancelled.';
    if (st === 'ended') return 'Free trial ended. Your records are kept.';
    return 'Download it, then sign in to it with this account: that starts your 30-day free trial. No card needed.';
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
        <div class="pt-btns">${a.open ? `<a class="btn p acc" href="${a.open}">Open ${esc(a.name)}</a>` : ''}${a.file ? `<a class="btn${a.open ? '' : ' p acc'}" href="${REL}${a.file}">${win ? 'Download for Windows' : 'Windows download'}</a>` : ''}${a.page ? `<a class="pt-more" href="${a.page}">What it does</a>` : ''}</div>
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
          <div class="pt-btns"><button class="btn p" data-copy="${esc(t.company_code || '')}">Copy</button><a class="btn" href="mailto:?subject=${encodeURIComponent(`Join ${t.name} on Riyeser`)}&amp;body=${encodeURIComponent(`Sign up at https://riyeser.com/link/?signup and ask to join with this Business ID: ${t.company_code}`)}">Email it</a></div></article>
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
          <section class="pt-card pt-row"><span><b>Service status</b><small>Sign-in, Invoices online and payments</small></span><a class="pt-more" href="/status/">See status</a></section>
          ${api.supportChat && S.tickets !== null ? '<section class="pt-card pt-row"><span><b>Chat with Riyeser Support</b><small>Opens a chat straight away</small></span><button class="btn" id="hsupchat">Start a chat</button></section>' : ''}</div></div>`;
  }
  function ptAccountHtml(me, admin, solo, team) {
    const t = S.team;
    return `<div class="pt-head"><div><h1>Account</h1><p>Your business, your details and how you sign in.</p></div></div>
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
    if (tab === 'team' && S.ptAccess === undefined) { S.ptAccess = null; ptLoadTeam().then(() => { if (S.home && ptTab() === 'team') drawPortal(false); }); }
    if (tab === 'codes' && S.ptInvites === undefined) { S.ptInvites = null; ptLoadTeam().then(() => { if (S.home && ptTab() === 'codes') drawPortal(false); }); }
    const badge = { team: admin ? S.requests.length : 0, support: (S.tickets || []).reduce((a, x) => a + Number(x.unread || 0), 0) };
    $app.className = 'acct home ptl'; if (top) window.scrollTo(0, 0);
    const body = { apps: () => ptAppsHtml(owner, admin), team: ptTeamHtml, billing: ptBillingHtml, refunds: ptRefundsHtml, codes: ptCodesHtml, support: ptSupportHtml, account: () => ptAccountHtml(me, admin, solo, team) }[tab]();
    $app.innerHTML = `<div class="pt"><aside class="pt-side"><a class="pt-logo" href="/" aria-label="Riyeser">${wordmark(false)}</a>
        <div class="pt-biz"><span class="pt-av">${esc((t.name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</span><span><b>${esc(t.name)}</b><small>Business ID ${esc(t.company_code || '')}</small></span></div>
        ${S.teams.length > 1 ? `<select id="hsw" aria-label="Switch business">${S.teams.map((x) => `<option value="${x.id}"${x.id === t.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}
        <nav aria-label="Your account">${tabs.map(([id, l, i]) => `<a href="#${id}" class="pt-nav"${id === tab ? ' aria-current="page"' : ''}>${PT_IC[i] || ''}<span>${l}</span>${badge[id] ? `<span class="badge">${badge[id]}</span>` : ''}</a>`).join('')}</nav>
        <div class="pt-helpbox"><b>Need a hand?</b><span>A real person answers, usually the same day.</span><a class="btn sm" href="#support">Contact support</a></div>
        <button class="pt-out" id="hout">Sign out</button></aside>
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
      if (!(await ask(`Remove ${n} from ${t.name}? They can no longer sign in to its apps, on any device. Their records stay.`, { yes: 'Remove', danger: true }))) return;
      try { await api.removePerson(t.id, b.dataset.rm); await refreshCompany(); phMsg(`${esc(n)} was removed.`, 'ok'); } catch (err) { tell(plainError(err)); } }));
    $$('[data-ok]').forEach((b) => b.onclick = mg(async () => { try { await api.decideJoin(b.dataset.ok, true, 'staff', false, []); await refreshCompany(); phMsg('Approved. They can sign in now.', 'ok'); } catch (err) { tell(plainError(err)); } }));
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
    const unread = Object.values(S.unread || {}).reduce((a, b) => a + (b || 0), 0);
    const calls = lic && lic.modules && lic.modules.calls;
    $app.className = 'acct home'; if (top) window.scrollTo(0, 0);
    const nav = [['cx-home', 'Home', 'home'], ...(APPS_ON || CHAT_ON ? [['cx-apps', 'Apps', 'grid']] : []), ...(owner && APPS_ON ? [['cx-billing', 'Billing', 'card']] : []), ['cx-account', 'Account', 'user']];
    $app.innerHTML = `<header class="htop"><a class="hbrand" href="/" aria-label="Riyeser">${wordmark(false)}</a>
        ${S.teams.length > 1 ? `<select id="hsw" aria-label="Switch business">${S.teams.map((x) => `<option value="${x.id}"${x.id === t.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}
        <a class="hlink" href="/help.html">Help</a><button class="btn sm" id="hout">Sign out</button></header>
      <div class="cxwrap"><nav class="cxnav" aria-label="Your account">${nav.map(([id, l, i]) => `<a href="#${id}" data-cxnav="${id}"><span class="cxni" aria-hidden="true">${CX_ICONS[i]}</span>${l}</a>`).join('')}</nav>
      <main class="hmain cx" id="cxhome">
        ${APPS_ON ? cxHomeHtml(owner) : cxFreshHtml()}
        ${APPS_ON || CHAT_ON ? `<section class="cxsec" id="cx-apps" aria-labelledby="cxappsh2"><h2 class="cxh" id="cxappsh2">Apps</h2>
        ${CHAT_ON ? `<h3 class="hsec">Riyeser Link Chat</h3>
        ${linkOff() ? `<div class="hnote lk-lock" id="hlinkoff" role="status"><b>Riyeser Link Chat is paused: chat is read-only.</b> Its 30 free days have ended. Everyone can still read every message, and nothing is deleted. ${owner ? `To send messages again, add Riyeser Link Chat to your plan (${usd(PRICE_LINK)} per business/month, ${PRICE.users_included} people included). <button class="btn p sm" id="haddlink">Add Riyeser Link Chat</button>` : `To send messages again, ask the owner to add Riyeser Link Chat on the Riyeser home page (Add to my plan).`}</div>` : ''}
        <div class="happs"><div class="happ hteam"><img src="/assets/icons/link.svg" alt=""><div><b>Riyeser Link Chat${unread ? ` <span class="badge">${unread}</span>` : ''}</b>
          <small>Business chat features for the people you work with, your staff and other locations: channels, direct messages and shared files. Included in Riyeser Business Suite.</small>
          ${linkOff() ? `<span class="pl bad">Read-only</span>` : ''} ${!owner ? '' : calls ? licLine(lic, 'calls') : '<span class="pl">Free for 30 days</span>'}</div>
          <div class="hbtns"><button class="btn p sm" id="hchat">Open</button><a class="btn sm" href="${REL}RiyeserTeam-Setup.exe">Download for Windows</a></div></div>
          ${CALLS_ON && admin ? `<button class="happ hphones" id="hphones"><img src="/assets/icons/link-office.svg" alt=""><div><b>Phones</b><small>Desk phones and Riyeser Link Office: the server address for phones, who has which phone, passwords and Do not disturb.</small>${calls && owner ? licLine(lic, 'calls') : ''}</div><span class="go">Open →</span></button>` : ''}
          ${CALLS_ON ? '' : '<!--'}<button class="happ hphones" id="hmyphone"><img src="/assets/icons/link-office.svg" alt=""><div><b>My phone</b><small>Your extension, your desk phone, and how to set it up. Do not disturb.</small></div><span class="go">Open →</span></button>${CALLS_ON ? '' : '-->'}</div>` : ''}
        ${APPS_ON ? `<h3 class="hsec">Applications for your computer <small>Start with Riyeser Central: it installs and updates the rest.</small></h3>
        <div class="happs">${APPS.map(([id, n, d, file, key]) => `<a class="happ" href="${REL}${file}"><img src="/assets/icons/${id}.svg" alt=""><div><b>${n}</b><small>${d}</small>${owner || key === 'free' ? licLine(lic, key) : ''}</div><span class="go">Download</span></a>`).join('')}</div>
        <p class="muted small hfoot">Windows 10 and 11. <a href="/help.html">Help Centre</a> · <a href="/pricing.html">Pricing</a></p>` : ''}</section>` : ''}
        ${owner && APPS_ON ? `<section class="cxsec" id="cx-billing" aria-labelledby="cxbillh"><h2 class="cxh" id="cxbillh">Billing</h2>
        ${lic ? `<h3 class="hsec" id="hplanv">Your plan <small>${lic.seats ? `${peopleText(lic)}${lic.early_bird ? ' · founding price' : ''} · ` : ''}${S.billing ? 'To add applications or pay, use Billing below.' : 'To change your plan, contact Riyeser.'}</small></h3>
        <div class="hplan">${[['basic', 'Accounting Basics'], ['plus', 'Accounting Plus'], ['bookings', 'Bookings'], ['calls', 'Riyeser Link Chat'], ['payroll', 'Payroll'], ['pos', 'POS']]
          .filter(([k]) => lic.modules[k] && lic.modules[k].status !== 'available').map(([k, n]) => `<div><span>${n}</span><span class="hpst">${licLine(lic, k)}${S.billing && (lic.modules[k].status === 'trial' || practiceMod(k)) ? ` <button class="btn sm p" data-buynow="${k}">Buy now</button>` : ''}</span></div>`).join('')}</div>` : ''}
        ${S.homeStore ? `${lic ? '' : '<h3 class="hsec" id="hplanv">Your plan</h3>'}${storageHtml(S.homeStore)}` : ''}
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
          <button class="btn" id="hreq">Join requests${S.requests.length ? ` <span class="badge">${S.requests.length}</span>` : ''}</button><button class="btn" id="hhist">History</button><button class="btn" id="hconn">Website connections</button>` : ''}
          <button class="btn" id="hsec">Security</button><button class="btn" id="hpw">Change password</button></div></section>
        ${myDetailsHtml(me, admin)}
        ${helpHtml()}</section>
      </main></div>`;
    const on = (sel, fn) => { const el = $app.querySelector(sel); if (el) el.onclick = fn; };
    on('#hchat', async () => { if (S.wsReady) await S.wsReady.catch(() => {}); S.home = false; render(); Hist.move(narrow() ? S.pane || 'list' : 'list'); });
    on('#hphones', mg(() => phonesPage('home'))); on('#hmyphone', () => myPhonePage('home'));
    on('#haddlink', () => addToPlan({ add: ['calls'], buy: true }));
    $app.querySelectorAll('[data-buynow]').forEach((b) => b.onclick = () => addToPlan({ add: [b.dataset.buynow], buy: true, buyNow: true }));
    on('#hout', async () => { await api.signOut(); S.team = null; gate(); });
    on('#hco', () => companyInfo(false));
    on('#hsetupx', () => { try { localStorage.setItem('riyeser.setup.hidden.' + t.id, '1'); } catch { /* not remembered */ } const el = $app.querySelector('#hsetup'); if (el) el.remove(); });
    $app.querySelectorAll('[data-setup]').forEach((b) => b.onclick = { details: () => companyInfo(false), mfa: security, people: mg(peopleAccess),
      pc: () => { location.href = '/download/central.html'; }, plan: () => addToPlan({ buy: false }) }[b.dataset.setup]);
    on('#hppl', mg(peopleAccess)); on('#hreq', mg(joinRequests)); on('#hhist', mg(showHistory)); on('#hconn', mg(() => connectionsPage('home'))); on('#hsec', security); on('#hpw', changePassword); on('#hmfa', security);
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
  // riyeser.com/link/?help opens Get help; ?help#T-10234 (the link in our emails) opens that request; ?help#report opens Report an issue.
  function helpLink() {
    const h = decodeURIComponent(location.hash.replace(/^#/, '')).toUpperCase();
    const t = /^T-\d+$/.test(h) && (S.tickets || []).find((x) => x.ref === h);
    if (t || h === 'REPORT') { S.helpShown = true; params.delete('help'); history.replaceState(history.state, '', location.pathname + (params.toString() ? '?' + params : '')); return t ? openTicket(t.id) : reportIssue(); }
    return getHelp();
  }

  // ------------------------------------------------------------------ paying: Add to my plan / Pay, and Billing (the owner only)
  // riyeser.com's Buy now and Start free buttons come here as ?signup&add=plus,payroll&users=5&period=yearly&buy=1: after
  // sign-in the owner gets "Add to my plan" for those programs. The total uses PRICE (the same list as prices.mjs and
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
      return modal(`<h3>Add to the plan</h3><p>Only the owner of ${esc(S.team.name)}${ownerP ? ` (${esc(ownerP.display_name)})` : ''} can pay for Riyeser. Ask them to sign in at riyeser.com/link and choose <b>Add to my plan</b>.</p>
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
  // On the home page, after sign-in: ?add (from riyeser.com's buttons), ?paid / ?paycancel (back from PayPal).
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
  /** Your own sign-in email (owner, 7 Dec 2026: a wrong email couldn't be fixed). Riyeser emails a link to confirm the new one. */
  function changeMyEmail() {
    modal(`<h3>Change my email</h3><p>You sign in with your email. Type the new one: Riyeser emails a link to confirm it (and a notice to <b>${esc((S.user && S.user.email) || 'your current email')}</b>). Until you open the link, you keep signing in with the old one.</p>
      <form id="cef" novalidate><label class="f"><span>New email</span><input name="email" type="email" required maxlength="254" autocomplete="email" inputmode="email"></label>
      <div id="ceerr"></div><div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">Send the link</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      d.querySelector('#cef').onsubmit = async (e) => { e.preventDefault(); const em = String(new FormData(e.target).get('email') || '').trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { d.querySelector('#ceerr').innerHTML = '<div class="err">Type your new email address, like ana@example.com.</div>'; return; }
        if (S.user && em === String(S.user.email || '').toLowerCase()) { d.querySelector('#ceerr').innerHTML = '<div class="err">That’s already your email.</div>'; return; }
        try { await api.changeEmail(em); close(); phMsg(`Check ${em} for the link to confirm it. Until then you sign in with your old email.`, 'ok'); }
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
  const TOPICS = [['program', 'A problem with a program'], ['signin', 'Signing in'], ['billing', 'Billing or my plan'], ['other', 'Something else']];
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
  // A business that Riyeser has closed (or suspended): a plain message at sign-in.
  function closedScreen(b) {
    $app.className = 'acct'; document.title = 'Riyeser'; tabIcon(false);
    $app.innerHTML = `<div class="gate"><div class="gcard"><div class="glogo">${wordmark()}</div>
      <h1>${esc(b.name)}</h1><p>This business is closed. Contact Riyeser support.</p>
      <button class="btn p w" id="gh">💬 Contact Riyeser support</button>
      <div class="alt"><button class="linkbtn" id="so">Sign out</button></div></div></div>`;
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
  // Your status: what you can choose (Available, Busy / Do not disturb, At lunch, Away, Unavailable), and what shows by itself.
  const STATUS = { available: 'Available', dnd: 'Busy · Do not disturb', busy: 'Busy · Do not disturb', lunch: 'At lunch 🍽', away: 'Away', unavailable: 'Unavailable', call: 'On a call', offline: 'Offline' };
  const CHOICES = CALLS_ON ? [['available', 'Available', 'Calls and messages come through'], ['dnd', 'Busy · Do not disturb', 'Calls don\'t ring you; messages arrive quietly'],
    ['lunch', 'At lunch 🍽', 'Calls don\'t ring you'], ['away', 'Away', 'Calls still ring you'], ['unavailable', 'Unavailable', 'Calls don\'t ring you']]
    : [['available', 'Available', 'Messages come through'], ['dnd', 'Busy · Do not disturb', 'Messages arrive quietly'],
      ['lunch', 'At lunch 🍽', 'Out for lunch'], ['away', 'Away', 'Not at your desk'], ['unavailable', 'Unavailable', 'Not working right now']];
  const NO_RING = ['dnd', 'lunch', 'unavailable'];   // these don't ring (the database refuses to ring them too)
  // older choices: Busy is Busy / Do not disturb now, and "Appear offline" is Unavailable
  const normManual = (m) => (m === 'busy' ? 'dnd' : m === 'offline' ? 'unavailable' : CHOICES.some((c) => c[0] === m) && m !== 'available' ? m : null);
  const clock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const REACTIONS = ['👍', '✅', '❤️', '😂', '🎉', '👀'];
  const EMOJI = ['😀', '😊', '😂', '😉', '😍', '🙏', '👍', '👏', '🙌', '💪', '✅', '❌', '🎉', '🔥', '⭐', '❤️', '👀', '🤔', '😅', '😢', '☕', '🚚', '🔧', '📞'];
  const MAX_FILE = 25 * 1024 * 1024;
  // File storage for each business: the bar for owners and admins ("1.2 GB of 2 GB used"), a warning at 80%.
  const gbText = (n) => { const g = n / GB; return `${g >= 10 || Number.isInteger(g) ? Math.round(g) : g.toFixed(1)} GB`; };
  const usedText = (n) => (n < 0.1 * GB ? sizeText(n) : gbText(n));
  // The storage is only space for files shared in Link chats (not website, email or cloud hosting). Chat files can't be
  // deleted yet, so the full / nearly full messages point to Riyeser support (or adding Riyeser Link Chat), never "free up space".
  const STORE_WHAT = 'space for files shared in Link chats (not website, email or cloud hosting)';
  const STORE_MORE = (plus) => (plus ? 'Contact Riyeser support for more space.' : `Add Riyeser Link Chat to your plan to upload again (${STORAGE_GB.link} GB), or contact Riyeser support.`);
  const STORE_FULL = (plus) => (plus ? `Your business has used its ${STORAGE_GB.link} GB of ${STORE_WHAT}. ${STORE_MORE(true)}` : `Riyeser Link Chat is paused, so new files can't be sent. ${STORE_MORE(false)}`);
  const NEAR_FULL = 'Your business is close to its file storage limit. Ask the owner to contact Riyeser support.';
  function storageHtml(st) {
    if (!st || st.limit == null) return '';
    const pct = Math.max(0, Math.min(100, Number(st.pct) || 0)); const warn = pct >= 80;
    return `<div class="stor${warn ? ' warn' : ''}" id="stor"><div class="stor-h"><b>File storage</b><span>${usedText(Number(st.used) || 0)} of ${gbText(Number(st.limit))} used</span></div>
      <div class="sbar" role="progressbar" aria-label="File storage used" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      ${warn ? `<p class="stor-w">⚠️ ${pct >= 100 ? 'Full.' : `${Math.round(pct)}% used.`} ${STORE_MORE(!!st.plus)}</p>` : ''}
      <small class="muted">This is ${STORE_WHAT}: ${STORAGE_GB.link} GB per business with Riyeser Link Chat. Nothing is ever deleted for you.</small></div>`;
  }
  const personOf = (uid) => S.people.find((p) => p.user_id === uid) || null;
  // Riyeser Link Chat is team chat only for now (owner, 3 Dec 2026): no extensions, calls or ring groups while the phones are off
  const extOf = (uid) => (CALLS_ON && (personOf(uid) || {}).extension) || null;
  const canCall = () => CALLS_ON && plus();

  // ---- ring groups: who answers each branch's number and each group's own number (Sales 300)
  // S.groups comes from ring_groups_list. A database without ring groups yet gives null: then a branch's number rings
  // everyone in the branch, as it always did.
  function groups() {
    if (!CALLS_ON) return [];
    if (Array.isArray(S.groups)) return S.groups;
    return (S.branches || []).filter((b) => b.extension).map((b) => ({ id: 'b:' + b.id, branch_id: b.id, name: b.name, extension: b.extension, strategy: 'all', ring_seconds: 15,
      timeout_seconds: 30, fallback: 'missed', legacy: true, members: b.people.map((u) => ({ user_id: u, name: nameOf(u), extension: extOf(u) })) }));
  }
  const groupById = (id) => groups().find((g) => g.id === id) || null;
  const groupOfBranch = (b) => groups().find((g) => g.branch_id === b) || null;
  const STRAT = { all: 'ring all at once', order: 'ring in order', rotate: 'rotate' };
  const firstName = (m) => (m.user_id === S.user.id ? 'You' : String(m.name || '').split(/\s+/)[0] || m.extension);
  // "Ana, Sam · ring in order", or that nobody is chosen yet
  function groupWho(g, max = 3) {
    const ms = g.members || [];
    if (!ms.length) return g.fallback === 'group' || g.fallback === 'person' ? `Nobody chosen yet · calls go to ${fallbackText(g)}` : 'Nobody chosen yet — calls go to missed';
    const names = ms.slice(0, max).map(firstName).join(', ') + (ms.length > max ? ` +${ms.length - max}` : '');
    return `${names} · ${STRAT[g.strategy] || STRAT.all}`;
  }
  function fallbackText(g) {
    if (g.fallback === 'group') { const o = groupById(g.fallback_group); return o ? `${o.name}${o.extension ? ` (${o.extension})` : ''}` : 'another group'; }
    if (g.fallback === 'person') return nameOf(g.fallback_user);
    return 'missed calls';
  }
  const groupsToCheck = () => (Array.isArray(S.groups) ? S.groups.filter((g) => g.needs_review) : []);
  const plus = () => !!(S.features && S.features.calls);
  // Riyeser Link Chat off: its trial is over and it isn't paid (team_features.link false). A database before pricing v2 has
  // no 'link' at all, and chat stays as it was.
  function linkOff() { return !!(S.features && S.features.link === false); }
  const otherIn = (c) => (c && c.kind === 'dm' ? c.people.find((p) => p !== S.user.id) || S.user.id : null);
  const dmWith = (uid) => S.chans.find((c) => c.kind === 'dm' && c.people.includes(uid) && (uid !== S.user.id || c.people.every((p) => p === uid)));
  const sizeText = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  const whenShort = (t) => { const d = new Date(t); const y = new Date(Date.now() - 864e5);
    return d.toDateString() === new Date().toDateString() ? timeOf(d) : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
  const durText = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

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
  // Away also comes by itself after 10 minutes without using Riyeser Link Chat. Never chosen: "On a call" (while a call is
  // going on, in this app or on your desk phone) and "Offline" (Riyeser Link Chat isn't open).
  const Presence = (() => {
    const AWAY_AFTER = 10 * 60000; const BEAT = 60000; const STALE = 3 * 60000;
    let lastActive = Date.now(); let awaySince = null; let lastSent = ''; let lastBeat = 0; let timer = null; let off = false; let fakeNow = null; let ticks = 0;
    const now = () => fakeNow || Date.now();
    const onCall = () => { const c = Calls.current; return !!(c && ['live', 'connecting', 'calling'].includes(c.status)); };
    const timeUp = (u) => !!u && Date.parse(u) <= now();
    function mine() {
      const m = S.myManual || null; const st = m || (now() - lastActive > AWAY_AFTER ? 'away' : 'available');
      if (st === 'away' && !awaySince) awaySince = new Date(m === 'away' ? now() : lastActive).toISOString();   // "Away (12m)": since they last used Riyeser Link Chat
      if (st !== 'away') awaySince = null;
      return { user_id: S.user.id, status: st, manual: m, custom_text: S.myText || '', on_call: onCall(), desk_call: !!S.myDesk, until_at: m ? S.myUntil || null : null,
        away_since: awaySince, fresh: true, at: Date.now() };
    }
    function info(uid) {
      if (S.user && uid === S.user.id) return mine();
      const p = S.presence[uid]; const desk = !!(p && p.desk_call);
      if (!p || !p.fresh || Date.now() - (p.at || 0) > STALE || p.status === 'offline') return { status: 'offline', custom_text: '', on_call: false, desk_call: desk };
      const st = p.status === 'busy' ? 'dnd' : p.status;
      if (p.until_at && timeUp(p.until_at) && st !== 'available') return { ...p, status: 'available', until_at: null, custom_text: '' };
      return { ...p, status: st };
    }
    const calling = (p) => CALLS_ON && !!(p.on_call || p.desk_call);
    // "At lunch until 1:00 pm", "Busy · Do not disturb", "On a call", "Away (12m)", "Offline"
    function text(uid) {
      const p = info(uid);
      if (calling(p)) return 'On a call';
      if (p.status === 'offline') return 'Offline';
      // Away by itself (not chosen): since when
      if (p.status === 'away' && !p.until_at && !(uid === S.user.id && S.myManual)) {
        const m = p.away_since ? Math.max(1, Math.round((now() - Date.parse(p.away_since)) / 60000)) : 0;
        return `Away${m ? ` (${m < 60 ? m + 'm' : Math.round(m / 60) + 'h'})` : ''}`; }
      return (STATUS[p.status] || 'Available') + (p.until_at ? ` until ${clock(p.until_at)}` : '');
    }
    const note = (uid) => info(uid).custom_text || '';
    const cls = (uid) => { const p = info(uid); return calling(p) ? 'call' : p.status; };
    const dot = (uid) => `<i class="pd st-${cls(uid)}" title="${esc(text(uid))}"></i>`;
    // Busy / Do not disturb, At lunch and Unavailable don't ring (whether or not their Riyeser Link Chat is open now).
    function quiet(uid) {
      if (S.user && uid === S.user.id) return NO_RING.includes(S.myManual);
      const p = S.presence[uid]; if (!p) return false;
      const chosen = p.manual || (p.status !== 'offline' ? p.status : null);
      return NO_RING.includes(chosen === 'busy' ? 'dnd' : chosen) && !timeUp(p.until_at);
    }
    async function send(force) {
      if (!S.team || off) return;
      const p = mine(); const key = [p.status, p.manual, p.custom_text, p.on_call, p.until_at].join('|');
      if (!force && key === lastSent && Date.now() - lastBeat < BEAT) return;
      lastSent = key; lastBeat = Date.now();
      try { await api.setPresence(S.team.id, { status: p.status, manual: p.manual, text: p.custom_text, on_call: p.on_call, away_since: p.away_since, until: p.until_at }); }
      catch (e) { if (/PGRST202|Could not find|schema cache|does not exist/i.test(String(e && e.message))) off = true; }
    }
    function changed() { send(); paintMine(); }
    function tick(at) {
      if (at) fakeNow = at;
      if (S.myManual && timeUp(S.myUntil)) { choose('available'); return; }   // "until 1pm" is over: Available again
      const before = lastSent; send(); if (lastSent !== before) { paintMine(); paintOthers(); }
      if (++ticks % 4 === 0 && S.team && !off) load(true).then(paintOthers).catch(() => {});   // desk phone calls (Riyeser Link Office) each minute
    }
    function active() { const was = now() - lastActive > AWAY_AFTER; lastActive = Date.now(); fakeNow = null; if (was) changed(); }
    function start() {
      if (timer) return;
      ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((e) => addEventListener(e, active, { passive: true }));
      let mv = 0; addEventListener('pointermove', () => { if (Date.now() - mv > 5000) { mv = Date.now(); active(); } }, { passive: true });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) active(); });
      addEventListener('pagehide', () => { if (S.team && !off) api.setPresence(S.team.id, { status: 'offline', manual: S.myManual || null, text: S.myText || '', on_call: false, until: S.myManual ? S.myUntil || null : null }).catch(() => {}); });
      timer = setInterval(() => tick(), 15000);
    }
    async function load(again) {
      if (!again) { S.presence = {}; off = false; }
      const rows = await api.presence(S.team.id).catch(() => null);
      if (rows === null) { if (!again) off = true; return; }
      for (const r of rows) {
        if (r.user_id === S.user.id) { S.myDesk = !!r.desk_call;
          if (S.myManual === undefined) { S.myManual = normManual(r.manual); S.myText = r.custom_text || ''; S.myUntil = r.until_at || null; } continue; }
        S.presence[r.user_id] = { ...r, at: Date.now() };
      }
    }
    function onRow(r) { if (!r || !r.user_id || r.user_id === S.user.id) return; const was = S.presence[r.user_id] || {};
      S.presence[r.user_id] = { desk_call: was.desk_call, ...r, fresh: r.status !== 'offline', at: Date.now() }; paintOthers(); }
    // A choice from the status menu. until: an ISO time, or null for "until I change it". Busy / Do not disturb, At lunch
    // and Unavailable also turn on Do not disturb on your desk phone (Riyeser Link Office), and back off afterwards.
    async function choose(manual, opts = {}) {
      const wasQuiet = NO_RING.includes(S.myManual); const m = normManual(manual);
      if (m !== S.myManual) S.myUntil = null;
      S.myManual = m; if ('until' in opts) S.myUntil = m ? opts.until : null; if (!m) S.myUntil = null;
      if (opts.text !== undefined) S.myText = opts.text;
      lastActive = Date.now(); changed();
      const nowQuiet = NO_RING.includes(S.myManual);
      if (nowQuiet !== wasQuiet && api.linkMyDnd) api.linkMyDnd(S.team.id, nowQuiet).catch(() => {});
    }
    return { start, load, onRow, info, text, note, dot, cls, quiet, choose, changed, tick, status: () => mine().status, get off() { return off; } };
  })();
  function paintMine() {
    const b = document.getElementById('stbtn');
    if (b) { b.innerHTML = `${Presence.dot(S.user.id)}<span class="stt">${esc(Presence.text(S.user.id))}</span>${ic('down')}`; b.dataset.st = Presence.cls(S.user.id); }
    document.querySelectorAll('.pd-me').forEach((x) => { x.outerHTML = Presence.dot(S.user.id).replace('class="pd', 'class="pd pd-me'); });
  }
  function paintOthers() {
    if (!document.getElementById('lkshell')) return;
    renderList(); renderRight(); if (S.nav === 'people') { if (!document.activeElement || document.activeElement.id !== 'cfind') renderMain(); } else if (S.nav === 'chat' && S.ch && S.ch.kind === 'dm') renderHead();
  }

  // ---- Management (owners and admins): locked. Opening it asks for a fresh code from the authenticator app (two-step
  // sign-in), every time; it locks again after 15 minutes without anything done in it, and when you sign out or reload.
  // The database still checks two-step sign-in (aal2) for every change, whatever this page shows.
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
    if (!facs.length) { S.mfaOn = false; if (optionalNoApp()) { Mgmt.begin(); renderTop(); if (then) then(); return; } return security(); }   // no two-step sign-in yet: setting it up is the only step (unless the owner made it optional)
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

  // ---- Easier two-step sign-in (owner, 5 Dec 2026): "Trust this browser", backup codes, an emailed code, the owner's
  // sign-in rules and your own Settings → Sign-in and security page. Riyeser's server decides every time (team-chat.sql,
  // "Easier two-step"): a trusted browser only skips the code inside the window the business chose since a real code was
  // last typed on it, and billing, owner level and the sign-in rules still need a code from the app.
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
    // Signed in with the password: does this browser's trust unlock it without a code? (the server checks the window)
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
      <label class="f ts-bk" hidden><span>Backup code</span><input name="backup" id="${p}backup" autocomplete="off" spellcheck="false" autocapitalize="none" maxlength="12" class="dpn ts-bkin" placeholder="xxxxx-xxxxx" aria-label="Backup code"><small class="fhint">One of the 10 codes you saved when you turned two-step sign-in on. Each works once.</small></label>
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
          S.afterNote = `Backup code used. ${r.left === 1 ? '1 backup code is' : `${r.left} backup codes are`} left.${r.left <= 3 ? ' Make new ones in Settings → Sign-in and security.' : ''}`;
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

  // Something that needs a fresh code from the app (new backup codes, turning two-step off, the sign-in rules): ask for it, then go on.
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
      <p>${fresh ? 'Two-step sign-in is on. ' : ''}If you lose your phone, each of these codes lets you sign in <b>once</b>. Print them or save them somewhere safe, away from your phone. <b>This is the only time Riyeser shows them.</b></p>
      <ol class="ts-codes" id="tscodes">${codes.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ol>
      <div class="ts-codebtns"><button class="btn" id="tsprint">${ic('print')} Print</button><button class="btn" id="tsdl">${ic('download')} Download</button><button class="btn" id="tscopy">Copy</button></div>
      <p class="muted small">New codes replace these. Settings → Sign-in and security shows how many are left.</p>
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

  // ---- Settings → Sign-in and security: methods, trusted devices, backup codes left, turning it off, help
  const TS_EV = { device_trusted: 'Trusted a device', device_removed: 'Removed a trusted device', device_used: 'Signed in on a trusted device', backup_made: 'Made new backup codes',
    backup_used: 'Used a backup code', email_sent: 'An email code was sent', email_used: 'Signed in with an emailed code', two_step_off: 'Turned two-step sign-in off', wrong_code: 'A wrong code was typed' };
  const when = (t) => (t ? new Date(t).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  function signinHtml() {
    const st = S.ts; const on = !!(st ? st.app : S.mfaOn); const mine = TS.mine();
    if (!st) return `<div class="lk-set">${card('Two-step sign-in', `${setRow('shield', 'Two-step sign-in', twoOk() ? 'On: signing in needs a code from your authenticator app.' : 'Off. Turn it on so a stolen password isn\'t enough.', `<button class="btn sm" id="ts-manage">${twoOk() ? 'Manage' : 'Turn on'}</button>`)}
      ${setRow('lock', 'Password', '', '<button class="btn sm" id="ts-pw">Change</button>')}`)}<p class="muted small">Reading your sign-in settings…</p></div>`;
    const r = st.rules || {}; const w = Number(r.window_hours ?? 8); const left = (st.backup || {}).left || 0; const devs = st.devices || [];
    const viaTxt = { device: `this ${thisKind()} is trusted${st.until ? `, until ${when(st.until)}` : ''}`, backup: 'a backup code', email: 'an emailed code' }[st.via] || (st.aal === 'aal2' ? 'your authenticator app' : 'your password only');
    const tick = (ok, t, sub, right = '') => `<div class="ts-m"><span class="ts-mi ${ok ? 'on' : ''}">${ic(ok ? 'check' : 'x')}</span><span><b>${t}</b><small>${sub}</small></span>${right}</div>`;
    const emailSub = st.email_available ? 'If you can’t use your app, Riyeser can email you a code. Your business’s owner and admins are told each time.'
      : !r.email_codes ? 'Your business has turned email codes off.' : 'Not available yet: Riyeser hasn’t switched on instant email sending.';
    return `<div class="lk-set ts-page">
      ${card('Two-step sign-in', `<div class="ts-head"><span class="ts-badge ${on ? 'on' : 'off'}">${ic('shield')}${on ? 'On' : 'Off'}</span>
          <p>${on ? 'Signing in needs your password <b>and</b> something only you have. That stops someone who learns your password.' : 'Only your password protects your account. Turn two-step sign-in on so a stolen password isn’t enough.'}</p></div>
        ${on ? `<div class="ts-ms">${tick(true, 'Authenticator app', 'Microsoft Authenticator, Google Authenticator or similar on your phone. Your main way in.')}
          ${tick(left > 0, `Backup codes: ${left} of 10 left`, left ? `For when your phone isn’t to hand. Made ${when((st.backup || {}).made_at)}.` : 'None yet. Make some now, in case you lose your phone.', `<button class="btn sm" id="ts-bk">${left ? 'Make new codes' : 'Make codes'}</button>`)}
          ${tick(!!st.email_available, 'Email code', emailSub)}</div>
          <p class="ts-now">${ic('info')}<span>This sign-in was unlocked with ${esc(viaTxt)}.</span></p>` : ''}
        <div class="ts-foot">${on ? (st.can_turn_off ? '<button class="btn" id="ts-off">Turn off two-step sign-in</button>' : `<span class="ts-req">${ic('lock')}Your business needs two-step sign-in for owners and admins, so it stays on.</span>`) : '<button class="btn p" id="ts-on">Turn on (2 minutes)</button>'}
          <button class="btn" id="ts-pw">${ic('lock')} Change password</button></div>`, '', 'ts-main')}
      ${on ? card('Trusted devices', `<p class="ts-p">${w > 0 ? `A trusted ${thisKind()} doesn’t ask for a code for <b>${esc(windowName(w))}</b> after each code you type there (your business’s choice). Trust lasts 30 days. Remove any you don’t use or don’t recognise.` : 'Your business asks for a code every time, so trusted devices don’t skip the code at the moment.'}</p>
        ${devs.length ? `<ul class="ts-devs" role="list">${devs.map((d) => `<li class="ts-dev"><span class="ts-di">${ic('monitor')}</span><span class="ts-dt"><b>${esc(d.label)}${mine && mine.id === d.id ? ` <span class="ts-this">This ${thisKind()}</span>` : ''}</b>
            <small>Trusted until ${esc(when(d.expires_at))}${d.last_used_at ? ` · last used ${esc(Date.now() - Date.parse(d.last_used_at) < 864e5 ? ago(d.last_used_at) : when(d.last_used_at))}` : ''}</small></span><button class="btn sm" data-ts-rm="${esc(d.id)}" aria-label="Remove ${esc(d.label)}">Remove</button></li>`).join('')}</ul>
          ${devs.length > 1 ? '<div class="ts-foot"><button class="btn sm" id="ts-rmall">Remove all</button></div>' : ''}`
        : `<div class="empty"><b>No trusted devices</b>Tick “Trust this ${thisKind()} for 30 days” when you type a code.</div>`}`, '', 'ts-devices') : ''}
      ${on && (st.recent || []).length ? card('Recent activity', `<ul class="ts-act" role="list">${st.recent.slice(0, 8).map((e) => `<li><span>${esc(TS_EV[e.kind] || e.kind)}${e.kind === 'backup_used' && e.detail && e.detail.left != null ? ` (${e.detail.left} left)` : ''}</span><time>${esc(when(e.at))}</time></li>`).join('')}</ul>`) : ''}
      ${card('Help', `<ul class="ts-help">
        <li><b>Lost your phone?</b> Sign in with a backup code, then turn two-step sign-in off and on again with your new phone. No backup codes? Ask your business’s owner or Riyeser Support to reset it.</li>
        <li><b>New phone?</b> Turn two-step sign-in off and on again, and scan the new QR code with the new phone.</li>
        <li><b>Shared or public computer?</b> Don’t tick “Trust this ${thisKind()}”, and sign out when you finish.</li>
        <li><b>Email code arrived you didn’t ask for?</b> Someone may know your password. Change it now and tell your business’s owner.</li></ul>`)}
    </div>`;
  }
  function wireSignin(el) {
    const on = (id, fn) => { const b = el.querySelector(id); if (b) b.onclick = fn; };
    on('#ts-manage', security); on('#ts-on', security); on('#ts-pw', changePassword); on('#ts-bk', () => newBackupCodes(false));
    on('#ts-off', async () => {
      if (!(await ask('Without it, your password alone gets into your account. Your backup codes and trusted devices stop working too.', { title: 'Turn off two-step sign-in?', yes: 'Turn it off', danger: true }))) return;
      const go = async () => { await api.tsOff(); S.aal = 'aal1'; S.mfaOn = false; S.grant = null; TS.forget(); Mgmt.lock(); await tsLoad(); renderSide(); renderMain(); phMsg('Two-step sign-in is off.', 'ok'); };
      try { await go(); } catch (e) { if (needsFresh(e)) freshCode('To turn two-step sign-in off, type a code from your authenticator app (or a backup code) first.', () => go().catch((x) => tell(plainError(x)))); else tell(plainError(e)); }
    });
    const rm = async (id) => { try { await api.tsDeviceRemove(id); const m = TS.mine(); if (!id || (m && m.id === id)) TS.forget(); await tsLoad(); renderMain(); phMsg(id ? 'Removed. It asks for a code next time.' : 'Removed. Every device asks for a code next time.', 'ok'); } catch (e) { tell(plainError(e)); } };
    el.querySelectorAll('[data-ts-rm]').forEach((b) => b.onclick = () => rm(b.dataset.tsRm));
    on('#ts-rmall', async () => { if (await ask('Every trusted device asks for a code next time, this one too.', { title: 'Remove all trusted devices?', yes: 'Remove all' })) rm(null); });
    if (!S.ts || Date.now() - (S.tsAt || 0) > 30000) { S.tsAt = Date.now(); tsLoad().then(() => { if (S.nav === 'signin' && document.getElementById('mview')) renderMain(); }); }
  }

  // ---- your look: Dark (navy/purple, the default), Light, or Match my computer, and an accent colour.
  // Kept with your account (riyeser_prefs), and in this browser so it shows straight away. Sign-in and Riyeser home stay Riyeser blue.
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
    modal(`<h3>${ic('palette')} Appearance</h3><p>Choose how Riyeser Link Chat looks for you. It follows you to every PC and phone you sign in on.</p>
      <div class="tpick" role="radiogroup" aria-label="Theme">${THEMES.map(([k, n, d]) => `<label class="tcard"><input type="radio" name="theme" value="${k}"${p.theme === k ? ' checked' : ''}>
        ${k === 'system' ? `<span class="tprev tp-split" aria-hidden="true">${prev('dark')}${prev('light')}</span>` : prev(k)}<b>${n}</b><small>${d}</small></label>`).join('')}</div>
      <h4 class="ahh">Accent colour</h4><div class="apick" role="radiogroup" aria-label="Accent colour">${ACCENTS.map(([k, n, c]) => `<label class="acc" title="${esc(n)}"><input type="radio" name="accent" value="${k}"${p.accent === k ? ' checked' : ''}><i style="background:${c}"></i><span>${esc(n)}</span></label>`).join('')}</div>
      <p class="muted small">Sign-in and your Riyeser home page keep Riyeser's own blue.</p>
      <div class="mfoot"><button class="btn p" id="cl">Done</button></div>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      d.querySelectorAll('input[name=theme]').forEach((r) => r.onchange = () => Theme.set({ theme: r.value }));
      d.querySelectorAll('input[name=accent]').forEach((r) => r.onchange = () => Theme.set({ accent: r.value }));
    });
  }

  // ---- call history (this device; Riyeser Link Office voicemail and a shared history come later)
  const callKey = () => `riyeser.link.calls.${S.user.id}.${S.team.id}`;
  function loadCalls() {
    let mine = []; try { mine = JSON.parse(localStorage.getItem(callKey()) || '[]'); } catch { /* private mode */ }
    const demo = api.callHistory ? api.callHistory() : [];
    S.callLog = [...mine, ...demo.filter((d) => !mine.some((x) => x.id === d.id))].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 100);
    try { S.callSeen = Number(localStorage.getItem(callKey() + '.seen') || 0); } catch { S.callSeen = 0; }
  }
  function logCall(e) {
    S.callLog = [e, ...(S.callLog || []).filter((x) => x.id !== e.id)].slice(0, 100);
    try { const mine = JSON.parse(localStorage.getItem(callKey()) || '[]').filter((x) => x.id !== e.id); localStorage.setItem(callKey(), JSON.stringify([e, ...mine].slice(0, 100))); } catch { /* private mode */ }
    if (document.getElementById('lkshell')) { renderList(); renderTop(); if (S.nav === 'calls' || S.nav === 'home') renderMain(); }
  }
  const missedNew = () => (S.callLog || []).filter((c) => c.result === 'missed' && Date.parse(c.at) > (S.callSeen || 0)).length;
  function seeCalls() { S.callSeen = Date.now(); try { localStorage.setItem(callKey() + '.seen', String(S.callSeen)); } catch { /* private mode */ } }
  const callWho = (c) => (c.peer ? nameOf(c.peer) : c.label || 'A ring group');
  const callExt = (c) => (c.peer ? extOf(c.peer) : ((c.group && groupById(c.group)) || (c.branch && groupOfBranch(c.branch)) || {}).extension);
  const callLine = (c) => ({ missed: 'Missed', declined: 'Declined', offline: 'Not online', answered: c.dir === 'in' ? 'Incoming' : 'Outgoing', 'no answer': 'No answer', cancelled: 'Cancelled', elsewhere: 'Answered elsewhere' }[c.result] || c.result);

  // ---- what you folded away: the list's sections (Pinned, Channels, Direct messages, Archived), the details panel, and the
  // chat list down to icons (on a computer). Kept with your account (riyeser_prefs.ui, like your theme) so it follows you to
  // every PC, and in this browser for each person so it shows straight away (and when the account can't be saved to).
  const UI = (() => {
    let v = { shut: {} }; let key = ''; let timer = null;
    const clean = (x) => (x && typeof x === 'object' ? { ...x, shut: { ...(x.shut && typeof x.shut === 'object' ? x.shut : {}) } } : null);
    function load(uid, acct) {
      key = 'riyeser.link.ui.' + uid; v = { shut: {} };
      try { const x = clean(JSON.parse(localStorage.getItem(key) || 'null')); if (x) v = x; } catch { /* private mode */ }
      const a = clean(acct); if (a) { v = { ...v, ...a, shut: { ...v.shut, ...a.shut } }; keep(); }
    }
    const keep = () => { if (key) try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } };
    function save() {
      keep(); clearTimeout(timer);
      timer = setTimeout(() => { if (S.user && api.savePrefs) api.savePrefs({ ui: { ...v } }).then((u) => { if (u && u.user_metadata) S.user.user_metadata = u.user_metadata; }).catch(() => { /* kept in this browser */ }); }, 600);
    }
    return { load, get: (k) => v[k], set: (k, x) => { v[k] = x; save(); },
      // Archived starts folded
      shut: (k) => (k in v.shut ? !!v.shut[k] : k === 'archived'), setShut: (k, on) => { v.shut[k] = !!on; save(); } };
  })();
  const wideRight = () => matchMedia('(min-width: 1281px)').matches;   // wide enough for the details panel beside the chat
  function toggleRight() { if (S.details || S.pane === 'right') closeDetails(); else showRight(); }
  // the chat list down to icons (a computer only; a phone shows one screen at a time). Ctrl + [ too.
  const railOn = () => !!UI.get('rail') && !narrow();
  function toggleRail() {
    UI.set('rail', !UI.get('rail')); paneClasses(); renderList();
    const b = document.getElementById('railbtn'); if (b) b.focus();
  }
  function toggleSec(k) {
    UI.setShut(k, !UI.shut(k)); renderList();
    const b = document.querySelector(`[data-sect="${k}"]`); if (b) b.focus();
  }
  // A list section's heading: click (or Enter / Space) to fold it away or open it again
  // count: how many in it (a grey badge, Archived); unread: unread messages folded away with it (a red badge, so they aren't missed)
  function secHead(k, label, extra = '', count = 0, unread = 0) {
    const shut = UI.shut(k);
    return `<div class="sec${shut ? ' shut' : ''}" data-sec="${k}"><button class="sech" data-sect="${k}" aria-expanded="${!shut}" aria-controls="sb-${k}" title="${shut ? 'Show' : 'Hide'} ${esc(label)}"><span class="sechi">${ic('down')}</span><span class="secl">${esc(label)}</span>${count ? `<span class="badge dim">${count}</span>` : ''}${unread ? `<span class="badge" aria-label="${unread} unread">${unread}</span>` : ''}</button>${extra}</div>`;
  }
  const secBody = (k, html) => `<div class="secb" id="sb-${k}"${UI.shut(k) ? ' hidden' : ''}>${html}</div>`;
  let keysOn = false;
  function wireKeys() {
    if (keysOn) return; keysOn = true;
    // Ctrl + ] opens or closes the details panel (not inside a dialog)
    addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !document.getElementById('lkshell') || document.querySelector('.modal')) return;
      if ((e.code === 'BracketRight' || e.key === ']') && S.nav === 'chat' && S.ch) { e.preventDefault(); toggleRight(); }
      if ((e.code === 'BracketLeft' || e.key === '[') && !narrow()) { e.preventDefault(); toggleRail(); }
    });
  }

  // ---- loading what the workspace shows
  async function loadWorkspace() {
    UI.load(S.user.id, ((S.user.user_metadata || {}).riyeser_prefs || {}).ui); wireKeys();
    S.nav = S.nav || 'chat'; S.pane = S.pane || 'list'; S.filter = S.filter || 'all';
    if (wideRight() && UI.get('details') && S.nav === 'chat') S.details = true;   // the details panel stays open if you left it open
    S.myManual = undefined; S.myText = '';
    const [pins, last] = await Promise.all([api.pins(S.team.id, S.user.id).catch(() => null), api.lastMessages(S.team.id).catch(() => ({})), Presence.load()]);
    if (S.myManual === undefined) S.myManual = null;
    S.pinsOff = pins === null; S.last = last || {};
    const meta = ((S.user.user_metadata || {}).riyeser_prefs || {});
    S.pinned = pins === null ? (Array.isArray(meta.pinned) ? meta.pinned : []) : pins;
    loadCalls();
    api.liveExtra && api.liveExtra(S.team.id, { presence: Presence.off ? null : Presence.onRow, reaction: S.rxOff ? null : onReaction });
    Presence.start(); Presence.changed();
  }
  async function togglePin(ch) {
    const on = !S.pinned.includes(ch);
    S.pinned = on ? [...S.pinned, ch] : S.pinned.filter((x) => x !== ch);
    renderList(); renderHead(); renderRight();
    try {
      if (S.pinsOff) await api.savePrefs({ pinned: S.pinned }); else await api.pin(S.team.id, ch, S.user.id, on);
    } catch (err) { S.pinned = on ? S.pinned.filter((x) => x !== ch) : [...S.pinned, ch]; renderList(); tell(plainError(err)); }
  }

  // ---- reactions
  async function loadReactions() {
    if (!S.ch) { S.rx = []; return; }
    const r = await api.reactions(S.ch.id).catch(() => []);
    if (r === null) { S.rxOff = true; S.rx = []; return; }
    S.rx = r;
  }
  let rxTimer = null;
  function onReaction(r) {
    if (!r || !S.ch || !S.msgs.some((m) => m.id === r.message_id)) return;
    clearTimeout(rxTimer); rxTimer = setTimeout(async () => { await loadReactions(); renderMsgs(); }, 250);
  }
  async function react(msgId, emoji) {
    const mineNow = (S.rx || []).some((r) => r.message_id === msgId && r.user_id === S.user.id && r.emoji === emoji);
    if (mineNow) S.rx = S.rx.filter((r) => !(r.message_id === msgId && r.user_id === S.user.id && r.emoji === emoji));
    else S.rx = [...(S.rx || []), { message_id: msgId, user_id: S.user.id, emoji }];
    renderMsgs();
    try { await api.react(S.team.id, msgId, S.user.id, emoji, !mineNow); } catch (err) { tell(plainError(err)); await loadReactions(); renderMsgs(); }
  }
  function rxHtml(m) {
    if (S.rxOff || m.deleted) return '';
    const mine = (S.rx || []).filter((r) => r.message_id === m.id);
    if (!mine.length) return '';
    return `<div class="rx">${REACTIONS.filter((e) => mine.some((r) => r.emoji === e)).map((e) => { const who = mine.filter((r) => r.emoji === e);
      const me = who.some((r) => r.user_id === S.user.id);
      return `<button class="rxc${me ? ' me' : ''}" data-rx="${e}" aria-pressed="${me}"${S.ch && S.ch.archived ? ' disabled' : ''} title="${esc(who.map((r) => (r.user_id === S.user.id ? 'You' : nameOf(r.user_id))).join(', '))}">${e} <span>${who.length}</span></button>`; }).join('')}</div>`;
  }

  // ---- messages
  const autoBody = (files) => '📎 ' + files.map((f) => f.name).join(', ');
  function filesHtml(m) {
    if (!m.files || !m.files.length || m.deleted) return '';
    return `<div class="fcards">${m.files.map((f, i) => `<div class="fcard"><span class="fic">${ic('file')}<small>${esc(((f.name.split('.').pop() || '').slice(0, 4)).toUpperCase())}</small></span>
      <button type="button" class="fnm" data-file="${i}" title="Open ${esc(f.name)}"><b>${esc(f.name)}</b><small>${esc(sizeText(Number(f.size) || 0))}</small>${isProgram(f.name) ? '<small class="frisk">⚠ This is a program. Only open it if you trust the sender.</small>' : ''}</button><button class="lk-ib" data-file="${i}" aria-label="Download ${esc(f.name)}" title="Download">${ic('dl')}</button></div>`).join('')}</div>`;
  }
  // M27: programs and scripts that run when opened
  const isProgram = (name) => /\.(exe|msi|msix|appx|bat|cmd|com|scr|pif|ps1|vbs|vbe|js|jse|wsf|hta|jar|lnk|reg|cpl|apk|dmg|pkg|sh)$/i.test(String(name || ''));
  // A line Riyeser Link Chat adds when a channel changes: "Ana renamed #jobs to #site-jobs", "You archived this channel".
  const SYS_ICON = { rename: 'edit', topic: 'note', archive: 'archive', unarchive: 'archive', add: 'users', remove: 'users', left: 'leave' };
  function sysText(m) {
    const x = m.system || {}; const who = m.user_id === S.user.id ? 'You' : nameOf(m.user_id);
    const ppl = (l) => (Array.isArray(l) ? l.map((u) => (u === S.user.id ? 'you' : nameOf(u))).join(', ') : '');
    const what = { rename: x.was && x.now ? `renamed #${x.was} to #${x.now}` : '', topic: x.topic ? `changed the topic to “${x.topic}”` : 'cleared the topic',
      archive: 'archived this channel. It\'s read-only now', unarchive: 'brought this channel back', add: x.people ? `added ${ppl(x.people)}` : '',
      remove: x.people ? `removed ${ppl(x.people)}` : '', left: 'left', removed: '' }[x.kind];
    return x.kind === 'removed' ? 'A change to this channel' : `${who} ${what || m.body}`;
  }
  const sysLine = (m) => `<div class="lk-sys" data-sys="${esc((m.system || {}).kind || '')}" role="note">${ic(SYS_ICON[(m.system || {}).kind] || 'info')}<span>${esc(sysText(m))}</span> <time title="${esc(new Date(m.created_at).toLocaleString())}">${esc(new Date(m.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</time></div>`;
  function msgsHtml() {
    if (!S.ch) return `<div class="empty"><b>No channels yet</b>Add one with + next to Channels.</div>`;
    if (!S.msgs.length) return `<div class="empty"><b>${S.ch.kind === 'dm' ? 'Say hello 👋' : `Welcome to #${esc(S.ch.name)}`}</b>${esc(S.ch.topic || 'Nothing here yet. Write the first message below.')}</div>`;
    let out = ''; let lastDay = ''; let prev = null;
    for (const m of S.msgs) {
      const d = new Date(m.created_at); const day = d.toDateString();
      if (day !== lastDay) { out += `<div class="day"><span>${esc(dayName(d))}</span></div>`; lastDay = day; prev = null; }
      if (m.system) { out += sysLine(m); prev = null; continue; }
      const cont = prev && prev.user_id === m.user_id && d - new Date(prev.created_at) < 5 * 60000;
      const mine = m.user_id === S.user.id && !m.deleted;
      const showText = !(m.files && m.files.length && m.body === autoBody(m.files)) || m.deleted;
      const body = S.editing === m.id
        ? `<form class="cbox" data-edit="${m.id}"><textarea rows="2">${esc(m.body)}</textarea><button>Save</button></form>`
        : `${showText ? `<div class="mb${m.deleted ? ' gone' : ''}${mine ? ' mine' : ''}">${m.deleted ? 'Message deleted' : fmt(m.body)}${m.edited_at && !m.deleted ? ` <span class="edited" title="Edited ${esc(new Date(m.edited_at).toLocaleString())}">(edited)</span>` : ''}</div>` : ''}${filesHtml(m)}`;
      const acts = m.deleted || S.ch.archived ? '' : `<span class="macts">${S.rxOff ? '' : `<button data-act="react" aria-label="Add a reaction" title="React">${ic('smile')}</button>`}${mine ? '<button data-act="edit">Edit</button><button data-act="del">Delete</button>' : ''}</span>`;
      out += `<div class="msg${cont ? ' cont' : ''}" data-id="${m.id}">${av(m.user_id, nameOf(m.user_id))}<div class="mc">
        ${cont ? '' : `<div class="mt"><b>${esc(nameOf(m.user_id))}</b><time datetime="${m.created_at}">${esc(timeOf(d))}</time></div>`}
        ${body}${rxHtml(m)}</div>${acts}</div>`;
      prev = m;
    }
    // M9: "Seen" under your last message in a direct message, once the other person has read it
    const lastMine = [...S.msgs].reverse().find((m) => !m.deleted);
    if (S.ch.kind === 'dm' && lastMine && lastMine.user_id === S.user.id && S.seen && S.seen.ch === S.ch.id && S.seen.at && S.seen.at >= lastMine.created_at)
      out += `<div class="lk-seen" id="seen" title="${esc(new Date(S.seen.at).toLocaleString())}">Seen</div>`;
    return out;
  }
  async function loadSeen() {
    const ch = S.ch; if (!ch || ch.kind !== 'dm' || !api.dmSeen) return;
    const at = await api.dmSeen(ch.id).catch(() => null);
    if (S.ch !== ch) return; const was = S.seen && S.seen.ch === ch.id ? S.seen.at : undefined;
    S.seen = { ch: ch.id, at: at || null }; if (was !== S.seen.at) renderMsgs();
  }
  setInterval(() => { if (S.ch && S.ch.kind === 'dm' && !document.hidden && !S.home) loadSeen(); }, 20000);

  // ---- the shell (concept A): a slim top bar; below it two panels, the conversation list and the open chat (or a view:
  // Calls, People, My phone and devices, Settings, Management). Details (ⓘ) open as a side sheet only when asked for.
  // On a phone: one screen at a time, with a bottom tab bar (Chats · Calls · People · Settings).
  function render(force) {
    if (!CHAT_ON && (!S.nav || ['chat', 'people', 'channels', 'calls', 'rings'].includes(S.nav))) { S.nav = null; S.home = true; return renderHome(); }   // Link Chat is closed (CHAT_ON)
    S.view = null; tabIcon(true);
    if (!S.nav) S.nav = 'chat';
    if (!S.pane) S.pane = S.inChat ? 'main' : 'list';
    if (!force && document.getElementById('lkshell')) { paneClasses(); renderTop(); renderTabs(); renderList(); renderMain(); renderRight(); return; }
    $app.className = 'lk';
    $app.innerHTML = `${demoBar()}<div class="shell" id="lkshell"><header class="lk-top" id="lktop"></header>
      <section class="lk-list" id="side" aria-label="Chats"></section><section class="main" id="main"></section><aside class="lk-right" id="lkright" aria-label="Details"></aside>
      <nav class="lk-tabbar" id="lknav" aria-label="Riyeser Link Chat"></nav><div class="lk-scrim" id="scrim"></div></div>`;
    document.getElementById('scrim').onclick = closeDetails;
    renderTop(); renderTabs(); renderList(); renderMain(); renderRight(); paneClasses();
  }
  const narrow = () => matchMedia('(max-width: 760px)').matches;
  function paneClasses() {
    const sh = document.getElementById('lkshell'); if (!sh) return;
    S.inChat = S.nav === 'chat' && (S.pane === 'main' || S.pane === 'right');
    sh.classList.toggle('inchat', S.nav === 'chat' && S.pane === 'main'); sh.classList.toggle('inright', S.pane === 'right');
    sh.classList.toggle('inview', S.nav !== 'chat' && S.pane !== 'right'); sh.classList.toggle('details', !!S.details && S.nav === 'chat');
    sh.dataset.nav = S.nav; sh.classList.toggle('rail', railOn());
    sh.classList.toggle('incc', !!document.querySelector('#mview.cc-host'));   // the Control centre: its own menu, no chat list
  }
  function go(pane) { S.pane = pane; if (pane !== 'right' && !wideRight()) S.details = false; paneClasses(); if (narrow()) Hist.move(pane); }

  // S49: the phone's Back button moves between Link's own screens (conversation -> chat list -> Riyeser home) instead of
  // leaving riyeser.com/link. Each step deeper adds a browser history entry; Back (or an in-page back button) goes
  // back through them. On a wide screen only home -> chat counts (the list and conversation are side by side).
  const Hist = (() => {
    const DEPTH = { home: 0, list: 1, main: 2, right: 3 };
    let stack = []; let applying = false;
    const top = () => stack[stack.length - 1];
    function start(key) { stack = [key]; history.replaceState({ lk: key, i: 0 }, ''); }
    function move(key) {
      if (applying || !stack.length || key === top()) return;
      if (DEPTH[key] > DEPTH[top()]) { stack.push(key); history.pushState({ lk: key, i: stack.length - 1 }, ''); return; }
      const j = stack.lastIndexOf(key);
      if (j >= 0) { applying = true; stack.length = j + 1; history.go(j - (history.state && Number.isInteger(history.state.i) ? history.state.i : j + 1)); setTimeout(() => { applying = false; }, 400); }
      else { stack[stack.length - 1] = key; history.replaceState({ lk: key, i: stack.length - 1 }, ''); }
    }
    function show(key) {
      if (key === 'home') { if (!S.home) { S.home = true; S.view = null; renderHome(); } return; }
      if (S.home || S.view || !document.getElementById('lkshell')) { S.home = false; render(); }
      if (narrow() && S.pane !== key) { S.pane = key; if (key !== 'right') S.details = false; paneClasses(); }
    }
    addEventListener('popstate', (e) => {
      const st = e.state; if (!st || !st.lk || !stack.length) return;
      stack.length = Math.min(stack.length, st.i + 1); while (stack.length < st.i + 1) stack.push(st.lk); stack[st.i] = st.lk;
      document.querySelectorAll('.modal').forEach((m) => m.remove());
      const was = applying; applying = true; try { show(st.lk); } finally { applying = was; }
    });
    return { start, move, get top() { return top(); } };
  })();
  // Refresh everything round the conversation (the list, the top bar, the tab bar, details).
  function renderSide() { if (!document.getElementById('lkshell')) return; renderTop(); renderTabs(); renderList(); renderRight(); chatTitle(); }

  const TITLES = { chat: 'Chats', calls: 'Calls', people: 'People', devices: CALLS_ON ? 'My phone and devices' : 'My devices', settings: 'Settings', signin: 'Sign-in and security', manage: 'Management', channels: 'Channels', rings: 'Ring groups' };
  // ---- the top bar: logo, business, search, Calls and People, your status, you
  function renderTop() {
    const el = document.getElementById('lktop'); if (!el) return;
    const me = personOf(S.user.id) || {};
    const missed = missedNew();
    if (!el.dataset.ready) {
      el.dataset.ready = '1';
      el.innerHTML = `<div class="lk-brand"><span class="lk-li" aria-hidden="true">Li.</span><span class="lk-ccwm" aria-hidden="true">${wordmark(false)}</span><span class="lk-biz" id="lkbiz"></span></div>
        <b class="lk-ptitle" id="ptitle"></b>
        <div class="lk-search" id="srch" role="search">${ic('search')}<input id="q" type="search" autocomplete="off" placeholder="Search chats and people" aria-label="Search chats and people"><div class="lk-pop lk-sres" id="sres" hidden></div></div>
        <span class="lk-sp"></span>
        <button class="lk-ib lk-sbtn" id="srchbtn" aria-label="Search">${ic('search')}</button>
        <button class="lk-tb" id="tbcalls" aria-label="Calls"${NOCALL}>${ic('phone')}<span>Calls</span><b class="badge" id="tbmiss" hidden></b></button>
        <button class="lk-tb" id="tbpeople" aria-label="People">${ic('users')}<span>People</span></button>
        <a class="lk-tb" id="tbbook" href="bookings/" aria-label="Bookings">${ic('clock')}<span>Bookings</span></a>
        <button class="lk-status" id="stbtn" aria-haspopup="true" aria-label="Your status"></button>
        <button class="lk-user" id="umenu" aria-haspopup="true" aria-label="You: your status, Settings and more"><span id="umav"></span></button>`;
      el.querySelector('#srchbtn').onclick = () => { el.classList.toggle('searching'); el.querySelector('#q').focus(); };
      el.querySelector('#q').addEventListener('blur', () => setTimeout(() => el.classList.remove('searching'), 220));
      wireSearch(el.querySelector('#q'), el.querySelector('#sres'));
      el.querySelector('#stbtn').onclick = (e) => statusMenu(e.currentTarget);
      el.querySelector('#umenu').onclick = (e) => userMenu(e.currentTarget);
      el.querySelector('#tbcalls').onclick = () => setNav('calls');
      el.querySelector('#tbpeople').onclick = () => setNav('people');
    }
    el.querySelector('#lkbiz').innerHTML = S.teams.length > 1
      ? `<select id="tsw" aria-label="Switch company">${S.teams.map((t) => `<option value="${t.id}"${t.id === S.team.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`
      : `<b>${esc(S.team.name)}</b>`;
    const sw = el.querySelector('#tsw'); if (sw) sw.onchange = () => loadTeam(sw.value);
    el.querySelector('#ptitle').textContent = TITLES[S.nav] || 'Chats';
    el.querySelector('#tbcalls').classList.toggle('on', S.nav === 'calls'); el.querySelector('#tbpeople').classList.toggle('on', S.nav === 'people');
    const tm = el.querySelector('#tbmiss'); tm.hidden = !missed; tm.textContent = missed;
    el.querySelector('#umav').innerHTML = `<span class="lk-av">${av(S.user.id, me.display_name || S.user.email)}${Presence.dot(S.user.id).replace('class="pd', 'class="pd pd-me')}</span>`;
    paintMine();
  }
  // ---- the bottom tab bar on a phone
  function renderTabs() {
    const el = document.getElementById('lknav'); if (!el) return;
    const un = unreadTotal(); const missed = missedNew(); const cur = S.nav === 'manage' || S.nav === 'devices' || S.nav === 'signin' ? 'settings' : S.nav === 'channels' ? 'chat' : S.nav;
    const tab = (k, icon, label, n = 0) => `<button data-nav="${k}"${cur === k ? ' class="on" aria-current="page"' : ''}>${ic(icon)}<span>${label}</span>${n ? `<b class="badge">${n}</b>` : ''}</button>`;
    el.innerHTML = (CHAT_ON ? tab('chat', 'chat', 'Chats', un) : '') + (CALLS_ON ? tab('calls', 'phone', 'Calls', missed) : '') + (CHAT_ON ? tab('people', 'users', 'People') : '') + tab('settings', 'cog', 'Settings');
    el.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => setNav(b.dataset.nav));
  }
  // Unread in your list: muted chats, archived ones and channels you left don't count (nor in the tab title the desktop apps read).
  const unreadTotal = () => (S.chans || []).reduce((a, c) => a + (muted(c.id) ? 0 : (S.unread || {})[c.id] || 0), 0);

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

  // ---- your status: the choices, and "for how long" (until I change it, 30 minutes, 1 hour, until a time)
  function statusHtml(withNote) {
    const cur = S.myManual || 'available'; const p = Presence.info(S.user.id);
    return `<div class="mh">Your status</div><div class="stchoices">${CHOICES.map(([k, n, h]) => `<button class="mi${cur === k ? ' on' : ''}" data-st="${k}" role="menuitemradio" aria-checked="${cur === k}"><i class="pd st-${k}"></i><span>${n}<small>${h}</small></span></button>`).join('')}</div>
      ${S.myManual ? `<div class="stuntil"><span>For how long?</span><div class="lk-chips" role="group" aria-label="For how long">
        <button type="button" class="chip${!S.myUntil ? ' on' : ''}" data-until="none">Until I change it</button><button type="button" class="chip" data-until="30">30 min</button><button type="button" class="chip" data-until="60">1 hour</button>
        <select class="chip chtime${S.myUntil ? ' on' : ''}" id="sttime" aria-label="Until a time"><option value="">Until a time…</option>${untilTimes().map((t) => `<option value="${t.toISOString()}"${S.myUntil && Math.abs(Date.parse(S.myUntil) - t) < 60000 ? ' selected' : ''}>Until ${esc(clock(t))}</option>`).join('')}</select></div>
        ${S.myUntil ? `<small class="muted">Back to Available at ${esc(clock(S.myUntil))}.</small>` : ''}</div>` : ''}
      ${withNote ? `<form class="mform" id="stf"><label><span>Note for the team (optional)</span><input name="t" maxlength="80" placeholder="e.g. At the Elm St job" value="${esc(S.myText || '')}"></label><button class="btn sm">Save</button></form>` : ''}
      <div class="mnote">${p.on_call || p.desk_call ? 'You\'re on a call, so others see <b>On a call</b> until it ends.' : '<b>On a call</b> and <b>Offline</b> show by themselves.'}</div>`;
  }
  function wireStatus(d, close, again) {
    d.querySelectorAll('[data-st]').forEach((b) => b.onclick = () => { Presence.choose(b.dataset.st); renderRight(); if (b.dataset.st === 'available') close(); else again(); });
    d.querySelectorAll('[data-until]').forEach((b) => b.onclick = () => { const v = b.dataset.until;
      Presence.choose(S.myManual, { until: v === 'none' ? null : new Date(Date.now() + Number(v) * 60000).toISOString() }); again(); });
    const tm = d.querySelector('#sttime'); if (tm) tm.onchange = () => { if (!tm.value) return; Presence.choose(S.myManual, { until: tm.value }); again(); };
    const f = d.querySelector('#stf'); if (f) f.onsubmit = (e) => { e.preventDefault(); const t = String(new FormData(e.target).get('t') || '').replace(/[<>]/g, '').trim(); close(); Presence.choose(S.myManual || 'available', { text: t }); renderRight(); };
  }
  // "Until 1:00 pm": each half hour for the next 10 hours (plus the time already chosen)
  function untilTimes() {
    const t = new Date(); t.setSeconds(0, 0); t.setMinutes(t.getMinutes() < 30 ? 30 : 60);
    const out = Array.from({ length: 20 }, (_, i) => new Date(t.getTime() + i * 30 * 60000));
    if (S.myUntil && !out.some((x) => Math.abs(x - Date.parse(S.myUntil)) < 60000)) out.unshift(new Date(S.myUntil));
    return out;
  }
  function statusMenu(anchor) {
    popMenu(anchor, statusHtml(true), function w(d, close) { wireStatus(d, close, () => { d.innerHTML = statusHtml(true); w(d, close); }); }, 'stmenu');
  }
  // One tap on your picture: your status first, then My phone, Settings, Management (owners and admins), Help, Sign out.
  function userMenu(anchor) {
    const me = personOf(S.user.id) || {}; const desk = /Electron/.test(navigator.userAgent) || DEMO; const waiting = isAdmin() ? S.requests.length : 0;
    const html = () => `<div class="mh mhu">${av(S.user.id, me.display_name || 'You')}<span><b>${esc(me.display_name || 'You')}</b><small>${esc(S.user.email || '')}</small></span></div>
      ${statusHtml(false)}<div class="msep"></div>
      ${CALLS_ON ? `<button class="mi" id="um-phone">${ic('desk')}<span>My phone and devices</span></button>` : ''}
      <button class="mi" id="coset">${ic('cog')}<span>Settings</span></button>
      ${canMgmt() ? `<button class="mi" id="um-mgmt">${ic(Mgmt.open() ? 'shield' : 'lock')}<span>${isAdmin() ? 'Management' : 'Shops'}<small>${WIN_APP ? 'Opens in Riyeser Central' : Mgmt.open() ? 'Unlocked' : 'Locked: needs your code'}</small></span>${waiting ? `<span class="badge" title="${waiting} asking to join">${waiting}</span>` : ''}</button>` : ''}
      <button class="mi" id="um-help">${ic('help')}<span>Help</span></button>
      ${desk ? '' : `<button class="mi" id="tohome">${ic('back')}<span>Riyeser home</span></button>`}
      <button class="mi" id="um-join">${ic('plus')}<span>Join another business</span></button>
      <button class="mi" id="out">${ic('out')}<span>Sign out</span></button>`;
    popMenu(anchor, html(), function w(d, close) {
      wireStatus(d, close, () => { d.innerHTML = html(); w(d, close); });
      const on = (id, fn) => { const b = d.querySelector(id); if (b) b.onclick = () => { close(); fn(); }; };
      on('#um-phone', () => setNav('devices')); on('#coset', () => setNav('settings')); on('#um-mgmt', () => setNav('manage'));
      on('#um-help', () => helpMenu(anchor)); on('#tohome', () => { S.home = true; renderHome(); Hist.move('home'); });
      on('#um-join', () => setupTeam('', 'join')); on('#out', signOut);
    }, 'usermenu');
  }
  async function signOut() { Mgmt.lock(); await api.signOut(); S.team = null; gate(); }
  function helpMenu(anchor) {
    popMenu(anchor, `<div class="mh">Help</div><a class="mi" href="/help/link.html" target="_blank" rel="noopener">${ic('help')}<span>Riyeser Link Chat Help Centre<small>${CALLS_ON ? 'Chat, calls and desk phones' : 'Chat, step by step'}</small></span></a>
      <button class="mi" id="hgh">${ic('chat')}<span>Ask Riyeser for help<small>We usually reply within one business day</small></span></button>
      <button class="mi" id="hks">${ic('grid')}<span>Keyboard tips</span></button>`, (d, close) => {
      d.querySelector('#hgh').onclick = () => { close(); getHelp(); };
      d.querySelector('#hks').onclick = () => { close(); keyTips(); };
    });
  }
  function keyTips() {
    modal(`<h3>Keyboard tips</h3><dl class="kbd"><dt>Enter</dt><dd>Send</dd><dt>Shift + Enter</dt><dd>New line</dd><dt>Esc</dt><dd>Stop editing, close a menu</dd><dt>/</dt><dd>Search</dd><dt>Ctrl + ]</dt><dd>Open or close a chat's details</dd><dt>Right-click a chat</dt><dd>Rename, mute, pin, leave or archive it</dd></dl>
      <p class="muted small">Type INV-1047, Q-0042 or Booking 12 in a message to point at one.</p><div class="mfoot"><button class="btn p" id="cl">Done</button></div>`, (m, c) => { m.querySelector('#cl').onclick = c; });
  }
  function wireSearch(input, box) {
    let t = null; let seq = 0;
    const hide = () => { box.hidden = true; };
    input.addEventListener('blur', () => setTimeout(hide, 200));
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = ''; hide(); input.blur(); } });
    addEventListener('keydown', (e) => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '') && document.getElementById('q')) { e.preventDefault(); const q = document.getElementById('q'); if (narrow()) document.getElementById('lktop').classList.add('searching'); q.focus(); } });
    input.oninput = () => { clearTimeout(t); const q = input.value.trim(); if (!q) return hide(); t = setTimeout(() => run(q), 180); };
    async function run(q) {
      const my = ++seq; const ql = q.toLowerCase();
      const ppl = S.people.filter((p) => p.display_name.toLowerCase().includes(ql) || String(p.extension || '').startsWith(q)).slice(0, 5);
      const chs = S.chans.filter((c) => c.kind !== 'dm' && (c.name || '').toLowerCase().includes(ql)).slice(0, 5);
      const cls = (S.callLog || []).filter((c) => callWho(c).toLowerCase().includes(ql) || String(callExt(c) || '').startsWith(q)).slice(0, 4);
      const draw = (msgs) => {
        if (my !== seq) return;
        box.innerHTML = `${ppl.length ? `<div class="mh">People</div>${ppl.map((p) => `<button class="mi" data-sp="${p.user_id}"><span class="lk-av">${av(p.user_id, p.display_name)}${Presence.dot(p.user_id)}</span><span>${esc(p.display_name)}<small>${esc(Presence.text(p.user_id))}${CALLS_ON && p.extension ? ` · Ext. ${p.extension}` : ''}</small></span></button>`).join('')}` : ''}
          ${chs.length ? `<div class="mh">Chats</div>${chs.map((c) => `<button class="mi" data-sc="${c.id}"><span class="hash">${c.kind === 'private' ? ic('lock') : '#'}</span><span>${esc(c.name)}<small>${esc(c.topic || '')}</small></span></button>`).join('')}` : ''}
          ${CALLS_ON && cls.length ? `<div class="mh">Calls</div>${cls.map((c) => `<button class="mi" data-scl="1"><span class="hash">${ic('phone')}</span><span>${esc(callWho(c))}<small>${esc(callLine(c))} · ${esc(whenShort(c.at))}</small></span></button>`).join('')}` : ''}
          ${msgs && msgs.length ? `<div class="mh">Messages</div>${msgs.slice(0, 6).map((m) => { const c = S.chans.find((x) => x.id === m.channel_id) || S.archived.find((x) => x.id === m.channel_id); return c ? `<button class="mi" data-sm="${m.channel_id}"><span class="hash">${ic('chat')}</span><span>${esc(m.body.slice(0, 80))}<small>${esc(nameOf(m.user_id))} in ${esc(c.kind === 'dm' ? chanLabel(c) : '#' + c.name)} · ${esc(whenShort(m.created_at))}</small></span></button>` : ''; }).join('')}` : ''}
          ${!ppl.length && !chs.length && !cls.length && msgs && !msgs.length ? `<p class="mnote">Nothing found for “${esc(q)}”.</p>` : ''}`;
        box.hidden = false;
        box.querySelectorAll('[data-sp]').forEach((b) => b.onmousedown = (e) => { e.preventDefault(); hide(); input.value = ''; openDm(b.dataset.sp); });
        box.querySelectorAll('[data-sc],[data-sm]').forEach((b) => b.onmousedown = (e) => { e.preventDefault(); hide(); input.value = ''; openChannel(b.dataset.sc || b.dataset.sm); });
        box.querySelectorAll('[data-scl]').forEach((b) => b.onmousedown = (e) => { e.preventDefault(); hide(); input.value = ''; setNav('calls'); });
      };
      draw(null);
      if (q.length >= 2) draw(await api.search(S.team.id, q).catch(() => []));
    }
  }

  // Chat, Calls, People, My phone and devices, Settings, Management, Channels
  // The Windows Link Chat app (its window adds "RiyeserLinkChatApp/<version>" to the user agent, desktop/src/team-main.js):
  // the business is managed in Riyeser Central's Control centre, not inside the chat (owner, 7 Dec 2026). The app opens
  // Central at that section (or its download page when Central isn't on this PC). riyeser.com/link in a browser keeps
  // Management for people without Central (a Mac, a phone).
  function manageInCentral(sec) {
    try { window.open(`riyeser-central:admin/${encodeURIComponent(sec || 'overview')}`); } catch { /* the app handles it */ }
    phMsg('Opening the Control centre in Riyeser Central. Not on this PC? Download Riyeser Central from riyeser.com/download.', 'ok');
  }
  function setNav(k) {
    if (!CALLS_ON && (k === 'calls' || k === 'rings')) k = 'chat';
    if ((k === 'rings' && !isAdmin()) || (k === 'manage' && !canMgmt())) k = 'settings';
    if (k === 'manage' && WIN_APP) { manageInCentral(isAdmin() ? 'overview' : 'shops'); return; }   // owner, 7 Dec 2026
    S.nav = k; closePops(); if (k !== 'chat') S.details = false;
    if (k === 'calls') seeCalls();
    if (k === 'chat') { S.pane = narrow() ? 'list' : 'main'; } else S.pane = 'list';
    if (S.home || S.view || !document.getElementById('lkshell')) { S.home = false; render(); } else { renderTop(); renderTabs(); renderList(); renderMain(); renderRight(); }
    paneClasses(); if (narrow()) Hist.move('list');
    const m = document.getElementById('main'); if (m && k !== 'chat') m.scrollTop = 0;
  }

  // ---- the list: channels and people together, newest first (pinned at the top), with All · Channels · People · Unread
  const FILTERS = [['all', 'All'], ['channels', 'Channels'], ['people', 'People'], ['unread', 'Unread']];
  function chatRow(c, uid) {
    const ch = c || null; const id = ch ? ch.id : null; const lm = id ? S.last[id] : null; const un = id ? S.unread[id] || 0 : 0;
    const dm = uid || (ch && ch.kind === 'dm' ? otherIn(ch) : null);
    const label = dm ? nameOf(dm) : ch.name; const on = S.nav === 'chat' && S.ch && id && S.ch.id === id;
    const pic = dm ? `<span class="lk-av">${av(dm, label)}${Presence.dot(dm)}</span>`
      : `<span class="lk-chic${ch.kind === 'private' ? ' prv' : ''}" aria-hidden="true">${ch.kind === 'private' ? ic('lock') : ic('hash')}</span>`;
    const prev = lm ? (lm.deleted ? 'Message deleted' : lm.system ? esc(sysText(lm)) : `${lm.user_id === S.user.id ? 'You: ' : dm ? '' : esc(nameOf(lm.user_id).split(' ')[0]) + ': '}${esc(lm.body.replace(/\s+/g, ' ').slice(0, 70))}`)
      : dm ? esc(Presence.text(dm)) : esc((ch && ch.topic) || 'No messages yet');
    const pinned = id && S.pinned.includes(id); const mu = id && muted(id); const arch = !!(ch && ch.archived);
    return `<div class="lk-row${arch ? ' arch' : ''}"><button class="item${on ? ' on' : ''}${un && !arch ? ' unread' : ''}${mu ? ' muted' : ''}" ${dm ? `data-dm="${dm}"` : `data-ch="${id}"`}>${pic}
      <span class="lk-rb"><span class="lk-r1"><span class="nm">${esc(label)}</span>${pinned ? `<span class="pinmark" title="Pinned">${ic('pin')}</span>` : ''}${mu ? `<span class="mutei" title="Muted">${ic('mute')}</span>` : ''}${lm ? `<time>${esc(whenShort(lm.created_at))}</time>` : ''}</span>
      <span class="lk-r2"><span class="pv">${prev}</span>${un && !arch ? `<span class="badge${mu ? ' dim' : ''}">${un}</span>` : ''}</span></span></button>
      ${id ? `<button class="lk-more" data-cmenu="${id}" aria-haspopup="menu" aria-label="More for ${esc(label)}" title="More: pin, mute, rename…">${ic('more')}</button>` : ''}</div>`;
  }
  function convos() {
    const at = (c) => (c && S.last[c.id] ? S.last[c.id].created_at : '');
    const rows = [...S.chans.filter((c) => c.kind !== 'dm').map((c) => ({ c })),
      ...S.people.filter((p) => p.user_id !== S.user.id).map((p) => ({ c: dmWith(p.user_id) || null, uid: p.user_id }))];
    const pin = (r) => (r.c ? S.pinned.indexOf(r.c.id) : -1);
    return rows.sort((a, b) => {
      const pa = pin(a); const pb = pin(b);
      if (pa >= 0 || pb >= 0) return pa < 0 ? 1 : pb < 0 ? -1 : pa - pb;
      return at(b.c).localeCompare(at(a.c)) || (!!b.c - !!a.c) || (a.uid ? 1 : 0) - (b.uid ? 1 : 0)
        || (a.uid ? nameOf(a.uid) : a.c.name).localeCompare(b.uid ? nameOf(b.uid) : b.c.name);
    });
  }
  function renderList() {
    const el = document.getElementById('side'); if (!el) return;
    const f = S.filter || 'all';
    const rows = convos().filter((r) => f === 'all' || (f === 'channels' ? !r.uid : f === 'people' ? !!r.uid : !!(r.c && S.unread[r.c.id] && !muted(r.c.id))));
    const empty = { all: 'Invite your team to start chatting.', channels: 'No channels yet. Press + New to add one.', people: 'No one else is here yet. Invite your team.', unread: 'You\'re all caught up.' }[f];
    const keep = document.getElementById('lscroll'); const y = keep ? keep.scrollTop : 0;
    const rail = railOn();
    // sections (each folds away, remembered): Pinned, Channels, Direct messages, then Archived. Unread is one short list.
    const isPin = (r) => r.c && S.pinned.includes(r.c.id);
    const unreadOf = (l) => l.reduce((a, r) => a + (r.c && !muted(r.c.id) ? S.unread[r.c.id] || 0 : 0), 0);
    const sect = (k, label, l) => (l.length ? `${secHead(k, label, '', 0, UI.shut(k) ? unreadOf(l) : 0)}${secBody(k, l.map((r) => chatRow(r.c, r.uid)).join(''))}` : '');
    const body = f === 'unread' ? rows.map((r) => chatRow(r.c, r.uid)).join('')
      : sect('pinned', 'Pinned', rows.filter(isPin)) + sect('channels', 'Channels', rows.filter((r) => !isPin(r) && !r.uid)) + sect('people', 'Direct messages', rows.filter((r) => !isPin(r) && r.uid));
    el.innerHTML = `<div class="lk-lhead"><h2>Chats</h2><span class="lk-lacts"><button class="lk-new" id="newchat" aria-label="New chat" title="New chat">${ic('plus')}<span>New</span></button>
        <button class="lk-ib lk-railb" id="railbtn" aria-pressed="${rail}" aria-label="${rail ? 'Show the chat list' : 'Shrink the chat list to icons'}" title="${rail ? 'Show the chat list' : 'Shrink to icons'} (Ctrl + [)">${ic(rail ? 'navopen' : 'navshut')}</button></span></div>
      <div class="lk-chips" role="tablist" aria-label="Show">${FILTERS.map(([k, n]) => `<button role="tab" class="chip${f === k ? ' on' : ''}" data-filter="${k}" aria-selected="${f === k}">${n}</button>`).join('')}</div>
      <div class="sidescroll" id="lscroll">${body || `<p class="lk-none">${empty}</p>`}
        ${S.archived.length && f !== 'unread' && f !== 'people' ? `${secHead('archived', 'Archived', '', S.archived.length)}${secBody('archived', `<p class="lk-none lk-archnote">Hidden for everyone and read-only. The messages are kept.</p>${S.archived.map((c) => chatRow(c)).join('')}`)}` : ''}
        ${f === 'all' || f === 'channels' ? `<button class="linkbtn lk-browse" id="browsech">Browse channels${S.leftChans.length ? ` · join one you left` : ''}</button>` : ''}</div>
      <button class="lk-fab" id="fabnew" aria-label="New chat">${ic('plus')}</button>`;
    const ls = document.getElementById('lscroll'); if (ls) ls.scrollTop = y;
    el.querySelectorAll('[data-filter]').forEach((b) => b.onclick = () => { S.filter = b.dataset.filter; renderList(); });
    el.querySelectorAll('[data-ch]').forEach((b) => b.onclick = () => openChannel(b.dataset.ch));
    el.querySelectorAll('[data-dm]').forEach((b) => b.onclick = () => openDm(b.dataset.dm));
    el.querySelectorAll('[data-sect]').forEach((b) => b.onclick = () => toggleSec(b.dataset.sect));
    const chOf = (id) => S.chans.find((c) => c.id === id) || S.archived.find((c) => c.id === id);
    el.querySelectorAll('[data-cmenu]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); const c = chOf(b.dataset.cmenu); if (c) chanMenu(b, c); });
    // right-click (or the keyboard's menu key, or a long press) on a chat opens the same menu
    el.querySelectorAll('.lk-row > .item[data-ch], .lk-row > .item[data-dm]').forEach((b) => b.oncontextmenu = (e) => {
      const c = b.dataset.ch ? chOf(b.dataset.ch) : dmWith(b.dataset.dm); if (!c) return;
      e.preventDefault(); chanMenu(b, c, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : null);
    });
    const on = (id, fn) => { const b = el.querySelector(id); if (b) b.onclick = fn; };
    on('#newchat', newChat); on('#fabnew', newChat); on('#browsech', () => setNav('channels')); on('#railbtn', toggleRail);
    if (rail) el.querySelectorAll('.lk-row > .item').forEach((b) => { const n = b.querySelector('.nm'); if (n) { b.title = n.textContent; b.setAttribute('aria-label', n.textContent + (b.querySelector('.badge:not(.dim)') ? `, ${b.querySelector('.badge').textContent} unread` : '')); } });
    chatTitle();
  }
  function callRows(list, n) {
    if (!list.length) return `<div class="lk-vm small">${ic('phone')}<b>Your calls will show here</b><p>Calls you make and get in Riyeser Link Chat, on this device.</p></div>`;
    return list.slice(0, n).map((c, i) => `<div class="lk-row"><button class="item lk-callrow${c.result === 'missed' ? ' miss' : ''}" data-redial="${i}" title="Call back">
      <span class="lk-av">${c.peer ? av(c.peer, callWho(c)) + Presence.dot(c.peer) : `<span class="lk-chic" aria-hidden="true">${ic('phone')}</span>`}</span>
      <span class="lk-rb"><span class="lk-r1"><span class="nm">${esc(callWho(c))}</span><time>${esc(whenShort(c.at))}</time></span>
      <span class="lk-r2"><span class="pv"><span class="cdir">${ic(c.result === 'missed' ? 'missed' : c.dir === 'in' ? 'in' : 'outc')}</span>${esc(callLine(c))}${c.dur ? ` · ${durText(c.dur)}` : ''}${callExt(c) ? ` · Ext. ${callExt(c)}` : ''}</span></span></span></button></div>`).join('');
  }
  function redial(i) { const c = (S.callLog || [])[Number(i)]; if (!c) return; if (c.peer) Calls.start({ user: c.peer }); else if (c.group) Calls.start({ group: c.group }); else if (c.branch) Calls.start({ branch: c.branch }); }
  async function openDm(uid) {
    if (uid === S.user.id) return;
    const id = await api.openDm(S.team.id, uid);
    if (!S.chans.find((c) => c.id === id)) await loadChans();
    openChannel(id);
  }

  // ---- the main panel: the conversation, or a view
  function renderMain() {
    const el = document.getElementById('main'); if (!el) return;
    if (S.nav === 'chat') {
      if (!document.getElementById('msgs')) {
        el.innerHTML = `<header class="mhead" id="mhead"></header><div class="msgs" id="msgs" aria-live="polite"></div>
          <form class="composer" id="comp"><div class="lk-up" id="upl" hidden></div><div class="cbox"><button type="button" class="lk-ib" id="attach" aria-label="Attach a file" title="Attach a file (up to 25 MB)">${ic('clip')}</button>
          <button type="button" class="lk-ib" id="emo" aria-label="Add an emoji" title="Emoji">${ic('smile')}</button>
          <textarea id="txt" rows="1" placeholder="" aria-label="Message"></textarea><button id="send" disabled aria-label="Send" title="Send (Enter)">${ic('send')}</button></div>
          <small class="lk-cnt" id="cnt" hidden aria-live="polite"></small>
          <input type="file" id="file" multiple hidden></form>`;
        wireComposer();
      }
      renderHead(); renderMsgs(true);
      return;
    }
    const k = S.nav;
    el.innerHTML = `<div class="lk-view" id="mview" data-view="${k}"><div class="lk-vtop"><h1>${esc(TITLES[k] || '')}</h1>
      <button class="lk-ib lk-vclose" id="vclose" aria-label="Back to chat" title="Back to chat">${ic('x')}</button></div>${viewHtml(k)}</div>`;
    el.querySelector('#vclose').onclick = () => setNav('chat');
    el.querySelector('#mview').classList.toggle('cc-host', k === 'manage' && canMgmt() && Mgmt.open() && !(needs2step() && !S.mfaOn));
    wireView(el); paneClasses();
  }
  function card(title, body, cls = '', id = '') { return `<section class="lk-card ${cls}"${id ? ` id="${id}"` : ''}>${title ? `<h3>${title}</h3>` : ''}${body}</section>`; }
  function personRow(p, actions = true) {
    const me = p.user_id === S.user.id; const note = Presence.note(p.user_id);
    return `<div class="lk-person" data-person="${p.user_id}"><span class="lk-av">${av(p.user_id, p.display_name)}${Presence.dot(p.user_id)}</span>
      <span class="lk-pn"><b>${esc(p.display_name)}${me && p.display_name !== 'You' ? ' <small>(You)</small>' : ''}</b><small class="lk-pst">${esc(Presence.text(p.user_id))}${note ? ` · ${esc(note)}` : ''}</small></span>
      ${CALLS_ON ? (p.extension ? `<span class="lk-ext">Ext. ${p.extension}</span>` : '<span class="lk-ext"></span>') : ''}
      ${actions && !me && canCall() ? `<button class="lk-call" data-callp="${p.user_id}" aria-label="Call ${esc(p.display_name)}" title="Call">${ic('phone')}</button>` : ''}</div>`;
  }
  // a small row of settings: what it is, what it says now, and a button
  const setRow = (icon, title, sub, btn = '') => `<div class="lk-srow">${ic(icon)}<span><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${btn}</div>`;
  function viewHtml(k) {
    const me = personOf(S.user.id) || {};
    if (k === 'calls') {
      const f = S.features || {};
      const trial = f.calls && !f.calls_paid && f.trial_days_left != null ? `<span class="trialtag">Free trial · ${f.trial_days_left} days left</span>` : '';
      return `<p class="lk-sub">${plus() ? `Call a person or a ring group (a branch's number, or a group like Sales). Calls go straight between devices, with no call charges.${me.extension ? ` Your extension is <b>${me.extension}</b>.` : ''}` : 'Riyeser Link Chat is paused, so calls are paused too.'} ${trial}</p>
        <div class="lk-cols">
          <div class="lk-colmain">${card(`${ic('clock')} Recent calls`, `<div class="lk-mini lk-calls">${callRows(S.callLog || [], 50)}</div>`)}
            ${groups().length ? card(`${ic('branch')} Ring a group`, `<div class="lk-mini lk-rgl">${groups().map((g) => `<button class="mi" data-callgroup="${esc(g.id)}"><span class="lk-chic sm">${ic('phone')}</span><span>${esc(g.name)}${g.extension ? ` <span class="lk-rgx">${g.extension}</span>` : ''}<small${g.members.length ? '' : ' class="lk-none"'}>${esc(groupWho(g))}</small></span></button>`).join('')}</div>${isAdmin() ? '<button class="btn sm lk-rgedit" id="vrgedit">Choose who answers</button>' : ''}`, '', 'rgcard') : ''}
            ${card(`${ic('vm')} Voicemail`, '<p class="muted">Coming with Riyeser Link Office voicemail. Messages people leave on your extension will show here.</p>', 'lk-quiet', 'vmcard')}</div>
          <div class="lk-colside">${plus() ? card(`${ic('grid')} Keypad`, dialHtml('vd'), 'lk-qd') : card('', '<p class="muted">Riyeser Link Chat is paused, so calls are paused too.</p><button class="btn" id="qcup">How to turn it back on</button>')}</div></div>`;
    }
    if (k === 'people') {
      return `<p class="lk-sub">Everyone at ${esc(S.team.name)}${CALLS_ON ? ': their status and extension' : ', and whether they\'re free to chat'}.</p>
        <input class="lk-find" id="cfind" placeholder="${CALLS_ON ? 'Search name or extension' : 'Search people'}" aria-label="Search people" value="${esc(S.cq || '')}">
        <div class="lk-dir" id="cdir">${S.people.map((p) => `<div class="lk-drow" data-name="${esc(p.display_name.toLowerCase())} ${p.extension || ''}">${personRow(p, false)}<span class="lk-job">${esc(p.role === 'owner' ? 'Owner' : jobName(p.job_role))}</span>
          <span class="lk-dact">${p.user_id !== S.user.id ? `<button class="btn sm" data-dmp="${p.user_id}">${ic('chat')} Message</button>${canCall() ? `<button class="btn sm" data-callp="${p.user_id}">${ic('phone')} Call</button>` : ''}` : ''}</span></div>`).join('')}</div>
        ${groups().length ? `<h2 class="lk-h2">Ring groups</h2><div class="lk-dir">${groups().map((g) => `<div class="lk-drow"><div class="lk-person"><span class="lk-chic">${ic('branch')}</span><span class="lk-pn"><b>${esc(g.name)}</b><small class="lk-pst">${esc(groupWho(g))}</small></span>${g.extension ? `<span class="lk-ext">Ext. ${g.extension}</span>` : ''}</div><span class="lk-job"></span><span class="lk-dact">${plus() ? `<button class="btn sm" data-callgroup="${esc(g.id)}">${ic('phone')} Call</button>` : ''}</span></div>`).join('')}</div>` : ''}`;
    }
    if (k === 'channels') {
      const chs = S.chans.filter((c) => c.kind !== 'dm');
      const chCard = (c, extra = '') => `<button class="lk-card lk-chcard${c.archived ? ' arch' : ''}" data-go-ch="${c.id}"><span class="lk-chic">${c.archived ? ic('archive') : c.kind === 'private' ? ic('lock') : ic('hash')}</span><b>${esc(c.name)}</b><small>${esc(c.topic || (c.kind === 'private' ? 'Private' : 'Everyone in the team'))}</small>
          <span class="lk-chm">${c.kind === 'private' ? `${c.people.length} ${c.people.length === 1 ? 'person' : 'people'} · private` : `${S.people.length} people`}${extra}</span></button>`;
      return `<div class="lk-vh"><p class="lk-sub">Channels everyone can see, and private ones you're in.</p><button class="btn p" id="vnewch">${ic('plus')} New channel</button></div>
        <div class="lk-cards">${chs.map((c) => chCard(c)).join('')}</div>
        ${S.leftChans.length ? `<h2 class="lk-h2">Channels you left</h2><div class="lk-dir">${S.leftChans.map((c) => `<div class="lk-drow"><div class="lk-person"><span class="lk-chic">${ic('hash')}</span><span class="lk-pn"><b>${esc(c.name)}</b><small class="lk-pst">${esc(c.topic || 'Everyone in the team')}</small></span></div><span class="lk-job"></span><span class="lk-dact"><button class="btn sm" data-rejoin="${c.id}">${ic('plus')} Join again</button></span></div>`).join('')}</div>` : ''}
        ${S.archived.length ? `<h2 class="lk-h2">Archived</h2><p class="lk-sub">Hidden for everyone and read-only. The messages are kept${S.archived.some(canManage) ? '; open one to bring it back' : ''}.</p><div class="lk-cards">${S.archived.map((c) => chCard(c, ' · archived')).join('')}</div>` : ''}`;
    }
    if (k === 'devices') {
      return `<p class="lk-sub">${CALLS_ON ? 'Your extension, your desk phone, and the PCs and apps you\'re signed in on.' : 'The PCs and apps you\'re signed in on.'}</p><div class="lk-cards two">
        ${CALLS_ON ? card(`${ic('desk')} My desk phone`, '<div id="vdesk"><p class="muted">Loading…</p></div>') : '<div id="vdesk" hidden></div>'}${card(`${ic('monitor')} My PCs`, '<div id="vpcs"><p class="muted">Loading…</p></div>')}</div>`;
    }
    if (k === 'settings') return settingsHtml(me);
    if (k === 'signin') return signinHtml();
    if (k === 'manage') return manageHtml();
    if (k === 'rings') return ringsHtml();
    return '';
  }
  // Settings: about you (everyone). The business's own settings are in Management (owners and admins).
  function settingsHtml(me) {
    const th = Theme.get(); const look = `${(THEMES.find((t) => t[0] === th.theme) || THEMES[0])[1]} · ${(ACCENTS.find((a) => a[0] === th.accent) || ACCENTS[0])[1].replace(' (Riyeser Link Chat)', '')}`;
    const np = 'Notification' in window ? Notification.permission : 'unsupported';
    const desk = /Electron/.test(navigator.userAgent) || DEMO; const twoOn = twoOk() || S.mfaOn === true;
    const role = S.team.role === 'owner' ? 'Owner' : S.team.role === 'admin' ? 'Admin' : jobName(me.job_role || 'staff');
    return `<div class="lk-set">
      ${card('', `<div class="lk-me"><span class="lk-av">${av(S.user.id, me.display_name || 'You', 'big')}${Presence.dot(S.user.id).replace('class="pd', 'class="pd pd-me')}</span>
        <span><b>${esc(me.display_name || 'You')}</b><small>${esc(S.user.email || '')} · ${esc(role)}${CALLS_ON && me.extension ? ` · Ext. ${me.extension}` : ''}</small></span>
        <button class="btn sm" id="set-prof">${ic('edit')} Edit</button><button class="btn sm" id="set-email">Change my email</button></div>`, '', 'setme')}
      ${card('Your status', setRow('user', esc(Presence.text(S.user.id)), CALLS_ON ? 'Calls don\'t ring you while you\'re Busy, At lunch or Unavailable.' : 'Shows your team whether you\'re free to chat.', '<button class="btn sm" id="set-status">Change</button>'))}
      ${card('Notifications', `${CALLS_ON ? setRow('bell', 'Incoming calls', np === 'granted' ? 'Shown on this device, even when Riyeser Link Chat is behind other windows.' : np === 'denied' ? 'Blocked in this browser. Allow them in the site settings.' : np === 'unsupported' ? 'This browser can\'t show them.' : 'Allow them so you see who\'s calling.',
          np === 'default' ? '<button class="btn sm" id="set-notif">Allow</button>' : '') : ''}
        ${setRow('mute', 'Quiet chats', 'Mute a chat from its ⋯ menu: its messages won\'t add to your unread count.')}`)}
      ${card('Appearance', setRow('palette', 'Theme and colour', esc(look), '<button class="btn sm" id="set-look">Change</button>'))}
      ${card('Sign-in and security', `${needs2step() ? '<button class="mfa-nag" id="mfanag">🔐 Owners and admins need <b>two-step sign-in</b> to use Management. <u>Turn it on (2 minutes)</u></button>' : ''}
        ${setRow('shield', 'Two-step sign-in', twoOn ? `On: your authenticator app${S.ts && S.ts.backup ? `, ${S.ts.backup.left} backup code${S.ts.backup.left === 1 ? '' : 's'} left` : ''}${S.ts && (S.ts.devices || []).length ? `, ${S.ts.devices.length} trusted device${S.ts.devices.length === 1 ? '' : 's'}` : ''}.` : 'Off. Turn it on so a stolen password isn\'t enough.', `<button class="btn sm" id="set-2fa">${twoOn ? 'Manage' : 'Turn on'}</button>`)}
        ${setRow('lock', 'Password', '', '<button class="btn sm" id="set-pw">Change</button>')}`)}
      ${!CALLS_ON ? card('My devices', setRow('monitor', 'My PCs', 'The PCs and apps you\'re signed in on.', '<button class="btn sm" id="set-dev">Devices</button>')) : card('My phone and devices', setRow('desk', me.extension ? `Extension ${me.extension}` : 'No extension yet', 'Your desk phone, Do not disturb, and the PCs you\'re signed in on.', '<button class="btn sm" id="comyphone">My phone</button><button class="btn sm" id="set-dev">Devices</button>'))}
      ${CALLS_ON && isAdmin() && Array.isArray(S.groups) ? card('Phones &amp; calls', setRow('phone', 'Ring groups', `Who answers each branch number and group number (like Sales or Reception).${groupsToCheck().length ? ` <b>${groupsToCheck().length} to check.</b>` : ''}`, '<button class="btn sm" id="set-rg">Open</button>'), '', 'setcalls') : ''}
      ${card('Company', `${setRow('building', esc(S.team.name), `Company ID <b class="mono">${esc(S.team.company_code || '')}</b>`, `<button class="btn sm" id="inv">${ic('plus')} Invite people</button>${isAdmin() ? '' : '<button class="btn sm" id="set-co">Details</button>'}`)}
        ${canShops() ? setRow(Mgmt.open() ? 'shield' : 'lock', 'Shops', 'Takings, reports and stock at the shops People → Access lets you see.', '<button class="btn sm" id="set-mgmt">Open</button>') : ''}
        ${isAdmin() ? setRow(Mgmt.open() ? 'shield' : 'lock', 'Management', `People, invitations, join requests, branches, security and history.${S.requests.length ? ` <b>${S.requests.length} waiting to join.</b>` : ''}`, '<button class="btn sm" id="set-mgmt">Open</button>') : ''}`)}
      ${card('Help', setRow('help', 'Riyeser Link Chat Help Centre', CALLS_ON ? 'Chat, calls and desk phones, step by step.' : 'Chat, step by step.', `<a class="btn sm" href="/help/link.html" target="_blank" rel="noopener">Open</a><button class="btn sm" id="set-help">Ask us</button>`))}
      <div class="lk-setfoot">${desk ? '' : `<button class="btn" id="tohome">${ic('back')} Riyeser home</button>`}<button class="btn" id="joinother">${ic('plus')} Join another business</button><button class="btn" id="out">${ic('out')} Sign out</button></div></div>`;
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
  // through the same functions, which check the business, the role and two-step sign-in again.
  const CCX = window.RiyeserCC;
  if (CCX && CCX.setIcons) CCX.setIcons((k) => `/assets/icons/${k}.svg`);
  async function loadCc() {
    const ws = S.team.id; const soft = (p) => p.catch(() => null);
    const today = new Date(); const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const to = iso(today); const from = iso(new Date(Date.now() - 34 * 864e5)); const has = (f) => (api[f] ? true : false);
    const [devs, lic, hist, ls, relay, tix, acc, inv, seats, shops, shopEvents, shopStock, accessCtl] = await Promise.all([soft(api.devicesFull ? api.devicesFull(ws) : api.devices(ws)), soft(api.licence(ws)), soft(api.history(ws)), soft(api.linkStatus(ws)), soft(api.linkRelayStatus(ws)), soft(api.myTickets()),
      soft(api.personAccess ? api.personAccess(ws) : Promise.resolve(null)), soft(api.personInvites ? api.personInvites(ws) : Promise.resolve(null)),
      soft(api.usersLicences && isAdmin() ? api.usersLicences(ws) : Promise.resolve(null)),
      soft(has('shopsOverview') ? api.shopsOverview(ws, from, to) : Promise.resolve(null)), soft(has('shopsEvents') ? api.shopsEvents(ws, from, to) : Promise.resolve(null)),
      soft(has('shopsStock') ? api.shopsStock(ws) : Promise.resolve(null)), soft(has('accessOverview') ? api.accessOverview(ws) : Promise.resolve(null))]);
    const link = await soft(has('linkOverview') ? api.linkOverview(ws) : Promise.resolve(null));
    if (isOwner() && S.billing === undefined) await loadBilling().catch(() => {});
    // easier two-step: the sign-in rules (Security → Sign-in rules) and emailed-code sign-ins to check (Needs you)
    const [tsAlerts] = await Promise.all([soft(api.tsAlerts && isAdmin() ? api.tsAlerts(ws) : Promise.resolve(null)), tsPolicyLoad()]);
    if (S.team && S.team.id === ws) S.ccData = { ws, devs, lic, hist, ls, relay, tix, acc, inv, seats, at: Date.now(), tsAlerts: Array.isArray(tsAlerts) ? tsAlerts : [],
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
      people: S.people.map((p) => ({ id: p.user_id, name: p.display_name, role: p.role, job: p.job_role || 'staff', ext: !CALLS_ON || p.extension == null ? '' : String(p.extension) })),
      requests: real.map((r) => ({ id: r.id, name: r.display_name || '', email: r.email || '', branchId: r.branch_id || null, note: r.note || '', at: r.created_at })),
      branches: S.branches.map((x) => ({ id: x.id, name: x.name, ext: x.extension == null ? '' : String(x.extension), people: x.people || [] })),
      pcs: arr(d.devs) && d.devs.map((x) => ({ id: x.id, name: x.device_name || 'A PC', userId: x.user_id, platform: x.platform || '', version: x.app_version || '', linkedAt: x.linked_at || null, lastSeen: x.last_seen,
        programs: (arr(x.programs) || []).filter((p) => p && p.id), programsAt: x.programs_at || null })),
      plan: CCX.planFrom(d.lic && d.lic.modules && d.lic.seats ? d.lic : null),
      comms: d.ls || arr(S.groups) || d.relay ? CCX.commsFrom({ status: d.ls, groups: S.groups, relay: d.relay }) : null,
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
    const n = S.requests.length; const chk = groupsToCheck().length;
    return `<div class="lk-tiles cc-tools">
      ${tile('coppl', 'users', 'People &amp; access', 'Job roles, admins and branches')}
      ${tile('coreq', 'user', 'Join requests', n ? `${n} waiting for you` : 'No one waiting', n ? `<span class="badge">${n}</span>` : '')}
      ${tile('coinfo', 'building', 'Company', 'Business details and Company ID')}
      ${tile('mgbr', 'branch', CALLS_ON ? 'Branches &amp; extensions' : 'Branches', 'Branch join codes and who\'s in each')}
      ${CALLS_ON && Array.isArray(S.groups) ? tile('mgrg', 'phone', 'Phones &amp; calls: Ring groups', chk ? `${chk} branch number${chk === 1 ? '' : 's'} to check` : 'Who answers each branch and group number', chk ? `<span class="badge">${chk}</span>` : '') : ''}
      ${CALLS_ON ? tile('cophones', 'desk', 'Desk phones', 'Riyeser Link Office and every desk phone') : ''}
      ${tile('cosec', 'shield', 'Security', 'Two-step sign-in and your password')}
      ${tile('cohist', 'clock', 'History', 'Who changed what, and when')}
      </div><p class="cc-p cc-meta lk-mgnote">Admins are for the owner and IT staff. Only the owner can make someone an admin.</p>`;
  }
  function mgNoticeHtml() {
    const chk = CALLS_ON ? groupsToCheck() : []; if (!chk.length) return '';   // ring groups are part of the phones, hidden for now
    return `<div class="rg-notice" id="mgrgnote" role="status">${ic('info')}<span><b>Choose who answers each branch number</b>Calling a branch now rings only the people you choose, not everyone in it. Until you check, ${chk.length === 1 ? `${esc(chk[0].name)} rings` : 'each branch rings'} the people who were in it.</span><span class="rg-nbtns"><button class="btn sm p" id="rgnotego">Choose now</button></span></div>`;
  }
  const MG_TOOLS = { people: () => peopleAccess(), requests: () => joinRequests(), company: () => companyInfo(false), branches: () => manageBranches(), rings: () => openRingGroups('manage'), phones: () => phonesPage('manage'),
    connections: () => connectionsPage('manage'), security: () => security(), history: () => showHistory(), billing: () => planBilling() };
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
        if (name === 'link') { setNav('chat'); return true; }
        // plans, billing, programs and PCs live in Riyeser home (the Riyeser Link Chat program opens it in the browser)
        if (name === 'home') { if (/Electron/.test(navigator.userAgent)) window.open('https://riyeser.com/link/#cx-billing', '_blank', 'noopener'); else { S.home = true; renderHome(); Hist.move('home'); } return true; }
        if (name === 'copy') { try { await navigator.clipboard.writeText(data.text || ''); phMsg(data.what === 'link' ? 'Link code copied. Give it to the new PC by phone or text.' : data.what === 'joinlink' ? 'Join link copied. They open it, sign in or make a free account, and you approve them.' : /^https:/.test(data.text || '') ? 'Invitation link copied.' : /^JOIN-/.test(data.text || '') ? 'Join code copied.' : 'Company ID copied.', 'ok'); } catch { /* select it instead */ } return true; }
        if (name === 'invite') { invite(); return true; }
        // shop linking: the QR maker loads the first time a code's QR is shown (it's drawn here, nothing is sent anywhere)
        if ((name === 'link-qr' || name === 'link-print') && !window.qrcode) { await qrSvg('x').catch(() => {}); return false; }
        if (name === 'open-bookings') { location.href = 'bookings/'; return true; }
        if (name === 'report') { reportIssue(); return true; }
        if (name === 'gethelp') { getHelp(); return true; }
        if (name === 'ticket-open') { const x = ((S.ccData || {}).tix || []).find((y) => y.ref === data.ref); if (x) openTicket(x.id); return true; }
        if (name === 'tool') { if (MG_TOOLS[data.tool]) MG_TOOLS[data.tool](); return true; }
        // the sign-in rules need a real code from the app: ask for one here, then show the form again
        if (name === 'twostep-code') { freshCode('To change the sign-in rules, type a code from your authenticator app.', async () => { await tsPolicyLoad(); cc.draw({ keep: true }); }, { appOnly: true }); return true; }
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
    el.querySelectorAll('[data-go-ch]').forEach((b) => b.onclick = () => openChannel(b.dataset.goCh));
    el.querySelectorAll('[data-rejoin]').forEach((b) => b.onclick = () => rejoinChan(b.dataset.rejoin));
    el.querySelectorAll('[data-callp]').forEach((b) => b.onclick = () => Calls.start({ user: b.dataset.callp }));
    el.querySelectorAll('[data-dmp]').forEach((b) => b.onclick = () => openDm(b.dataset.dmp));
    el.querySelectorAll('[data-callgroup]').forEach((b) => b.onclick = () => Calls.start({ group: b.dataset.callgroup }));
    el.querySelectorAll('[data-redial]').forEach((b) => b.onclick = () => redial(b.dataset.redial));
    const on = (id, fn) => { const b = el.querySelector(id); if (b) b.onclick = fn; };
    on('#vnewch', addChannel); on('#qcup', upsell); on('#vrgedit', () => openRingGroups('calls'));
    wireDial(el, 'vd');
    const cf = el.querySelector('#cfind');   // kept while statuses change underneath
    if (cf) { cf.oninput = () => { S.cq = cf.value; const q = cf.value.trim().toLowerCase(); el.querySelectorAll('#cdir .lk-drow').forEach((r) => { r.hidden = !!q && !r.dataset.name.includes(q); }); }; if (S.cq) cf.oninput(); }
    if (el.querySelector('#vdesk')) fillDevices(el);
    // Settings
    const me = personOf(S.user.id) || {};
    on('#set-prof', () => editMyDetails(me)); on('#set-email', changeMyEmail); on('#set-status', (e) => statusMenu(e.currentTarget)); on('#set-look', appearance);
    on('#set-notif', () => Notification.requestPermission().then(() => renderMain()).catch(() => {}));
    on('#set-2fa', () => (twoOk() || S.mfaOn === true ? setNav('signin') : security())); on('#mfanag', security);
    if (S.nav === 'signin') wireSignin(el); on('#set-pw', changePassword); on('#comyphone', () => myPhonePage('settings')); on('#set-dev', () => setNav('devices'));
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
    on('#set-rg', () => openRingGroups('settings'));
    wireRings(el);
  }
  async function fillDevices(el) {
    const [my, devs] = await Promise.all([api.linkMyPhone(S.team.id).catch(() => null), api.devices(S.team.id).catch(() => [])]);
    const mine = (devs || []).filter((d) => d.user_id === S.user.id);
    const phones = (my && my.phones) || []; const ext = (my && my.extension) || extOf(S.user.id);
    const phoneHtml = phones.length ? phones.map((p) => `<div class="mi"><span class="lk-chic sm">${ic('desk')}</span><span>${esc(phoneLabel(p))}<small>${esc([p.vendor, p.model].filter(Boolean).join(' '))}${ext ? ` · Ext. ${esc(ext)}` : ''}</small></span><span class="lk-pill ${p.registered ? 'ok' : ''}">${p.registered ? 'Online' : 'Not connected'}</span></div>`).join('')
      : `<p class="muted">${ext ? `No desk phone on extension ${esc(ext)} yet.` : 'No extension or desk phone yet.'}</p>`;
    const pcHtml = mine.length ? mine.map((d) => `<div class="mi"><span class="lk-chic sm">${ic('monitor')}</span><span>${esc(d.device_name || 'A PC')}<small>${esc(d.platform || '')}${d.app_version ? ' · ' + esc(d.app_version) : ''} · seen ${esc(ago(d.last_seen))}</small></span></div>`).join('')
      : '<p class="muted">No PCs linked yet. Riyeser Central links a PC when you sign in on it.</p>';
    const vd = el.querySelector('#vdesk'); if (vd) { vd.innerHTML = `<div class="lk-mini">${phoneHtml}</div><button class="btn" id="vmyph">${ic('desk')} Open My phone</button>`; vd.querySelector('#vmyph').onclick = () => myPhonePage('devices'); }
    const vp = el.querySelector('#vpcs'); if (vp) vp.innerHTML = `<div class="lk-mini">${pcHtml}<div class="mi"><span class="lk-chic sm">${ic('chat')}</span><span>This ${/Electron/.test(navigator.userAgent) ? 'Riyeser Link Chat app' : 'browser'}<small>Signed in now</small></span><span class="lk-pill ok">Online</span></div></div>`;
  }

  // ---- conversation header: who or what, a green Call button, ⓘ details and ⋯
  function renderHead() {
    const el = document.getElementById('mhead'); if (!el) return;
    const c = S.ch;
    if (!c) { el.innerHTML = `<button class="back" aria-label="Back to chats">${ic('back')}</button><div class="lk-ht"><h2>No chat open</h2></div>`; el.querySelector('.back').onclick = () => go('list'); return; }
    const o = otherIn(c); const count = c.kind === 'channel' ? S.people.length : c.people.length;
    el.innerHTML = `<button class="back" aria-label="Back to chats">${ic('back')}</button>${c.kind === 'dm' ? `<span class="lk-av">${av(o, chanLabel(c))}${Presence.dot(o)}</span>` : `<span class="lk-chic hd${c.kind === 'private' ? ' prv' : ''}" aria-hidden="true">${c.kind === 'private' ? ic('lock') : ic('hash')}</span>`}
      <div class="lk-ht">${c.kind === 'dm' ? `<h2>${esc(chanLabel(c))}</h2><small>${esc(Presence.text(o))}${Presence.note(o) ? ` · ${esc(Presence.note(o))}` : ''}${extOf(o) ? ` · Ext. ${extOf(o)}` : ''}</small>`
        : `<h2>${c.kind === 'private' ? '🔒' : '#'} ${esc(c.name)}${c.archived ? ' <span class="lk-pill arch">Archived</span>' : ''}${muted(c.id) ? ` <span class="mutei" title="Muted">${ic('mute')}</span>` : ''}</h2><small>${count} ${count === 1 ? 'person' : 'people'}${c.topic ? ` · ${esc(c.topic)}` : ''}</small>`}</div>
      <div class="lk-hacts">
        ${c.archived || !CALLS_ON ? '' : `<button class="lk-callb" id="callbtn" aria-haspopup="menu" aria-label="Call">${ic('phone')}<span>Call</span></button>`}
        <button class="lk-ib${S.details ? ' on' : ''}" id="infobtn" aria-label="Details" aria-expanded="${!!S.details}" title="Details (Ctrl + ])">${ic('info')}</button>
        <button class="lk-ib" id="morebtn" aria-haspopup="menu" aria-label="More: pin, mute, rename, members, archive" title="More">${ic('more')}</button></div>`;
    el.querySelector('.back').onclick = () => go('list');
    el.querySelector('#infobtn').onclick = toggleRight;
    const cb = el.querySelector('#callbtn'); if (cb) cb.onclick = (e) => callMenu(e.currentTarget);
    el.querySelector('#morebtn').onclick = (e) => chanMenu(e.currentTarget, c);
    composerState();
    const t = document.getElementById('txt');
    if (t) t.placeholder = c.kind === 'dm' ? `Message ${chanLabel(c)}` : c.kind === 'private' ? `Message 🔒 ${c.name}` : `Message #${c.name}`;
  }
  // The green Call button: a person (voice or video), or someone in this channel, or the keypad.
  function callMenu(anchor) {
    if (!plus()) return upsell();
    const c = S.ch; if (!c) return;
    const who = (u) => `<span class="lk-av">${av(u, nameOf(u))}${Presence.dot(u)}</span><span>${esc(nameOf(u))}<small>${Presence.quiet(u) ? `${esc(Presence.text(u))}: won't ring` : esc(Presence.text(u))}${extOf(u) ? ` · Ext. ${extOf(u)}` : ''}</small></span>`;
    let body;
    if (c.kind === 'dm') { const o = otherIn(c);
      body = `<div class="mh">Call ${esc(nameOf(o))}</div><button class="mi" id="calldm">${ic('phone')}<span>Voice call<small>${Presence.quiet(o) ? `${esc(Presence.text(o))}: won't ring` : esc(Presence.text(o))}${extOf(o) ? ` · Ext. ${extOf(o)}` : ''}</small></span></button>
        <button class="mi" id="vidbtn">${ic('video')}<span>Video call</span></button>`;
    } else {
      const ppl = (c.kind === 'private' ? c.people : S.people.map((p) => p.user_id)).filter((u) => u !== S.user.id);
      body = `<div class="mh">Call someone in ${esc(c.kind === 'private' ? c.name : '#' + c.name)}</div><div class="lk-mini callpick">${ppl.map((u) => `<button class="mi" data-cw="${u}">${who(u)}</button>`).join('') || '<p class="mnote">No one else is in this chat.</p>'}</div>
        <p class="mnote">Group calls are coming. For now, call one person.</p>`;
    }
    popMenu(anchor, `${body}<div class="msep"></div><button class="mi" id="callkeys">${ic('grid')}<span>Keypad<small>Dial an extension or a ring group</small></span></button>`, (d, close) => {
      const on = (id, fn) => { const b = d.querySelector(id); if (b) b.onclick = () => { close(); fn(); }; };
      const o = otherIn(c);
      on('#calldm', () => Calls.start({ user: o, video: false })); on('#vidbtn', () => Calls.start({ user: o, video: true })); on('#callkeys', dialPad);   // M9
      d.querySelectorAll('[data-cw]').forEach((b) => b.onclick = () => { close(); Calls.start({ user: b.dataset.cw }); });
    }, 'callmenu');
  }
  // ---- the channel menu (⋯ in the conversation header, and ⋯ / right-click on a chat in the list)
  // Everyone: Members, Mute, Pin, Mark as read, Leave. Whoever made it, or an owner or admin: Rename, Edit topic, Archive.
  // #general can't be archived, renamed or left. Archiving hides it for everyone, read-only; it can be brought back.
  const chTitle = (c) => (c.kind === 'dm' ? chanLabel(c) : `${c.kind === 'private' ? '🔒 ' : '#'}${c.name}`);
  function chanMenu(anchor, c, at = null) {
    const dm = c.kind === 'dm'; const gen = isGeneral(c); const arch = !!c.archived; const newDb = !S.cprefsOff;
    const man = canManage(c) && newDb; const pinned = S.pinned.includes(c.id); const mu = muted(c.id);
    const mi = (id, icon, label, sub = '', cls = '') => `<button class="mi${cls}" id="${id}" role="menuitem">${ic(icon)}<span>${label}${sub ? `<small>${sub}</small>` : ''}</span></button>`;
    const nPeople = c.kind === 'private' ? c.people.length : S.people.length;
    const html = `<div class="mh">${esc(chTitle(c))}${arch ? ' · Archived' : ''}</div>
      ${man && !arch && !gen ? mi('mrename', 'edit', 'Rename') : ''}
      ${man && !arch ? mi('mtopic', 'note', 'Edit topic', c.topic ? esc(c.topic.slice(0, 60)) : 'Say what it\'s for') : ''}
      ${!dm ? mi('mmembers', 'users', 'Members', c.kind === 'private' ? `${nPeople} ${nPeople === 1 ? 'person' : 'people'} · ${canManage(c) ? 'add or remove people' : 'see who\'s in it'}` : 'Everyone in the team') : ''}
      ${newDb ? mi('mmute', 'mute', mu ? 'Unmute' : 'Mute…', mu ? (mutedUntil(c.id) ? `Muted until ${esc(untilText(mutedUntil(c.id)))}` : 'Muted until you turn it back on') : 'For an hour, a day, a week or until you unmute') : ''}
      ${!arch ? mi('mpin', 'pin', pinned ? 'Unpin this chat' : 'Pin this chat') : ''}
      ${S.unread[c.id] ? mi('mread', 'chat', 'Mark as read') : ''}
      ${!dm && !at ? mi('minfo', 'info', 'Channel info') : ''}
      ${!dm && !gen && (c.kind === 'private' || newDb) ? mi('mleave', 'leave', 'Leave', c.kind === 'private' ? 'Someone can add you back' : 'You can join again from Browse channels', ' warn') : ''}
      ${man && !gen && !arch ? mi('marchive', 'archive', 'Archive', 'Hides it for everyone; you can bring it back', ' warn') : ''}
      ${man && arch ? mi('munarchive', 'archive', 'Unarchive', 'Bring it back for everyone') : ''}
      ${gen && !dm ? '<p class="mnote">#general is for everyone, so it can\'t be archived or left.</p>'
        : !dm && newDb && !canManage(c) ? '<p class="mnote">Only whoever made it, or an owner or admin, can rename or archive it.</p>' : ''}`;
    popMenu(anchor, html, (d, close) => {
      const on = (id, fn) => { const b = d.querySelector(id); if (b) b.onclick = () => { close(); fn(); }; };
      // an owner/admin who isn't the channel's maker needs two-step sign-in first (the database checks this too)
      const mg = (fn) => () => (c.created_by !== S.user.id && needs2step() ? security() : fn());
      on('#mrename', mg(() => renameChan(c, 'name'))); on('#mtopic', mg(() => renameChan(c, 'topic')));
      on('#mmembers', () => (c.kind === 'private' ? peopleOf(c) : (S.ch && S.ch.id === c.id ? showRight() : openChannel(c.id).then(() => showRight()))));
      on('#mmute', () => muteChan(c, anchor, at)); on('#mpin', () => togglePin(c.id)); on('#minfo', () => showRight());
      on('#mread', () => { api.markRead(c.id, S.user.id); S.unread[c.id] = 0; renderSide(); });
      on('#mleave', () => leaveChan(c)); on('#marchive', mg(() => archiveChan(c, true))); on('#munarchive', mg(() => archiveChan(c, false)));
    }, 'chmenu', at);
  }
  // After a change: keep the open chat's details fresh and redraw what shows them.
  function afterChanChange() {
    if (S.ch) S.ch = S.allChans.find((x) => x.id === S.ch.id) || S.ch;
    renderSide(); if (S.nav === 'chat') { renderHead(); renderMsgs(); } else renderMain();
  }
  const toGeneral = () => openChannel((S.chans.find(isGeneral) || S.chans.find((x) => x.kind !== 'dm') || S.chans[0] || {}).id, false);
  const cleanName = (v) => String(v || '').trim().toLowerCase().replace(/^#+/, '').replace(/\s+/g, '-').replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  function renameChan(c, what) {
    const nm = what === 'name';
    modal(`<h3>${nm ? `Rename ${esc(chTitle(c))}` : `Topic for ${esc(chTitle(c))}`}</h3><p>${nm ? 'Everyone sees the new name straight away. The messages stay as they are.' : 'A line under the name that says what this channel is for.'}</p>
      <form id="rnf">${nm ? `<label class="f"><span>New name</span><input name="v" id="rnv" maxlength="40" required autocomplete="off" value="${esc(c.name)}"></label>
        <p class="small muted" id="rnp" aria-live="polite"></p>`
        : `<label class="f"><span>Topic (optional)</span><input name="v" id="rnv" maxlength="200" autocomplete="off" value="${esc(c.topic || '')}" placeholder="e.g. Jobs, bookings and what's on today"></label>`}
      <p class="ferr" id="rne" role="alert" hidden></p>
      <div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p" id="rngo">${nm ? 'Rename' : 'Save'}</button></div></form>`, (d, close) => {
      const v = d.querySelector('#rnv'); const err = d.querySelector('#rne'); const pv = d.querySelector('#rnp');
      d.querySelector('#cl').onclick = close; v.focus(); v.select();
      const show = () => { if (pv) { const n = cleanName(v.value); pv.textContent = n ? `It will show as ${c.kind === 'private' ? '🔒 ' : '#'}${n}` : 'Type a name: letters, numbers, - or _.'; } };
      v.oninput = () => { err.hidden = true; show(); }; show();
      d.querySelector('#rnf').onsubmit = async (e) => {
        e.preventDefault(); const val = nm ? cleanName(v.value) : v.value.trim();
        if (nm && !val) { err.textContent = 'Type a name: letters, numbers, - or _.'; err.hidden = false; return; }
        if (nm ? val === c.name : val === (c.topic || '')) { close(); return; }
        d.querySelector('#rngo').disabled = true;
        try {
          await api.renameChannel(c.id, nm ? val : null, nm ? null : val); await loadChans(); close(); afterChanChange();
          tell(nm ? `Renamed to ${c.kind === 'private' ? '🔒 ' : '#'}${val}.` : 'Topic saved.', 'ok');
        } catch (x) { err.textContent = plainError(x); err.hidden = false; d.querySelector('#rngo').disabled = false; }
      };
    });
  }
  async function archiveChan(c, on) {
    if (on && !(await ask(`Archive ${chTitle(c)}? This hides it for everyone; you can bring it back. The messages are kept, but no one can post in it while it's archived.`, { yes: 'Archive', title: 'Archive this channel?' }))) return;
    try {
      await api.archiveChannel(c.id, on); await loadChans();
      if (on) { S.pinned = S.pinned.filter((x) => x !== c.id); if (S.ch && S.ch.id === c.id) await toGeneral(); else afterChanChange(); tell(`${chTitle(c)} is archived. It's under Archived at the bottom of your chats if you need it again.`, 'ok'); }
      else { await openChannel(c.id); tell(`${chTitle(c)} is back for everyone.`, 'ok'); }
    } catch (err) { tell(plainError(err)); }
  }
  // Mute: muted chats are unmuted straight away; otherwise "for how long" (the database's channel_mute_until; an older one
  // only has "until I turn it back on").
  const MUTE_FOR = [['1h', 'For 1 hour'], ['8h', 'For 8 hours'], ['tomorrow', 'Until tomorrow'], ['week', 'For a week'], ['ever', 'Until I turn it back on']];
  function muteEnd(k) {
    const d = new Date();
    if (k === '1h') return new Date(+d + 3600e3); if (k === '8h') return new Date(+d + 8 * 3600e3); if (k === 'week') return new Date(+d + 7 * 86400e3);
    if (k === 'tomorrow') { const t = new Date(d); t.setDate(t.getDate() + 1); t.setHours(8, 0, 0, 0); return t; }
    return null;
  }
  function untilText(iso) {
    const t = new Date(iso); const today = new Date(); const tm = new Date(today); tm.setDate(tm.getDate() + 1);
    const time = t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return t.toDateString() === today.toDateString() ? time : t.toDateString() === tm.toDateString() ? `tomorrow, ${time}`
      : `${t.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
  }
  function muteChan(c, anchor, at = null) {
    if (muted(c.id)) return setMute(c, false);
    const a = anchor && document.body.contains(anchor) ? anchor : document.getElementById('morebtn') || document.body;
    popMenu(a, `<div class="mh">Mute ${esc(chTitle(c))}</div><p class="mnote mtop">Its messages won't count as unread.</p>
      ${MUTE_FOR.map(([k, l]) => `<button class="mi" id="mute-${k}" role="menuitem">${ic(k === 'ever' ? 'mute' : 'clock')}<span>${l}${k !== 'ever' ? `<small>Until ${esc(untilText(muteEnd(k).toISOString()))}</small>` : ''}</span></button>`).join('')}`,
    (d, close) => { MUTE_FOR.forEach(([k]) => { d.querySelector('#mute-' + k).onclick = () => { close(); const e = muteEnd(k); setMute(c, true, e ? e.toISOString() : null); }; }); }, 'chmenu mutemenu', at);
  }
  async function setMute(c, on, until) {
    const was = S.cprefs[c.id];
    S.cprefs[c.id] = { ...(was || {}), muted: on, until: on ? until || null : null }; afterChanChange(); chatTitle();
    try {
      const timed = await api.muteChannel(c.id, on, on ? until : undefined);
      if (on && until && timed === false) S.cprefs[c.id] = { ...S.cprefs[c.id], until: null };   // an older database: until turned back on
      const u = S.cprefs[c.id].until; afterChanChange();
      tell(on ? `${chTitle(c)} is muted${u ? ` until ${untilText(u)}` : ''}.` : `${chTitle(c)} is unmuted.`, 'ok');
    } catch (err) { if (was) S.cprefs[c.id] = was; else delete S.cprefs[c.id]; afterChanChange(); tell(plainError(err)); }
  }
  // a timed mute ends by itself: redraw when one runs out
  setInterval(() => {
    if (!S.cprefs || !document.getElementById('lkshell')) return;
    const done = Object.entries(S.cprefs).filter(([, p]) => p.muted && p.until && Date.parse(p.until) <= Date.now());
    if (done.length) { done.forEach(([id]) => { S.cprefs[id] = { ...S.cprefs[id], muted: false, until: null }; }); afterChanChange(); chatTitle(); }
  }, 30000);
  async function leaveChan(c, closeBox) {
    const priv = c.kind === 'private';
    if (!(await ask(priv ? `Leave ${c.name}? You won't see it again unless someone adds you back.` : `Leave #${c.name}? It goes from your list. You can join again from Browse channels, at the bottom of your chats.`, { yes: 'Leave', title: 'Leave this channel?' }))) return;
    try {
      if (S.cprefsOff) await api.leave(c.id, S.user.id); else await api.leaveChannel(c.id);
      await loadPrefs(); await loadChans(); if (closeBox) closeBox();
      if (S.ch && S.ch.id === c.id) await toGeneral(); else afterChanChange();
      tell(priv ? `You left ${c.name}.` : `You left #${c.name}. Join again any time from Browse channels.`, 'ok');
    } catch (err) { tell(plainError(err)); }
  }
  async function rejoinChan(id) {
    try { await api.rejoinChannel(id); await loadPrefs(); await loadChans(); openChannel(id); } catch (err) { tell(plainError(err)); }
  }
  // An archived channel is read-only: the box to type in is swapped for a note (and Unarchive, for whoever may).
  // Riyeser Link Chat off (its 30 days over, not paid): every chat is read-only the same way, with how to add it.
  function composerState() {
    const f = document.getElementById('comp'); if (!f) return;
    const c = S.ch; const off = linkOff(); const ro = !!(c && c.archived) || off; f.hidden = ro;
    let bar = document.getElementById('archbar');
    if (!ro) { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement('div'); bar.id = 'archbar'; bar.className = 'lk-archbar'; bar.setAttribute('role', 'status'); f.before(bar); }
    if (off) {
      const ownerP = S.people.find((p) => p.role === 'owner');
      bar.className = 'lk-archbar lk-lock';
      bar.innerHTML = `${ic('lock')}<span><b>Riyeser Link Chat is paused, so chat is read-only.</b> Its 30 free days have ended. You can still read every message; nothing is deleted. ${isOwner() ? `To send messages again, add Riyeser Link Chat to your plan (${usd(PRICE_LINK)} a month, ${PRICE.users_included} people included).` : `To send messages again, ask the owner${ownerP && ownerP.user_id !== S.user.id ? ` (${esc(ownerP.display_name)})` : ''} to add Riyeser Link Chat on the Riyeser home page: <b>Add to my plan</b>.`}</span>${isOwner() ? '<button class="btn sm p" id="addlink">Add Riyeser Link Chat</button>' : ''}`;
      const a = bar.querySelector('#addlink'); if (a) a.onclick = () => addToPlan({ add: ['calls'], buy: true });
      return;
    }
    bar.className = 'lk-archbar';
    const man = canManage(c) && !S.cprefsOff;
    bar.innerHTML = `${ic('archive')}<span><b>This channel is archived.</b> It's read-only: the messages are kept, but no one can post here.${man ? '' : ' Whoever made it, or an owner or admin, can bring it back.'}</span>${man ? '<button class="btn sm p" id="unarch">Unarchive</button>' : ''}`;
    const u = bar.querySelector('#unarch'); if (u) u.onclick = () => (c.created_by !== S.user.id && needs2step() ? security() : archiveChan(c, false));
  }

  // ---- details (ⓘ): a side sheet, only when asked for. A person: status, extension, Call. A channel: members, files, settings.
  function showRight() {
    if (!S.ch) return; S.details = true; if (!narrow()) UI.set('details', true);
    if (narrow()) { renderRight(); go('right'); } else { renderRight(); paneClasses(); renderHead(); }
  }
  function closeDetails() { S.details = false; if (!narrow()) UI.set('details', false); if (S.pane === 'right') S.pane = 'main'; paneClasses(); if (narrow()) Hist.move('main'); renderHead(); }
  function renderRight() {
    const el = document.getElementById('lkright'); if (!el) return;
    const c = S.ch; let body = '';
    if (!c) body = '<p class="lk-none">Open a chat to see its details.</p>';
    else {
      const o = otherIn(c); const q = (S.pq || '').toLowerCase();
      const files = S.msgs.filter((m) => m.files && m.files.length && !m.deleted).flatMap((m) => m.files.map((f, i) => ({ ...f, m: m.id, i }))).slice(-8).reverse();
      const ppl = (c.kind === 'channel' ? S.people.map((p) => p.user_id) : c.people).map((u) => personOf(u)).filter(Boolean)
        .sort((a, b) => (b.user_id === S.user.id) - (a.user_id === S.user.id) || a.display_name.localeCompare(b.display_name))
        .filter((p) => !q || p.display_name.toLowerCase().includes(q) || String(p.extension || '').startsWith(q));
      const pinned = S.pinned.includes(c.id); const mu = muted(c.id);
      body = `<div class="lk-info">${c.kind === 'dm' ? `<div class="lk-icard"><span class="lk-av big">${av(o, nameOf(o), 'big')}${Presence.dot(o)}</span><b>${esc(nameOf(o))}</b><small>${esc(Presence.text(o))}${extOf(o) ? ` · Ext. ${extOf(o)}` : ''}</small>
            ${Presence.note(o) ? `<small class="lk-inote">“${esc(Presence.note(o))}”</small>` : ''}
            ${canCall() ? `<div class="row2"><button class="btn sm lk-greenb" data-callp="${o}">${ic('phone')} Call</button><button class="btn sm" data-vidp="${o}">${ic('video')} Video</button></div>` : ''}</div>`
          : `<div class="lk-icard"><span class="lk-chic big">${c.kind === 'private' ? ic('lock') : ic('hash')}</span><b>${esc(c.name)}</b><small>${esc(c.topic || (c.kind === 'private' ? 'Private chat' : 'Everyone in the team'))}</small></div>`}
          <div class="lk-iacts"><button class="btn sm" id="ipin">${ic('pin')} ${pinned ? 'Unpin' : 'Pin'}</button>${S.cprefsOff ? '' : `<button class="btn sm" id="imute">${ic('mute')} ${mu ? 'Unmute' : 'Mute'}</button>`}
            ${c.kind !== 'dm' ? `<button class="btn sm" id="iset" aria-haspopup="menu" aria-label="Channel settings: rename, topic, members, archive" title="Channel settings">${ic('cog')} Settings</button>` : ''}</div>
          ${c.kind !== 'dm' ? `<h4>${c.kind === 'private' ? 'Who\'s in it' : 'Members'} · ${c.kind === 'channel' ? S.people.length : c.people.length}</h4>
            <div class="lk-psearch">${ic('search')}<input id="psearch" placeholder="Search people" aria-label="Search people" value="${esc(S.pq || '')}"></div>
            <div class="lk-people" id="plist">${ppl.map((p) => personRow(p)).join('') || '<p class="lk-none">No one matches.</p>'}</div>${c.kind === 'private' ? '<button class="btn sm" id="ippl">Change who\'s in it</button>' : ''}` : ''}
          <h4>Files</h4>${files.length ? `<div class="lk-mini">${files.map((f) => `<button class="mi" data-ifile="${f.m}:${f.i}"><span class="lk-chic sm">${ic('file')}</span><span>${esc(f.name)}<small>${esc(sizeText(Number(f.size) || 0))}</small></span>${ic('dl')}</button>`).join('')}</div>` : '<p class="muted small">Files shared here show up here.</p>'}</div>`;
    }
    if (c && isAdmin() && S.storeInfo) body = body.replace(/<\/div>$/, filesUse(S.storeInfo) + '</div>');
    el.innerHTML = `<div class="lk-rhead"><button class="back" aria-label="Back">${ic('back')}</button><h3>Details</h3>
      <button class="lk-ib lk-rclose" id="rclose" aria-label="Close details" title="Close">${ic('x')}</button></div><div class="lk-rbody">${body}</div>`;
    el.querySelector('.back').onclick = closeDetails; el.querySelector('#rclose').onclick = closeDetails;
    el.querySelectorAll('[data-callp]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); Calls.start({ user: b.dataset.callp }); });
    el.querySelectorAll('[data-vidp]').forEach((b) => b.onclick = () => Calls.start({ user: b.dataset.vidp, video: true }));
    el.querySelectorAll('.lk-person[data-person]').forEach((r) => { if (r.dataset.person !== S.user.id) { r.classList.add('clk'); r.onclick = () => openDm(r.dataset.person);
      const pn = r.querySelector('.lk-pn'); if (pn) { pn.tabIndex = 0; pn.setAttribute('role', 'button'); pn.setAttribute('aria-label', `Message ${nameOf(r.dataset.person)}`);
        pn.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDm(r.dataset.person); } }; } } });   // M21
    const ps = el.querySelector('#psearch'); if (ps) ps.oninput = () => { S.pq = ps.value; const pos = ps.selectionStart; renderRight(); const n = document.getElementById('psearch'); n.focus(); n.setSelectionRange(pos, pos); };
    const on = (id, fn) => { const b = el.querySelector(id); if (b) b.onclick = fn; };
    on('#ipin', () => togglePin(S.ch.id)); on('#imute', (e) => muteChan(S.ch, e.currentTarget)); on('#ippl', () => peopleOf()); on('#iset', (e) => chanMenu(e.currentTarget, S.ch));
    el.querySelectorAll('[data-ifile]').forEach((b) => b.onclick = () => { const [mid, i] = b.dataset.ifile.split(':'); const m = S.msgs.find((x) => String(x.id) === mid); if (m) download(m.files[Number(i)]); });
    if (c && isAdmin() && S.storeInfo === undefined && S.details) { S.storeInfo = null; api.storage(S.team.id).then((x) => { S.storeInfo = x || false; if (S.details) renderRight(); }).catch(() => { S.storeInfo = false; }); }
  }
  // Admins: how much file storage the business uses, in the Info panel. No prices here.
  function filesUse(st) {
    if (!st || st.limit == null) return '';
    const warn = Number(st.pct) >= 80;
    return `<div class="lk-files-use${warn ? ' warn' : ''}" id="ifiles"><b>Files: ${usedText(Number(st.used) || 0)} of ${gbText(Number(st.limit))}</b>
      <div class="sbar"><i style="width:${Math.min(100, Number(st.pct) || 0)}%"></i></div>${warn ? `<small>${esc(NEAR_FULL)}</small>` : ''}</div>`;
  }
  // the keypad (Quick dial in the right panel, and the Calls view)
  function dialHtml(p) {
    const sub = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ', 0: '+' };
    return `<input class="lk-dn" id="${p}n" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="Extension" aria-label="Extension to call" value="${esc(S.dial[p] || '')}">
      <div class="lk-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '*', 0, '#'].map((k) => `<button type="button" data-${p}k="${k}">${k}<small>${sub[k] || ''}</small></button>`).join('')}</div>
      <div class="lk-dw" id="${p}w" aria-live="polite"></div>
      <div class="lk-dcall"><button type="button" class="lk-green" id="${p}call" aria-label="Call">${ic('phone')}</button><button type="button" class="lk-vbtn" id="${p}vid" aria-label="Video call">${ic('video')}</button></div>`;
  }
  // M9: your own number says so
  const noOne = (v) => { const me = S.people.find((q) => q.user_id === S.user.id); return me && me.extension && Number(String(v).trim()) === me.extension ? 'That\'s your own extension' : 'No one on that number'; };
  function findDial(v) {
    const x = Number(String(v).trim()); if (!x) return null;
    const p = S.people.find((q) => q.extension === x && q.user_id !== S.user.id); if (p) return { user: p.user_id, label: p.display_name };
    const g = groups().find((q) => Number(q.extension) === x); return g ? { group: g.id, label: `${g.name} · ${groupWho(g, 2)}` } : null;
  }
  function wireDial(root, p) {
    const n = root.querySelector(`#${p}n`); if (!n) return; const w = root.querySelector(`#${p}w`);
    const show = () => { S.dial[p] = n.value; const t = findDial(n.value); w.textContent = n.value ? (t ? `${t.label}${t.user ? ' · ' + Presence.text(t.user) : ''}` : noOne(n.value)) : ''; };
    if (n.value) show();
    n.oninput = () => { n.value = n.value.replace(/[^0-9*#]/g, '').slice(0, 4); show(); };
    root.querySelectorAll(`[data-${p}k]`).forEach((k) => k.onclick = () => { n.value = (n.value + k.getAttribute(`data-${p}k`)).slice(0, 4); show(); });
    n.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); root.querySelector(`#${p}call`).click(); } if (e.key === 'Backspace' && !n.value) e.preventDefault(); };
    const go2 = (video) => { const t = findDial(n.value); if (!t) { show(); n.focus(); return; } if (video && !t.user) { w.textContent = 'Video calls are for one person at a time.'; return; } Calls.start({ ...t, video }); n.value = ''; show(); };
    root.querySelector(`#${p}call`).onclick = () => go2(false); root.querySelector(`#${p}vid`).onclick = () => go2(true);
  }

  function renderMsgs(toBottom) {
    const el = document.getElementById('msgs'); if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    el.innerHTML = msgsHtml();
    if (toBottom || near) el.scrollTop = el.scrollHeight;
    el.querySelectorAll('[data-act]').forEach((b) => b.onclick = async (e) => {
      e.stopPropagation(); const id = b.closest('.msg').dataset.id;
      if (b.dataset.act === 'react') return popMenu(b, `<div class="rxpick">${REACTIONS.map((x) => `<button class="mi" data-rxp="${x}" aria-label="React ${x}">${x}</button>`).join('')}</div>`,
        (d, close) => d.querySelectorAll('[data-rxp]').forEach((x) => x.onclick = () => { close(); react(id, x.dataset.rxp); }), 'rxmenu');
      if (b.dataset.act === 'del') { if (!(await ask('Delete this message?', { yes: 'Delete', danger: true }))) return; await api.remove(id); const m = S.msgs.find((x) => x.id === id); if (m) { m.deleted = true; } renderMsgs(); }
      else { S.editing = id; renderMsgs(); const ta = el.querySelector(`[data-edit="${id}"] textarea`); ta && ta.focus(); }
    });
    el.querySelectorAll('[data-rx]').forEach((b) => b.onclick = () => react(b.closest('.msg').dataset.id, b.dataset.rx));
    el.querySelectorAll('[data-file]').forEach((b) => b.onclick = () => { const m = S.msgs.find((x) => String(x.id) === b.closest('.msg').dataset.id); if (m) download(m.files[Number(b.dataset.file)]); });
    el.querySelectorAll('.msg').forEach((m) => m.addEventListener('click', (e) => { if (matchMedia('(hover: none)').matches && !e.target.closest('button, a, form')) { el.querySelectorAll('.msg.sel').forEach((x) => x !== m && x.classList.remove('sel')); m.classList.toggle('sel'); } }));
    el.querySelectorAll('[data-edit]').forEach((f) => {
      const ta = f.querySelector('textarea');
      const save = async () => { const v = ta.value.trim(); const m = S.msgs.find((x) => x.id === f.dataset.edit);
        if (v.length > MSG_MAX) return tell(`That's ${v.length.toLocaleString('en')} characters: a message can be up to ${MSG_MAX.toLocaleString('en')}.`);
        if (v && m && v !== m.body) { await api.edit(m.id, v); m.body = v; m.edited_at = new Date().toISOString(); } S.editing = null; renderMsgs(); };
      f.onsubmit = (e) => { e.preventDefault(); save(); };
      ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === 'Escape') { S.editing = null; renderMsgs(); } };
    });
  }
  async function download(f) {
    if (!f) return;
    if (isProgram(f.name) && !(await ask(`${f.name} is a program. Only open it if you trust the sender and were expecting it.`, { yes: 'Download anyway', title: '⚠ This is a program' }))) return;
    try { const url = await api.fileUrl(f.path, f.name); const a = document.createElement('a'); a.href = url; a.download = f.name; a.rel = 'noopener'; a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove(); }
    catch (err) { tell('That file couldn\'t be opened: ' + plainError(err)); }
  }
  const safeName = (n) => (String(n || 'file').normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '_').replace(/^\.+/, '').slice(-100) || 'file');
  function wireComposer() {
    const f = document.getElementById('comp'); const t = document.getElementById('txt'); const b = document.getElementById('send');
    const cnt = document.getElementById('cnt');
    const grow = () => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 160) + 'px'; b.disabled = !t.value.trim() || !S.ch;
      // S9: a counter near the limit; over it, Send offers to send the text as a file
      const n = t.value.trim().length; cnt.hidden = n < MSG_MAX - 500; cnt.classList.toggle('over', n > MSG_MAX);
      cnt.textContent = n > MSG_MAX ? `${n.toLocaleString('en')} / ${MSG_MAX.toLocaleString('en')} characters: too long for one message. Send it as a text file.` : `${n.toLocaleString('en')} / ${MSG_MAX.toLocaleString('en')}`; };
    t.oninput = grow;
    t.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } };
    f.onsubmit = async (e) => {
      e.preventDefault(); const body = t.value.trim(); if (!body || !S.ch) return;
      if (body.length > MSG_MAX) {
        if (!(await ask(`This is ${body.length.toLocaleString('en')} characters, and a message can be up to ${MSG_MAX.toLocaleString('en')}. Send it as a text file instead?`, { yes: 'Send as a .txt file', title: 'Too long for one message' }))) return;
        const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
        t.value = ''; grow();
        await sendFiles([new File([body], `message-${stamp}.txt`, { type: 'text/plain' })]);
        return;
      }
      t.value = ''; grow();
      try { const m = await api.send(S.team.id, S.ch.id, body); if (!S.msgs.find((x) => x.id === m.id)) S.msgs.push(m); S.last[S.ch.id] = m; renderMsgs(true); renderList(); }
      catch (err) { t.value = body; grow(); tell('That message didn\'t send: ' + plainError(err)); }
    };
    document.getElementById('emo').onclick = (e) => popMenu(e.currentTarget, `<div class="emopick">${EMOJI.map((x) => `<button class="mi" data-em="${x}" aria-label="${x}">${x}</button>`).join('')}</div>`, (d, close) => {
      d.querySelectorAll('[data-em]').forEach((x) => x.onclick = () => { const s0 = t.selectionStart ?? t.value.length; t.value = t.value.slice(0, s0) + x.dataset.em + t.value.slice(t.selectionEnd ?? s0); close(); grow(); t.focus(); t.setSelectionRange(s0 + x.dataset.em.length, s0 + x.dataset.em.length); });
    }, 'emomenu');
    const fi = document.getElementById('file');
    document.getElementById('attach').onclick = () => { if (!S.ch) return; fi.value = ''; fi.click(); };
    fi.onchange = () => sendFiles([...fi.files]);
    // drop files onto the conversation
    const main = document.getElementById('main');
    main.ondragover = (e) => { if (S.ch && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); main.classList.add('drop'); } };
    main.ondragleave = () => main.classList.remove('drop');
    main.ondrop = (e) => { main.classList.remove('drop'); if (S.ch && e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); sendFiles([...e.dataTransfer.files]); } };
    if (matchMedia('(min-width: 761px)').matches) t.focus();
  }
  async function sendFiles(list) {
    if (!list.length || !S.ch) return;
    if (list.length > 10) return tell('Send up to 10 files at a time.');
    const big = list.find((x) => x.size > MAX_FILE); if (big) return tell(`${big.name} is over 25 MB. Send a smaller file, or share a link to it instead.`);
    const empty = list.find((x) => !x.size); if (empty) return tell(`${empty.name} is empty.`);
    const box = document.getElementById('upl'); const t = document.getElementById('txt'); const ch = S.ch;
    const total = list.reduce((a, x) => a + x.size, 0);
    const plusOn = !!(S.features && S.features.calls);
    if ((await api.storageFits(S.team.id, total).catch(() => null)) === false) return tell(STORE_FULL(plusOn));
    box.hidden = false; const done = [];
    try {
      for (const x of list) {
        box.innerHTML = `<span class="spin sm"></span> Uploading ${esc(x.name)} (${esc(sizeText(x.size))})…`;
        done.push(await api.upload(S.team.id, ch.id, x, safeName(x.name)));
      }
      const files = done.map((d) => ({ path: d.path, name: d.name, size: d.size, type: d.type }));
      const text = t.value.trim(); const body = text || autoBody(files);
      const m = await api.send(S.team.id, ch.id, body, files); if (text) { t.value = ''; t.oninput(); }
      if (S.ch && S.ch.id === ch.id && !S.msgs.find((y) => y.id === m.id)) S.msgs.push(m); S.last[ch.id] = m; renderMsgs(true); renderList();
      if (isAdmin() && !S.storeWarned) {   // owners and admins: a heads-up once storage passes 80%
        const st = await api.storage(S.team.id).catch(() => null);
        if (st && Number(st.pct) >= 80) { S.storeWarned = true; S.storeInfo = st;
          tell(isOwner() ? `Your business has used ${usedText(Number(st.used))} of its ${gbText(Number(st.limit))} of ${STORE_WHAT} (${Math.round(Number(st.pct))}%). ${STORE_MORE(!!st.plus)}` : NEAR_FULL, 'warn'); }
      }
    } catch (err) {
      const msg = plainError(err);
      if (/row-level|policy|403|Unauthorized/i.test(msg) && (await api.storageFits(S.team.id, total).catch(() => null)) === false) return tell(STORE_FULL(plusOn));
      tell(/bucket|not found|row-level|policy|files/i.test(msg) ? 'Files can\'t be sent here yet. Ask your business\'s owner to finish the Riyeser Link Chat update.' : 'That file didn\'t send: ' + msg);
    } finally { box.hidden = true; box.innerHTML = ''; }
  }

  // ---- New chat: message one person, a few people (a private chat), or make a channel
  function newChat() {
    const others = S.people.filter((p) => p.user_id !== S.user.id);
    modal(`<h3>New chat</h3><p>Choose one person for a direct message, or a few for a private group chat.</p>
      <input class="lk-find" id="ncq" placeholder="Search people…" aria-label="Search people" autocomplete="off">
      <form id="ncf"><div class="pick" id="ncl">${others.map((p) => `<label class="pk" data-n="${esc(p.display_name.toLowerCase())}"><input type="checkbox" name="p" value="${p.user_id}"><span class="lk-av">${av(p.user_id, p.display_name)}${Presence.dot(p.user_id)}</span><span>${esc(p.display_name)}<small class="lk-pst">${esc(Presence.text(p.user_id))}</small></span>${CALLS_ON && p.extension ? `<small>Ext. ${p.extension}</small>` : ''}</label>`).join('') || '<p class="muted" style="padding:8px">Invite your team first.</p>'}</div>
      <label class="f" id="ncname" hidden><span>Name for the group chat</span><input name="name" maxlength="40" placeholder="e.g. hill-rd-site"></label>
      <div class="mfoot"><button type="button" class="btn" id="ncch" style="margin-right:auto">${ic('hash')} New channel instead</button><button type="button" class="btn" id="cl">Cancel</button><button class="btn p" id="ncgo" disabled>Start chat</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close; d.querySelector('#ncch').onclick = () => { close(); addChannel(); };
      const q = d.querySelector('#ncq'); q.focus();
      q.oninput = () => { const v = q.value.trim().toLowerCase(); d.querySelectorAll('#ncl .pk').forEach((x) => { x.hidden = !!v && !x.dataset.n.includes(v); }); };
      const upd = () => { const n = ticked(d).length; d.querySelector('#ncgo').disabled = !n; d.querySelector('#ncname').hidden = n < 2; d.querySelector('#ncgo').textContent = n > 1 ? `Start group chat (${n + 1})` : 'Start chat'; };
      d.querySelectorAll('input[name=p]').forEach((x) => x.onchange = upd);
      d.querySelector('#ncf').onsubmit = async (e) => {
        e.preventDefault(); const who = ticked(d); if (!who.length) return;
        try {
          if (who.length === 1) { close(); return openDm(who[0]); }
          const raw = String(new FormData(e.target).get('name') || '').trim() || who.map((u) => nameOf(u).split(' ')[0]).join('-');
          const name = raw.toLowerCase().replace(/^#/, '').replace(/\s+/g, '-').replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'group-chat';
          const id = await api.createPrivate(S.team.id, name, '', who); await loadChans(); close(); openChannel(id);
        } catch (err) { tell(plainError(err)); }
      };
    });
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
    const link = () => `${location.origin}/link/?join=${S.team.company_code || S.team.invite_code}`;
    const admin = S.team.role === 'owner' || S.team.role === 'admin';
    modal(`<h3>Invite people to ${esc(S.team.name)}</h3><p>Send them this link, or the Company ID <b>${esc(S.team.company_code || '')}</b>. They create a free account and ask to join, then you approve them under 👋 Requests.</p>
      <div class="copyrow"><input id="il" readonly value="${esc(link())}"><button class="btn p" id="cp">Copy</button></div>
      <p style="margin:14px 0 0">Or give them the code: <span class="code" id="ic">${esc(S.team.invite_code)}</span></p>
      ${S.branches.length ? `<p style="margin:16px 0 6px"><b>Joining a branch?</b> Use its code instead: they're put in that branch and given the next extension.</p>
      <div class="brcodes">${S.branches.map((b) => `<div><span>${esc(b.name)}${CALLS_ON && b.extension ? ` · ${b.extension}` : ''}</span><span class="code sm">${esc(b.code || '')}</span></div>`).join('')}</div>` : ''}
      <div class="mfoot">${admin ? '<button class="btn" id="nc" title="The old link stops working">New code</button>' : ''}<button class="btn" id="cl">Done</button></div>`, (d, close) => {
      d.querySelector('#cp').onclick = async () => { try { await navigator.clipboard.writeText(link()); d.querySelector('#cp').textContent = 'Copied'; } catch { d.querySelector('#il').select(); } };
      d.querySelector('#cl').onclick = close;
      const nc = d.querySelector('#nc'); if (nc) nc.onclick = async () => {
        if (!(await ask('Make a new code? The old invite link will stop working.'))) return;
        S.team.invite_code = await api.newInvite(S.team.id); d.querySelector('#il').value = link(); d.querySelector('#ic').textContent = S.team.invite_code; };
    });
  }
  const tickList = (chosen, locked = []) => `<div class="pick">${S.people.map((p) => `<label class="pk"><input type="checkbox" name="p" value="${p.user_id}"${chosen.includes(p.user_id) ? ' checked' : ''}${locked.includes(p.user_id) ? ' disabled' : ''}>${av(p.user_id, p.display_name)}<span>${esc(p.display_name)}${p.user_id === S.user.id && p.display_name !== 'You' ? ' (you)' : ''}</span>${p.role !== 'member' ? `<small>${esc(p.role)}</small>` : ''}</label>`).join('')}</div>`;
  const ticked = (d) => [...d.querySelectorAll('input[name=p]:checked')].map((x) => x.value);

  function addChannel() {
    modal(`<h3>Add a chat</h3><p>For a topic, a job or a group of people.</p>
      <form id="nf"><label class="f"><span>Name</span><input name="name" required maxlength="40" placeholder="e.g. sales, executives, hill-rd-site"></label>
      <label class="f"><span>What it's for (optional)</span><input name="topic" maxlength="200"></label>
      <div class="f"><span>Who can see it?</span>
        <label class="opt"><input type="radio" name="who" value="some" checked> <b>🔒 Only people I choose</b><small>Private: it doesn't even show up for anyone else</small></label>
        <label class="opt"><input type="radio" name="who" value="all"> <b>Everyone in the team</b><small>Everyone sees it, including people who join later</small></label></div>
      <div id="pickwrap"><span class="pkh">Choose who's in it</span>${tickList([S.user.id], [S.user.id])}</div>
      <div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">Add</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      d.querySelectorAll('input[name=who]').forEach((r) => r.onchange = () => { d.querySelector('#pickwrap').hidden = d.querySelector('input[name=who]:checked').value !== 'some'; });
      d.querySelector('#nf').onsubmit = async (e) => {
        e.preventDefault(); const f = new FormData(e.target);
        const name = String(f.get('name')).trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-').replace(/[^a-z0-9_-]/g, '').slice(0, 40);
        if (!name) return;
        const topic = String(f.get('topic') || '').trim();
        try {
          const id = f.get('who') === 'some'
            ? await api.createPrivate(S.team.id, name, topic, ticked(d).filter((x) => x !== S.user.id))
            : await api.createChannel(S.team.id, S.user.id, name, topic);
          await loadChans(); close(); openChannel(id);
        } catch (err) { tell(plainError(err)); }
      };
    });
  }

  // Who's in a private chat. Whoever made it, or a team owner/admin, can change it; anyone in it can leave.
  function peopleOf(c = S.ch) {
    if (!c || c.kind !== 'private') return;
    const manage = c.created_by === S.user.id || S.team.role === 'owner' || S.team.role === 'admin';
    modal(`<h3>🔒 ${esc(c.name)}</h3><p>${manage ? 'Tick who should be in this private chat. Only they can see it.' : 'Only these people can see this private chat.'}</p>
      ${manage ? tickList(c.people) : `<div class="pick">${c.people.map((u) => `<div class="pk">${av(u, nameOf(u))}<span>${esc(nameOf(u))}${u === S.user.id ? ' (you)' : ''}</span></div>`).join('')}</div>`}
      <div class="mfoot"><button class="btn" id="lv" style="margin-right:auto;color:#b91c1c">Leave this chat</button><button class="btn" id="cl">${manage ? 'Cancel' : 'Done'}</button>${manage ? '<button class="btn p" id="sv">Save</button>' : ''}</div>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      d.querySelector('#lv').onclick = () => leaveChan(c, close);
      const sv = d.querySelector('#sv'); if (sv) sv.onclick = async () => {
        const now = ticked(d); if (!now.length) { tell('Keep at least one person in the chat.'); return; }
        const add = now.filter((u) => !c.people.includes(u)); const remove = c.people.filter((u) => !now.includes(u));
        try { await api.setPeople(c.id, add, remove); await loadChans(); close();
          const open = S.ch && S.ch.id === c.id; const still = S.allChans.find((x) => x.id === c.id);
          if (open && !still) toGeneral(); else afterChanChange(); }
        catch (err) { tell(plainError(err)); }
      };
    });
  }


  // ================================================================== calls (part of Riyeser Link Chat)
  // Calls go directly between the two devices (WebRTC). The online service only carries the ringing and set-up.
  // Calling a ring group (a branch's number or a group's own) rings only the people chosen for it (Management › Ring
  // groups): all at once, in order, or rotating; the first to answer takes the call. 30 seconds with no answer is a missed call.
  // With Riyeser Link Chat off (its 30 days over, not paid), calls are paused like chat.
  function upsell() {
    modal(`<h3>📞 Riyeser Link Chat is paused</h3><p>Calls, desk phones and sending messages are paused because Riyeser Link Chat's 30 free days have ended. Nothing is deleted: everyone can still read every chat.</p>
      ${isOwner() ? `<p>To carry on, add <b>Riyeser Link Chat</b> to your plan: <b>Business Suite</b>: ${usd(PRICE_LINK)} a month per business for Riyeser Link Chat, Accounting Plus, Bookings, Payroll and POS (${PRICE.users_included} users included, then ${usd(PRICE_EXTRA_USER)} a month each), with ${STORAGE_GB.link} GB of ${STORE_WHAT} and no call charges.</p>` : '<p>Ask the owner to add Riyeser Link Chat on the Riyeser home page (<b>Add to my plan</b>).</p>'}
      <div class="mfoot"><button class="btn" id="cl">Not now</button>${isOwner() ? '<button class="btn p" id="upadd">Add Riyeser Link Chat</button>' : ''}</div>`, (d, close) => { d.querySelector('#cl').onclick = close; const a = d.querySelector('#upadd'); if (a) a.onclick = () => { close(); addToPlan({ add: ['calls'], buy: true }); }; });
  }

  function dialPad() {
    modal(`<h3>Dial an extension</h3><p>A person's number rings them; a ring group's number (like 200) rings the people chosen for it.</p>
      <form id="dpf"><input id="dpn" class="dpn" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" aria-label="Extension">
      <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map((k) => k === '' ? '<span></span>' : `<button type="button" data-k="${k}">${k}</button>`).join('')}</div>
      <div class="dpwho" id="dpw"></div>
      <div class="mfoot"><button type="button" class="btn" id="cl">Close</button><button class="btn p">📞 Call</button></div></form>`, (d, close) => {
      const n = d.querySelector('#dpn'); const who = d.querySelector('#dpw');
      const find = (v) => { const x = Number(v); const p = S.people.find((q) => q.extension === x && q.user_id !== S.user.id); if (p) return { user: p.user_id, label: p.display_name };
        const g = groups().find((q) => Number(q.extension) === x); return g ? { group: g.id, label: `${g.name} · ${groupWho(g, 2)}` } : null; };
      const show = () => { const t = find(n.value); who.textContent = n.value ? (t ? t.label : noOne(n.value)) : ''; };
      n.oninput = show; n.focus();
      d.querySelectorAll('[data-k]').forEach((k) => k.onclick = () => { n.value = k.dataset.k === '⌫' ? n.value.slice(0, -1) : (n.value + k.dataset.k).slice(0, 4); show(); });
      d.querySelector('#cl').onclick = close;
      d.querySelector('#dpf').onsubmit = (e) => { e.preventDefault(); const t = find(n.value); if (!t) { show(); return; } close(); Calls.start(t); };
    });
  }

  // ================================================================== Ring groups (Management › Phones & calls)
  // Owners and admins (two-step sign-in, Management unlocked) choose who answers each number: a branch's own number and
  // any group with its own number (Sales 300, Reception 301). Only those chosen ring, never everyone in a branch by
  // itself: all at once, in order (drag to change it), or rotating; and what happens if nobody answers. Riyeser Link Chat
  // Office follows the same groups for the desk phones. The database checks every change (ring_group_save).
  const RG_STRATS = [['all', 'Ring all at once', 'Everyone chosen rings together. The first to answer takes the call.'],
    ['order', 'Ring in order', 'One at a time, top to bottom. Drag the list to change the order.'],
    ['rotate', 'Rotate', 'One at a time, starting with the next person on each call, so calls are shared out.']];
  function openRingGroups(from) {
    if (!isAdmin()) return;
    S.rg = { sel: null, draft: null, q: '', phones: S.rg ? S.rg.phones : null, msg: '', back: from || S.nav || 'manage' };
    const first = groupsToCheck()[0]; if (first && from !== 'list') rgSelect(first.id);
    setNav('rings');
  }
  const rgKey = (m) => (m.user_id ? 'u:' + m.user_id : 'p:' + m.phone_ext);
  function rgSelect(id) {
    const g = id === 'new' ? null : (S.groups || []).find((x) => x.id === id); if (id !== 'new' && !g) return;
    const used = new Set([...S.people.map((p) => p.extension), ...(S.groups || []).map((x) => x.extension), ...(S.branches || []).map((b) => b.extension)].filter(Boolean).map(Number));
    const free = [300, 400, 500, 600, 700, 800, ...Array.from({ length: 800 }, (_, i) => 100 + i)].find((n) => !used.has(n));
    S.rg.sel = id; S.rg.err = ''; S.rg.msg = '';
    S.rg.draft = g ? { ...g, members: g.members.map((m) => ({ ...m })) }
      : { id: null, branch_id: null, name: '', extension: free || '', strategy: 'all', ring_seconds: 15, timeout_seconds: 30, fallback: 'missed', fallback_group: null, fallback_user: null, members: [] };
  }
  function rgPhones() {   // shared desk phones: extensions on Riyeser Link Office that aren't a person in Riyeser Link Chat (Reception 150)
    const mine = new Set(S.people.map((p) => String(p.extension)));
    const fromGroups = (S.groups || []).flatMap((g) => g.members.filter((m) => m.phone_ext).map((m) => ({ ext: String(m.phone_ext), name: m.name })));
    const all = [...(S.rg.phones || []), ...fromGroups].filter((p) => !mine.has(p.ext));
    return all.filter((p, i) => all.findIndex((q) => q.ext === p.ext) === i).sort((a, b) => a.ext.localeCompare(b.ext));
  }
  function rgClash(n, selfId) {
    const x = Number(n);
    const p = S.people.find((q) => Number(q.extension) === x); if (p) return p.user_id === S.user.id ? `${x} is your extension.` : `${x} is ${p.display_name}'s extension.`;
    const g = (S.groups || []).find((q) => Number(q.extension) === x && q.id !== selfId); if (g) return `${x} is already ${g.name}'s number.`;
    const b = (S.branches || []).find((q) => Number(q.extension) === x && !(S.groups || []).some((q2) => q2.id === selfId && q2.branch_id === q.id)); if (b) return `${x} is ${b.name}'s number.`;
    const ph = rgPhones().find((q) => Number(q.ext) === x); if (ph) return `${x} is the ${ph.name} desk phone.`;
    return '';
  }
  function rgExtMsg(d) {
    if (d.branch_id) return '';
    const v = String(d.extension || '');
    if (!v) return 'Choose a 3-digit number, 100 to 899.';
    if (!/^[0-9]{3}$/.test(v) || +v < 100 || +v > 899) return 'Group numbers are 3 digits, 100 to 899, so desk phones can dial them too.';
    return rgClash(v, d.id);
  }
  function ringsHtml() {
    if (!isAdmin()) return '';
    if ((needs2step() && !S.mfaOn) || !Mgmt.open()) return manageHtml();
    if (!S.rg) S.rg = { sel: null, draft: null, q: '', phones: null, msg: '', back: 'manage' };
    if (!Array.isArray(S.groups)) return card('', `<div id="rgoff"><p><b>Ring groups are on their way.</b> Riyeser is finishing an update so you can choose who answers each branch number. Until then, a branch's number rings everyone in the branch.</p><p class="muted small">If you look after the Riyeser database yourself: run the latest <code>team-chat.sql</code> in the Supabase SQL Editor.</p></div>`);
    const gs = S.groups; const sel = S.rg.sel; const check = groupsToCheck();
    const row = (g) => `<button class="rg-row${sel === g.id ? ' on' : ''}" data-rg="${esc(g.id)}" aria-current="${sel === g.id}"><span class="lk-chic sm">${ic(g.branch_id ? 'branch' : 'users')}</span>
      <span class="rg-rt"><b>${esc(g.name)}</b><small${g.members.length ? '' : ' class="lk-none"'}>${esc(groupWho(g))}</small></span>
      ${g.needs_review ? '<span class="lk-pill rg-chk">Check</span>' : ''}<span class="lk-ext">${g.extension ? `Ext. ${g.extension}` : ''}</span></button>`;
    return `<p class="lk-sub">Who answers each number. A branch's number rings only the people and desk phones you choose here, not everyone in the branch.</p>
      ${check.length ? `<div class="rg-notice" id="rgnotice" role="status">${ic('info')}<span><b>Choose who answers each branch number</b>Riyeser Link Chat now rings only the people you choose. For now, ${check.length === 1 ? `${esc(check[0].name)}'s number rings` : 'each branch\'s number rings'} the people who were in ${check.length === 1 ? 'that branch' : 'the branch'}. Check ${check.length === 1 ? 'it' : 'each one'}, or keep ${check.length === 1 ? 'it' : 'them'} as ${check.length === 1 ? 'it is' : 'they are'}.</span>
        <span class="rg-nbtns"><button class="btn sm" id="rgkeep">Keep as they are</button></span></div>` : ''}
      ${S.rg.msg ? `<div class="rg-ok" id="rgok" role="status">${S.rg.msg}</div>` : ''}
      <div class="rg-wrap${sel ? ' rg-editing' : ''}">
        <section class="lk-card rg-list" aria-label="Ring groups"><div class="rg-lh"><h3>${ic('branch')} Numbers</h3><button class="btn sm" id="rgnew">${ic('plus')} New group</button></div>
          <div class="rg-rows">${gs.map(row).join('') || '<p class="muted">No numbers yet. Add a branch, or a group with its own number.</p>'}</div>
          <p class="muted small rg-lnote">A branch's number comes with the branch (Branches &amp; extensions). New groups get their own number, like Sales 300.</p></section>
        <section class="lk-card rg-ed" id="rged" aria-label="Edit ring group">${sel && S.rg.draft ? rgEditorHtml(S.rg.draft) : `<div class="rg-empty">${ic('branch')}<b>Choose a number to change who answers it</b><span>Or make a new group with its own number, like Sales or Reception.</span></div>`}</section>
      </div>`;
  }
  function rgChosenHtml(d) {
    if (!d.members.length) return `<li class="rg-none">Nobody chosen yet — calls to ${d.extension ? esc(String(d.extension)) : 'this number'} go to ${esc(d.fallback === 'group' || d.fallback === 'person' ? fallbackText(d) : 'missed calls')}. Tick people or desk phones below.</li>`;
    return d.members.map((m, i) => { const k = rgKey(m); const nm = m.user_id ? nameOf(m.user_id) : m.name || `Desk phone ${m.phone_ext}`;
      const ext = m.user_id ? extOf(m.user_id) : m.phone_ext; const quiet = m.user_id && Presence.quiet(m.user_id);
      return `<li class="rg-m" draggable="true" data-k="${esc(k)}"><span class="rg-grip" aria-hidden="true" title="Drag to change the order">⋮⋮</span><span class="rg-n" aria-hidden="true">${i + 1}</span>
        ${m.user_id ? av(m.user_id, nm) : `<span class="lk-chic sm">${ic('desk')}</span>`}
        <span class="rg-mt"><b>${esc(nm)}</b><small>${[ext ? `Ext. ${esc(String(ext))}` : '', m.user_id ? '' : 'shared desk phone', quiet ? `skipped while ${esc(Presence.text(m.user_id))}` : ''].filter(Boolean).join(' · ')}</small></span>
        <span class="rg-mb"><button type="button" class="lk-ib" data-up="${esc(k)}" aria-label="Move ${esc(nm)} up"${i ? '' : ' disabled'}>↑</button><button type="button" class="lk-ib" data-down="${esc(k)}" aria-label="Move ${esc(nm)} down"${i < d.members.length - 1 ? '' : ' disabled'}>↓</button>
        <button type="button" class="lk-ib" data-rm="${esc(k)}" aria-label="Take ${esc(nm)} out">${ic('x')}</button></span></li>`; }).join('');
  }
  function rgPicksHtml(d) {
    const q = S.rg.q.trim().toLowerCase(); const chosen = new Set(d.members.map(rgKey));
    const hit = (t) => !q || t.toLowerCase().includes(q);
    const ppl = S.people.filter((p) => hit(`${p.display_name} ${p.extension || ''}`));
    const phs = rgPhones().filter((p) => hit(`${p.name} ${p.ext} desk phone`));
    const pick = (k, label, sub, pic) => `<label class="pk rg-pk"><input type="checkbox" data-pick="${esc(k)}"${chosen.has(k) ? ' checked' : ''}>${pic}<span>${label}<small>${sub}</small></span></label>`;
    return `${ppl.length ? `<span class="rg-ph">People</span>${ppl.map((p) => pick('u:' + p.user_id, esc(p.display_name) + (p.user_id === S.user.id ? ' <small class="rg-you">(You)</small>' : ''), `${p.extension ? `Ext. ${p.extension} · ` : ''}${esc(Presence.text(p.user_id))}`, av(p.user_id, p.display_name))).join('')}` : ''}
      ${phs.length ? `<span class="rg-ph">Shared desk phones</span>${phs.map((p) => pick('p:' + p.ext, esc(p.name), `Ext. ${esc(p.ext)} · on Riyeser Link Office`, `<span class="lk-chic sm">${ic('desk')}</span>`)).join('')}` : ''}
      ${!ppl.length && !phs.length ? `<p class="muted small rg-nores">Nobody matches "${esc(S.rg.q)}".</p>` : ''}
      ${S.rg.phones === null ? '' : !rgPhones().length ? '<p class="muted small rg-nores">Shared desk phones (like Reception) show here once they\'re added on Riyeser Link Office.</p>' : ''}`;
  }
  function rgHint(d) {   // in the branch but not chosen (a reminder only: choosing is up to you)
    if (!d.branch_id) return '';
    const b = (S.branches || []).find((x) => x.id === d.branch_id); if (!b) return '';
    const left = b.people.filter((u) => !d.members.some((m) => m.user_id === u));
    return left.length ? `In ${esc(b.name)} but not chosen: ${left.map((u) => esc(nameOf(u))).join(', ')}. They won't ring for ${esc(String(d.extension || 'this number'))}.` : '';
  }
  function rgEditorHtml(d) {
    const isNew = !d.id; const branch = !!d.branch_id; const others = (S.groups || []).filter((g) => g.id !== d.id);
    const opt = (v, l, cur, dis) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}${dis ? ' disabled' : ''}>${l}</option>`;
    return `<form id="rgf" novalidate><div class="rg-eh"><button type="button" class="lk-ib rg-back" id="rgback" aria-label="All ring groups" title="All ring groups">${ic('back')}</button>
        <h3>${isNew ? 'New ring group' : esc(d.name)}</h3>${branch ? '<span class="lk-pill">Branch number</span>' : ''}${!isNew && d.extension ? `<span class="lk-ext">Ext. ${d.extension}</span>` : ''}</div>
      ${branch ? `<p class="muted small rg-bnote">${esc(d.name)}'s own number. Its name and number come with the branch (Branches &amp; extensions); who answers is chosen here.</p>`
        : `<div class="rg-two"><label class="f"><span>Name</span><input id="rgname" maxlength="60" value="${esc(d.name)}" placeholder="e.g. Sales" autocomplete="off"></label>
          <label class="f"><span>Number</span><input id="rgext" inputmode="numeric" maxlength="3" value="${esc(String(d.extension || ''))}" placeholder="300" autocomplete="off" aria-describedby="rgxmsg"><small id="rgxmsg" class="rg-xmsg" aria-live="polite">${esc(rgExtMsg(d))}</small></label></div>`}
      <h4 class="rg-h">Who answers <small id="rgcount">${d.members.length ? `${d.members.length} chosen` : 'nobody yet'}</small></h4>
      <ol class="rg-chosen${d.strategy === 'all' ? '' : ' rg-ordered'}" id="rgchosen">${rgChosenHtml(d)}</ol>
      <p class="muted small rg-hint" id="rghint"${rgHint(d) ? '' : ' hidden'}>${rgHint(d)}</p>
      <div class="rg-add"><input class="lk-find" id="rgq" placeholder="Search people and desk phones" aria-label="Search people and desk phones" value="${esc(S.rg.q)}" autocomplete="off">
        <div class="rg-picks" id="rgpicks">${rgPicksHtml(d)}</div></div>
      <h4 class="rg-h">How it rings</h4>
      <div class="rg-strat" role="radiogroup" aria-label="How it rings">${RG_STRATS.map(([k, l, x]) => `<label class="rg-sc"><input type="radio" name="rgst" value="${k}"${d.strategy === k ? ' checked' : ''}><b>${l}</b><small>${x}</small></label>`).join('')}</div>
      <label class="rg-inl" id="rgeach"${d.strategy === 'all' ? ' hidden' : ''}>Ring each person for <input type="number" id="rgsec" min="5" max="120" value="${d.ring_seconds}" aria-label="Seconds for each person"> seconds</label>
      <h4 class="rg-h">If nobody answers</h4>
      <div class="rg-fb"><label class="rg-inl">After <input type="number" id="rgto" min="5" max="300" value="${d.timeout_seconds}" aria-label="Seconds before the next step"> seconds</label>
        <select id="rgfb" aria-label="If nobody answers">${opt('missed', 'End as a missed call', d.fallback)}${opt('group', 'Try another group', d.fallback, !others.length)}${opt('person', 'Ring a person', d.fallback)}${opt('voicemail', 'Voicemail (coming soon)', d.fallback, true)}</select>
        <select id="rgfbg" aria-label="Group to try"${d.fallback === 'group' ? '' : ' hidden'}>${opt('', 'Choose a group…', d.fallback_group || '')}${others.map((g) => opt(g.id, `${esc(g.name)}${g.extension ? ` (${g.extension})` : ''}`, d.fallback_group || '')).join('')}</select>
        <select id="rgfbu" aria-label="Person to ring"${d.fallback === 'person' ? '' : ' hidden'}>${opt('', 'Choose a person…', d.fallback_user || '')}${S.people.map((p) => opt(p.user_id, `${esc(p.display_name)}${p.extension ? ` (${p.extension})` : ''}`, d.fallback_user || '')).join('')}</select></div>
      <p class="muted small rg-note">${ic('info')}<span>Skipped automatically: Do not disturb, Busy, At lunch, Unavailable and anyone already on a call. Desk phones follow these groups through Riyeser Link Office; a person's desk phone and Riyeser Link Chat ring together.</span></p>
      <p class="ferr" id="rgerr" role="alert"${S.rg.err ? '' : ' hidden'}>${esc(S.rg.err || '')}</p>
      <div class="rg-foot">${!isNew && !branch ? '<button type="button" class="btn rg-del" id="rgdel">Delete group</button>' : ''}<span class="rg-sp"></span><button type="button" class="btn" id="rgcancel">Cancel</button><button class="btn p" id="rgsave">${isNew ? 'Make group' : 'Save'}</button></div></form>`;
  }
  function wireRings(el) {
    const root = el.querySelector('[data-view="rings"]'); if (!root || !S.rg) return;
    if (S.rg.phones === null) { S.rg.phones = undefined;
      api.linkStatus(S.team.id).then((st) => { const o = st && st.offices && st.offices[0];
        S.rg.phones = o ? (o.extensions || []).filter((x) => x.type === 'person').map((x) => ({ ext: String(x.extension), name: x.name })) : [];
        const pk = document.getElementById('rgpicks'); if (pk && S.rg.draft) pk.innerHTML = rgPicksHtml(S.rg.draft), wirePicks(); }).catch(() => { S.rg.phones = []; }); }
    const redraw = () => { renderMain(); };
    root.querySelectorAll('[data-rg]').forEach((b) => b.onclick = () => { rgSelect(b.dataset.rg); redraw(); const e = document.getElementById('rged'); if (e && narrow()) e.scrollIntoView({ block: 'start' }); });
    const on = (id, fn) => { const b = root.querySelector(id); if (b) b.onclick = fn; };
    on('#rgnew', () => { rgSelect('new'); redraw(); const n = document.getElementById('rgname'); if (n) n.focus(); });
    on('#rgkeep', async () => { try { await api.ringGroupsConfirm(S.team.id); S.groups = await api.ringGroups(S.team.id); S.rg.msg = 'Done. Each branch\'s number keeps ringing the people chosen for it now.'; } catch (e) { tell(plainError(e)); } redraw(); });
    const d = S.rg.draft; if (!d) return;
    const form = root.querySelector('#rgf'); if (!form) return;
    const close = () => { S.rg.sel = null; S.rg.draft = null; S.rg.err = ''; redraw(); };
    on('#rgback', close); on('#rgcancel', close);
    const drawChosen = () => {
      const ol = root.querySelector('#rgchosen'); ol.innerHTML = rgChosenHtml(d); ol.classList.toggle('rg-ordered', d.strategy !== 'all');
      root.querySelector('#rgcount').textContent = d.members.length ? `${d.members.length} chosen` : 'nobody yet';
      const h = root.querySelector('#rghint'); const t = rgHint(d); h.innerHTML = t; h.hidden = !t; wireChosen();
    };
    const find = (k) => d.members.findIndex((m) => rgKey(m) === k);
    const move = (k, by) => { const i = find(k); const j = i + by; if (i < 0 || j < 0 || j >= d.members.length) return; const [m] = d.members.splice(i, 1); d.members.splice(j, 0, m); drawChosen();
      const b = root.querySelector(`[data-${by < 0 ? 'up' : 'down'}="${CSS.escape(k)}"]`); if (b && !b.disabled) b.focus(); };
    function wireChosen() {
      root.querySelectorAll('[data-up]').forEach((b) => b.onclick = () => move(b.dataset.up, -1));
      root.querySelectorAll('[data-down]').forEach((b) => b.onclick = () => move(b.dataset.down, 1));
      root.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { const i = find(b.dataset.rm); if (i >= 0) d.members.splice(i, 1); drawChosen(); wirePicksSync(); });
      let dragK = null;   // drag to change the order
      root.querySelectorAll('.rg-m').forEach((li) => {
        li.ondragstart = (e) => { dragK = li.dataset.k; li.classList.add('drag'); try { e.dataTransfer.setData('text/plain', dragK); e.dataTransfer.effectAllowed = 'move'; } catch { /* old browser */ } };
        li.ondragend = () => { li.classList.remove('drag'); root.querySelectorAll('.rg-m.over').forEach((x) => x.classList.remove('over')); };
        li.ondragover = (e) => { e.preventDefault(); li.classList.add('over'); };
        li.ondragleave = () => li.classList.remove('over');
        li.ondrop = (e) => { e.preventDefault(); const k = dragK || (e.dataTransfer && e.dataTransfer.getData('text/plain')); const i = find(k); const j = find(li.dataset.k);
          if (i < 0 || j < 0 || i === j) return; const [m] = d.members.splice(i, 1); d.members.splice(j, 0, m); drawChosen(); };
      });
    }
    function wirePicksSync() { root.querySelectorAll('[data-pick]').forEach((c) => { c.checked = find(c.dataset.pick) >= 0; }); }
    function wirePicks() {
      root.querySelectorAll('[data-pick]').forEach((c) => c.onchange = () => {
        const k = c.dataset.pick; const i = find(k);
        if (c.checked && i < 0) { if (k.startsWith('u:')) d.members.push({ user_id: k.slice(2), name: nameOf(k.slice(2)), extension: extOf(k.slice(2)) });
          else { const ph = rgPhones().find((p) => p.ext === k.slice(2)); d.members.push({ phone_ext: k.slice(2), name: ph ? ph.name : `Desk phone ${k.slice(2)}`, extension: k.slice(2) }); } }
        if (!c.checked && i >= 0) d.members.splice(i, 1);
        drawChosen();
      });
    }
    wireChosen(); wirePicks();
    const q = root.querySelector('#rgq'); q.oninput = () => { S.rg.q = q.value; root.querySelector('#rgpicks').innerHTML = rgPicksHtml(d); wirePicks(); };
    root.querySelectorAll('input[name=rgst]').forEach((r) => r.onchange = () => { d.strategy = r.value; root.querySelector('#rgeach').hidden = d.strategy === 'all'; root.querySelector('#rgchosen').classList.toggle('rg-ordered', d.strategy !== 'all'); });
    const num = (id, k) => { const i = root.querySelector(id); if (i) i.oninput = () => { d[k] = i.value === '' ? '' : Number(i.value); }; };
    num('#rgsec', 'ring_seconds'); num('#rgto', 'timeout_seconds');
    const nm = root.querySelector('#rgname'); if (nm) nm.oninput = () => { d.name = nm.value; };
    const ex = root.querySelector('#rgext'); if (ex) ex.oninput = () => { ex.value = ex.value.replace(/[^0-9]/g, '').slice(0, 3); d.extension = ex.value; const m = rgExtMsg(d); root.querySelector('#rgxmsg').textContent = m; ex.setAttribute('aria-invalid', m ? 'true' : 'false'); };
    const fb = root.querySelector('#rgfb'); const fg = root.querySelector('#rgfbg'); const fu = root.querySelector('#rgfbu');
    fb.onchange = () => { d.fallback = fb.value; fg.hidden = d.fallback !== 'group'; fu.hidden = d.fallback !== 'person'; };
    fg.onchange = () => { d.fallback_group = fg.value || null; }; fu.onchange = () => { d.fallback_user = fu.value || null; };
    on('#rgdel', async () => {
      if (!(await ask(`Delete ${d.name} (${d.extension})? Calls to ${d.extension} won't ring anyone after this.`, { yes: 'Delete group', danger: true }))) return;
      try { await api.ringGroupDelete(S.team.id, d.id); S.groups = await api.ringGroups(S.team.id); S.rg.sel = null; S.rg.draft = null; S.rg.msg = `${esc(d.name)} is deleted.`; } catch (e) { S.rg.err = plainError(e); }
      redraw();
    });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const err = (m) => { S.rg.err = m; const p = root.querySelector('#rgerr'); p.textContent = m; p.hidden = false; p.scrollIntoView({ block: 'nearest' }); };
      if (!d.branch_id) { if (!String(d.name || '').trim()) return err('Give the group a name, e.g. Sales.'); const m = rgExtMsg(d); if (m) return err(m); }
      if (!(d.ring_seconds >= 5 && d.ring_seconds <= 120)) return err('Ring each person for 5 to 120 seconds.');
      if (!(d.timeout_seconds >= 5 && d.timeout_seconds <= 300)) return err('Choose 5 to 300 seconds for "If nobody answers".');
      if (d.fallback === 'group' && !d.fallback_group) return err('Choose the group to try.');
      if (d.fallback === 'person' && !d.fallback_user) return err('Choose the person to ring.');
      const btn = root.querySelector('#rgsave'); btn.disabled = true;
      try {
        const id = await api.ringGroupSave(S.team.id, d.id, { name: String(d.name || '').trim(), extension: String(d.extension || ''), strategy: d.strategy, ring_seconds: d.ring_seconds,
          timeout_seconds: d.timeout_seconds, fallback: d.fallback, fallback_group: d.fallback_group, fallback_user: d.fallback_user },
          d.members.map((m) => (m.user_id ? { user_id: m.user_id } : { phone_ext: String(m.phone_ext), phone_name: m.name || '' })));
        S.groups = await api.ringGroups(S.team.id);
        const g = S.groups.find((x) => x.id === id) || S.groups.find((x) => String(x.extension) === String(d.extension));
        S.rg.sel = null; S.rg.draft = null; S.rg.err = '';
        S.rg.msg = g ? `${ic('check')}<span>Saved. ${esc(g.name)}${g.extension ? ` (${g.extension})` : ''} ${g.members.length ? `rings ${esc(g.members.map(firstName).join(', '))} · ${esc(STRAT[g.strategy])}` : 'has nobody chosen yet, so calls go to missed'}.</span>` : 'Saved.';
        redraw();
      } catch (x) { btn.disabled = false; err(plainError(x)); }
    };
  }

  // Owners and admins: branches, who's in each, their join codes, and everyone's extension.
  function manageBranches() {
    const body = () => `<h3>${CALLS_ON ? 'Branches and extensions' : 'Branches'}</h3><p>${CALLS_ON ? 'Each branch has its own join code: staff who ask to join with it go into that branch with the next extension once you approve them.' : 'Each branch has its own code: someone who asks to join with it goes into that branch once you approve them.'}${Array.isArray(S.groups) ? ' Who answers each branch\'s number is chosen in <button type="button" class="linkbtn" id="brrg">Ring groups</button>: being in a branch doesn\'t make someone ring.' : ''}</p>
      ${S.branches.map((b) => `<details class="brm"><summary><b>${esc(b.name)}</b>${CALLS_ON && b.extension ? ` · ${b.extension}` : ''} <span class="code sm">${esc(b.code || '')}</span></summary>
        <div class="pick">${S.people.map((p) => `<label class="pk"><input type="checkbox" data-br="${b.id}" value="${p.user_id}"${b.people.includes(p.user_id) ? ' checked' : ''}>${av(p.user_id, p.display_name)}<span>${esc(p.display_name)}</span></label>`).join('')}</div>
        <div class="row2"><button class="btn sm" data-save="${b.id}">Save who's in it</button><button class="btn sm" data-code="${b.id}">New join code</button></div></details>`).join('')}
      <form id="nb" class="row2" style="margin-top:10px"><input name="name" required maxlength="60" placeholder="New branch, e.g. Parramatta branch" class="inl"><button class="btn sm">+ Add branch</button></form>
      ${CALLS_ON ? `<h4 style="margin:18px 0 6px">Extensions</h4>
      <div class="exts">${S.people.map((p) => `<label>${av(p.user_id, p.display_name)}<span>${esc(p.display_name)}</span><input type="number" min="10" max="9999" value="${p.extension || ''}" data-ext="${p.user_id}" aria-label="Extension for ${esc(p.display_name)}"></label>`).join('')}</div>
      <div class="mfoot"><button class="btn" id="cl">Close</button><button class="btn p" id="sx">Save extensions</button></div>` : `<div class="mfoot"><button class="btn" id="cl">Close</button></div>`}`;
    modal(body(), function wire(d, close) {
      const refresh = async () => { [S.people, S.branches, S.groups] = await Promise.all([api.people(S.team.id), api.branches(S.team.id), api.ringGroups(S.team.id).catch(() => null)]); renderSide();
        d.querySelector('.mcard').innerHTML = body(); wire(d, close); };
      const run = async (fn) => { try { await fn(); } catch (err) { tell(plainError(err)); } await refresh(); };
      d.querySelector('#cl').onclick = close;
      const rg = d.querySelector('#brrg'); if (rg) rg.onclick = () => { close(); openRingGroups('manage'); };
      d.querySelectorAll('[data-save]').forEach((b) => b.onclick = () => run(async () => {
        const br = S.branches.find((x) => x.id === b.dataset.save);
        const now = [...d.querySelectorAll(`input[data-br="${br.id}"]:checked`)].map((x) => x.value);
        await api.setBranchPeople(br.id, now.filter((u) => !br.people.includes(u)), br.people.filter((u) => !now.includes(u))); }));
      d.querySelectorAll('[data-code]').forEach((b) => b.onclick = async () => { if (await ask('Make a new join code for this branch? The old one stops working.', { yes: 'Make a new code' })) run(() => api.newBranchCode(b.dataset.code)); });
      d.querySelector('#nb').onsubmit = (e) => { e.preventDefault(); const nm = String(new FormData(e.target).get('name')).trim(); if (nm) run(() => api.createBranch(S.team.id, nm)); };
      if (d.querySelector('#sx')) d.querySelector('#sx').onclick = () => run(async () => {
        for (const i of d.querySelectorAll('[data-ext]')) {
          const p = S.people.find((x) => x.user_id === i.dataset.ext); const v = i.value ? Number(i.value) : null;
          if ((p.extension || null) !== v) await api.setExtension(S.team.id, p.user_id, v);
        } });
    });
  }

  // ------------------------------------------------------------------ Phones: Riyeser Link Office (desk phones) for owners and admins
  // What Riyeser Link Office (the phone system on an office PC) last reported: the address to type into phones, the
  // extensions and the desk phones, with changes sent to it (it checks every 30 seconds while the PC is on).
  // SIP passwords stay on the office PC. "Show" makes a one-off key in this browser tab; the office PC sends the
  // password encrypted to it, so only this tab can read it. It's taken once, within 5 minutes, and is in the history.
  const PH = {
    TITLE: 'Desk phones',
    UPSELL_TEAM: 'Riyeser Link Chat is paused, so desk phones and calls are paused too. Ask the owner to add Riyeser Link Chat on the Riyeser home page (Add to my plan).',
    UPSELL: `Riyeser Link Chat is paused, so desk phones and calls are paused too. Riyeser Link Chat (chat, calls, desk phones and Riyeser Link Office) comes with Business Suite: ${usd(PRICE_LINK)} a month per business (${PRICE.users_included} users included), with no call charges. Add it on the Riyeser home page: <b>Add to my plan</b>.`,
    GUIDE: ['Install <b>Riyeser Link Office</b> on a PC at the office that stays on (<b>Riyeser Central → Add a program</b>, or <a href="/downloads.html">riyeser.com → Downloads</a>).', 'Sign in with your Riyeser account.', 'Plug in desk phones.'],
    SENDING: 'Sending to Riyeser Link Office…', DONE: 'Done', SLOW: 'Riyeser Link Office hasn\'t picked this up yet. It checks every 30 seconds while the office PC is on and connected to the internet.',
    HELP: [['🔌 Power', 'Many desk phones don\'t come with a power adapter and expect power over the network cable (PoE). Buy the phone\'s power adapter, or a small PoE switch.'],
      ['🏢 Same office network', 'Desk phones plug into the same office network as the Riyeser Link Office PC. A phone at home or at another site can join too once the Riyeser relay is switched on (Sites and the Riyeser relay, below).'],
      ['🚫 No emergency calls', 'These phones can only call each other. Keep a mobile or normal phone line for emergency calls (000, 111, 112, 911).'],
      ['📶 Wi-Fi phones', 'Wi-Fi desk phones work too, once they\'re joined to the office Wi-Fi.']],
  };
  const OFFLINE_AFTER = 12 * 60000;   // a heartbeat every 5 minutes, a check for changes every 30 seconds
  const prettyMac = (m) => String(m || '').toUpperCase().match(/../g)?.join(':') || '';
  const timeShort = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').toLowerCase();
  function officeState(o, now) {
    const fresh = now - new Date(o.last_seen) < OFFLINE_AFTER;
    if (!fresh) return ['Offline', 'bad', `Last heard from ${ago(o.last_seen)}. Is the office PC on and connected to the internet?`];
    if (o.state === 'running') return ['Running', 'ok', ''];
    if (o.state === 'waiting-licence' || o.state === 'stopping') return ['Waiting for Riyeser Link Chat', 'warn', 'Riyeser Link Office is installed but not switched on, because Riyeser Link Chat isn\'t active for your business.'];
    if (o.state === 'error') return ['Not running', 'bad', 'Riyeser Link Office couldn\'t start. Open it on the office PC to see why.'];
    return ['Starting', '', ''];
  }
  // A one-off key pair for one "Show": the private half never leaves this tab and can't be exported.
  async function oneOffKey() {
    if (!(window.crypto && crypto.subtle)) throw new Error('This browser can\'t show passwords safely. Try Chrome, Edge or Safari.');
    const kp = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, false, ['encrypt', 'decrypt']);
    const j = await crypto.subtle.exportKey('jwk', kp.publicKey);
    return { kp, jwk: { kty: 'RSA', n: j.n, e: j.e } };
  }
  async function openSealed(kp, b64) {
    const buf = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, kp.privateKey, buf));
  }
  // Send one change and follow it: "Sending to Riyeser Link Office…", then "Done" or the reason it didn't work.
  async function sendCmd(kind, data, show, { wantReveal = false, sending = PH.SENDING } = {}) {
    const say = (html, cls = '') => { if (show) show(html, cls); };
    if (needs2step()) { security(); return null; }
    const o = S.lo && S.lo.office; if (!o) return null;
    say(`<span class="spin sm"></span> ${esc(sending)}`);
    let id;
    try { id = await api.linkCommand(S.team.id, o.office_id, kind, data); } catch (err) { say(esc(plainError(err)), 'bad'); return null; }
    return followCmd(id, show, { wantReveal });
  }
  // Follow a change already sent (by an admin, or by a member for their own extension) until it's done or failed.
  async function followCmd(id, show, { wantReveal = false, page = 'phonesPage' } = {}) {
    const say = (html, cls = '') => { if (show) show(html, cls); };
    const start = Date.now(); let slow = false;
    for (;;) {
      await new Promise((r) => setTimeout(r, Date.now() - start < 20000 ? 1500 : 4000));
      let st; try { st = await api.linkCommandState(id); } catch (err) { say(esc(plainError(err)), 'bad'); return null; }
      if (st.status === 'done' && wantReveal) { if (st.ready) return { id, st }; say('Riyeser Link Office didn\'t send the password back. Press Show again.', 'bad'); return null; }
      if (st.status === 'done') { say(PH.DONE, 'ok'); if (page === 'phonesPage') setTimeout(() => refreshPhones(), 600); return { id, st }; }
      if (st.status === 'failed') { say(esc(st.error || 'That didn\'t work.'), 'bad'); return null; }
      if (!slow && Date.now() - start > 45000) { slow = true; say(`<span class="spin sm"></span> ${esc(PH.SLOW)}`, 'warn'); }
      if (Date.now() - start > (wantReveal ? 5 * 60000 : 10 * 60000)) return null;
      if (!document.body.contains(document.getElementById(page))) return null;
    }
  }
  function phMsg(html, cls = '') {
    let el = document.getElementById('phmsg');
    if (!el) { el = document.createElement('div'); el.id = 'phmsg'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.className = `phmsg ${cls}`; el.innerHTML = html; el.hidden = false;
    clearTimeout(phMsg.t); if (cls === 'ok' || cls === 'bad' || cls === 'warn') phMsg.t = setTimeout(() => { el.hidden = true; }, cls === 'ok' ? 3500 : 9000);
  }

  // ---------- 1.3.1: change or remove the relay PC, and each site's checklist (from its reports) ----------
  const CHK_T = { pc: 'This PC can be the relay', service: 'Relay service running', address: 'Address reserved in the router', ports: 'Router ports open from the internet',
    name: 'Web name points here', secure: 'Secure connection', registered: 'Registered with your business', switched: 'Relay switched on', internet: 'Internet',
    reach: 'Can reach the relay', auth: 'Signed in and allowed', sound: 'Sound can get through', exts: 'Extensions announced', test: 'Test call' };
  const CHK_I = { ok: '✓', warn: '!', fail: '✗', todo: '·' };
  function relayManageHtml(R) {
    const card = (x, i) => {
      const where = x.off ? '<span class="pl">Off for your business</span>' : i === 0 ? '<span class="pl ok">Main</span>' : `<span class="pl">Backup ${i}</span>`;
      const seen = x.pending ? (x.replaces ? `Waiting for the new PC (takes over from ${esc(x.replaces)})` : 'Waiting for it to check in') : x.online ? 'Online now' : x.last_seen ? `Last seen ${esc(ago(x.last_seen))}` : 'Never seen';
      return `<li class="lo-rlycard${x.online ? '' : ' off'}" data-rid="${esc(x.id)}"><div class="lo-rlyhead"><b>${esc(x.region || x.id)}</b>${where}${x.shared ? '<span class="pl">Riyeser\'s</span>' : x.managed ? '<span class="pl">Your PC</span>' : ''}</div>
        <div class="muted small"><span class="pl ${x.online ? 'ok' : x.pending ? 'warn' : 'bad'}">${seen}</span> · ${esc(x.id)}${x.version ? ` · version ${esc(x.version)}` : ''}${x.dns ? ` · ${esc(x.host)}` : ''}</div>
        <div class="lo-rlyacts">${!x.off && i > 0 ? `<button class="btn sm" data-rlyact="main" data-rid="${esc(x.id)}">Make it the main relay</button>` : ''}
          ${x.off ? `<button class="btn sm" data-rlyact="on" data-rid="${esc(x.id)}">Use it again</button>` : `<button class="btn sm" data-rlyact="off" data-rid="${esc(x.id)}">Stop using it</button>`}
          ${x.managed ? `<button class="btn sm" data-rlymove="${esc(x.id)}">Move to another PC</button><button class="btn sm danger" data-rlyact="remove" data-rid="${esc(x.id)}">Remove</button>` : ''}</div></li>`;
    };
    return `<div class="lo-rlyman" id="lorlyman"><div class="lo-dphead"><h4>Your relays</h4><button class="btn p" id="lorlyadd">+ Add or move a relay PC</button></div>
      <ul class="lo-rlylist">${R.manage.map(card).join('') || '<li class="muted">No relay yet.</li>'}</ul>
      <p class="muted small">Sites use the main relay and move to the next one by themselves. Removing a lost or broken PC cuts it off: its key stops working within 30 seconds.</p></div>`;
  }
  function siteChecksHtml(o, R) {
    const r = o.relay || {}; const ch = Array.isArray(r.checks) ? r.checks : [];
    const bad = [...ch.filter((c) => c.s === 'fail'), ...ch.filter((c) => c.s === 'warn')];   // what doesn't work first
    const sum = !ch.length ? 'No checklist yet (update its Riyeser Link Office to 1.3.1).' : bad.length ? `${bad.length} thing${bad.length === 1 ? ' needs' : 's need'} attention: ${CHK_T[bad[0].k] || bad[0].k}` : 'All good';
    const relays = (R.relays || []);
    return `<details class="lo-chksite c-${bad.some((c) => c.s === 'fail') ? 'bad' : bad.length ? 'warn' : 'ok'}" data-office="${esc(o.office_id)}"${S.loui && S.loui.chkOpen === o.office_id ? ' open' : ''}>
      <summary><b>${esc(o.pc_name || 'Riyeser Link Office')}</b>${r.host ? ' <span class="pl">The relay PC</span>' : ''}<span class="lo-chksum">${esc(sum)}</span></summary>
      <ol class="lo-rchk">${ch.map((c) => `<li class="c-${esc(c.s)}"><span class="ic" aria-label="${esc(c.s)}">${CHK_I[c.s] || '·'}</span><div><b>${esc(CHK_T[c.k] || c.k)}</b><span>${esc(c.t || '')}</span></div></li>`).join('')}</ol>
      ${r.test ? `<p class="muted small">Last test call: ${r.test.ok ? `sound both ways · ${esc(r.test.rtt_ms)} ms · ${esc(r.test.loss)}% lost` : 'didn\'t work'}${r.test.at ? ` (${esc(ago(r.test.at))})` : ''}</p>` : ''}
      ${R.admin ? `<div class="lo-adv"><h5>Advanced checks</h5><div class="lo-advbtns">
        <button class="btn" data-chk="run_all">Run all checks</button><button class="btn" data-chk="test_call">Test call</button>
        <label class="lo-advsel"><span class="muted small">One check</span><select data-chkstep>${Object.entries(CHK_T).map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join('')}</select></label><button class="btn" data-chk="run_check">Run it</button>
        ${r.host ? '<button class="btn" data-chk="retry_upnp">Retry automatic port forwarding</button><button class="btn" data-chk="reregister">Re-register the relay</button>' : ''}
        <button class="btn" data-chk="reset_pass">Reset this site's relay pass</button>
        ${relays.length > 1 ? `<label class="lo-advsel"><span class="muted small">Use relay</span><select data-chkrelay>${relays.map((x) => `<option value="${esc(x.id)}">${esc(x.region || x.id)}</option>`).join('')}</select></label><button class="btn" data-chk="force_relay">Use it for now</button>` : ''}
        <button class="btn" data-chk="details">Raw details</button></div><div class="lo-advout" id="advout-${esc(o.office_id)}">${(S.loui && S.loui.advOut && S.loui.advOut[o.office_id]) || ''}</div></div>` : ''}</details>`;
  }
  /** A result from a site's Link Office, as a card (never raw HTML from it). */
  function advResultHtml(kind, res) {
    const x = res || {};
    if (x.test) return `<div class="lo-advcard c-${x.test.ok ? 'ok' : 'bad'}"><b>Test call: ${x.test.ok ? 'sound both ways' : 'didn\'t work'}</b><span>${esc(x.test.ok ? `${x.test.rtt_ms} ms round trip · ${x.test.loss}% lost` : x.test.error || '')}</span></div>`;
    if (x.step) return `<div class="lo-advcard c-${x.step.s === 'ok' ? 'ok' : x.step.s === 'todo' ? '' : 'bad'}"><b>${esc(CHK_T[x.step.k] || x.step.k)}: ${esc({ ok: 'OK', warn: 'needs a look', fail: 'needs attention', todo: 'not yet' }[x.step.s] || x.step.s)}</b><span>${esc(x.step.t || '')}</span></div>`;
    if (x.summary) return `<div class="lo-advcard c-${x.summary.problems && x.summary.problems.length ? 'bad' : 'ok'}"><b>${esc(x.summary.text)}</b></div>`;
    if (kind === 'details') return `<div class="lo-advcard c-none"><b>Raw details</b><pre class="lo-raw">${esc(JSON.stringify(x, null, 2))}</pre><button class="btn sm" data-copyraw="1">Copy for support</button></div>`;
    return `<div class="lo-advcard c-${x.ok === false ? 'bad' : 'ok'}"><b>${x.ok === false ? esc(x.error || 'That didn\'t work.') : 'Done.'}</b></div>`;
  }
  async function relayManage(id, action) {
    const t = S.team; if (needs2step()) return security();
    const x = ((S.lo.relay || {}).manage || []).find((r) => r.id === id) || { id };
    const name = x.region || id;
    const q = { main: `Make ${name} the main relay? Sites move to it for new calls within a minute.`, off: `Stop using ${name} for your business? Sites move to the next relay by themselves.`,
      on: `Use ${name} again?`, remove: `Remove ${name}? Use this when the PC is replaced, lost or broken. Its key stops working at once, and keys copied from it stop working on the other relays within 30 seconds. Sites move to the next relay by themselves.` }[action];
    if (!(await ask(q, { yes: action === 'remove' ? 'Remove' : 'Yes', danger: action === 'remove' }))) return;
    try { S.lo.relay = { ...S.lo.relay, ...(await api.linkRelayManage(t.id, id, action, false)) }; phMsg(action === 'remove' ? `${esc(name)} is removed.` : 'Saved.', 'ok'); }
    catch (err) {
      const m = String((err && err.message) || '');
      if (/^LAST_RELAY:/.test(m) && await ask(m.replace(/^LAST_RELAY:\s*/, ''), { yes: action === 'remove' ? 'Remove and switch the relay off' : 'Stop and switch the relay off', danger: true, title: 'This is your last relay' })) {
        try { S.lo.relay = { ...S.lo.relay, ...(await api.linkRelayManage(t.id, id, action, true)) }; phMsg('Done. The relay is switched off for your business until another relay PC is set up.', 'warn'); } catch (e2) { phMsg(esc(plainError(e2)), 'bad'); }
      } else if (!/^LAST_RELAY:/.test(m)) phMsg(esc(plainError(err)), 'bad');
    }
    refreshPhones();
  }
  /** Add or move a relay PC: a one-time set-up code to type into Riyeser Link Office on the new PC. */
  function relayCode(replaces) {
    if (needs2step()) return security();
    const mine = ((S.lo.relay || {}).manage || []).filter((x) => x.managed);
    modal(`<h3>Add or move a relay PC</h3><p class="muted">On the new PC: install Riyeser Link Office and open Settings → Connect your branches → This PC as the relay. It needs no web name or DNS: sites find it by itself.</p>
      <div class="lo-rpform"><label>Where is the new PC<input id="rcregion" maxlength="60" placeholder="e.g. Suva head office"></label>
      <label>It takes over from<select id="rcrep"><option value="">Nothing: it's an extra relay</option>${mine.map((x) => `<option value="${esc(x.id)}"${x.id === replaces ? ' selected' : ''}>${esc(x.region || x.id)} (${esc(x.id)})</option>`).join('')}</select></label>
      <details><summary>Advanced: use your own web name</summary><label>Web name<input id="rchost" placeholder="relay.example.com" autocomplete="off"></label><p class="muted small">Only if you want one. The new PC then keeps it pointing at itself (Cloudflare or Namecheap; it asks there).</p></details></div>
      <div id="rcout"></div><div class="mfoot"><button class="btn" id="cl">Close</button><button class="btn p" id="rcgo">Make a set-up code</button></div>`, (d, close) => {
      d.querySelector('#cl').onclick = () => { close(); refreshPhones(); };
      d.querySelector('#rcgo').onclick = async () => {
        const go = d.querySelector('#rcgo'); go.disabled = true;
        try {
          const c = await api.linkRelayEnrollCode(S.team.id, d.querySelector('#rcregion').value.trim(), d.querySelector('#rcrep').value || null, d.querySelector('#rchost').value.trim() || null);
          d.querySelector('#rcout').innerHTML = `<div class="lo-codebox"><span class="muted small">Set-up code (works once, for 30 minutes)</span><code id="rccode">${esc(c.code)}</code></div>
            <ol class="lo-steps"><li>On the new PC: Riyeser Link Office → Settings → Connect your branches → This PC as the relay.</li><li>Type this code, then press <b>Set up this PC as the relay</b> and say yes when Windows asks.</li>
            <li>${c.replaces ? `Once it's running, it takes over from ${esc(c.replaces)} by itself, the old PC is removed, and your sites reconnect to the new one.` : 'Once it\'s running, it shows here and your sites can use it.'}</li></ol>`;
          go.remove();
        } catch (err) { d.querySelector('#rcout').innerHTML = `<p class="err">${esc(plainError(err))}</p>`; go.disabled = false; }
      };
    });
  }
  async function refreshPhones() {
    if (!document.getElementById('phonesPage')) return;
    try { S.lo.status = await api.linkStatus(S.team.id); } catch { /* keep what we have */ }
    if (api.linkRelayStatus && isAdmin()) S.lo.relay = await api.linkRelayStatus(S.team.id).catch(() => S.lo.relay);
    drawPhones();
  }
  async function phonesPage(back) {
    S.phonesBack = back || S.phonesBack || (S.home ? 'home' : 'chat'); S.view = 'phones';
    S.lo = { status: undefined, office: null, pick: S.lo && S.lo.pick };
    if (S.loui) Object.assign(S.loui, { tab: 'overview', cur: null });   // a fresh visit starts on Overview
    if (!S.homeLic || S.homeLicFor !== S.team.id) { S.homeLicFor = S.team.id; S.homeLic = isAdmin() ? await api.licence(S.team.id).catch(() => null) : null; }
    try { S.lo.status = await api.linkStatus(S.team.id); } catch (err) { S.lo.error = plainError(err); }
    if (api.linkRelayStatus && isAdmin()) S.lo.relay = await api.linkRelayStatus(S.team.id).catch(() => null);
    drawPhones();
    clearInterval(S.loTimer); S.loTimer = setInterval(() => { if (!document.getElementById('phonesPage')) clearInterval(S.loTimer); else if (!document.hidden && !document.querySelector('.modal') && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#phonesPage') && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName))) refreshPhones(); }, 20000);
  }
  function drawPhones() {
    const t = S.team; const st = S.lo.status; const now = st && st.now ? Date.parse(st.now) : Date.now();   // the database's clock, not this device's
    const lic = S.homeLic && S.homeLic.modules ? S.homeLic.modules.calls : null;
    const plus = (lic && lic.active) || (st && st.calls) || (!lic && S.features && S.features.calls);
    const offices = (st && st.offices) || [];
    const o = offices.find((x) => x.office_id === S.lo.pick) || offices[0] || null;
    S.lo.office = o;
    tabIcon(false); document.title = 'Desk phones · Riyeser';
    $app.className = 'acct home'; const keepY = S.view === 'phones' && document.getElementById('phonesPage') ? window.scrollY : 0;
    const phones = o ? o.phones : [];
    const found = phones.filter((p) => !p.assigned && !p.ignored); const desk = phones.filter((p) => p.assigned);
    const dot = (on) => `<span class="dot ${on ? 'on' : ''}" title="${on ? 'Connected' : 'Not connected'}">${on ? '●' : '○'}</span>`;
    const phoneLine = (p) => `<span class="lo-ph">${esc([p.vendor, p.model].filter(Boolean).join(' ') || 'Desk phone')} <small class="mono">${esc(prettyMac(p.mac))}</small></span>`;
    const admin = isAdmin();
    let body = '';
    if (!admin) body = '<div class="lo-card"><p>Only the business\'s owner and admins can see and change the desk phones. To set up your own phone, open <b>☎ My phone</b>.</p><button class="btn p" id="phmine">☎ My phone</button></div>';
    else if (!plus) body = `<div class="lo-card lo-up"><h2>Riyeser Link Chat is paused</h2><p>${isOwner() ? PH.UPSELL : PH.UPSELL_TEAM}</p><p class="muted small">Nothing is deleted: people, phones and extensions are kept.</p></div>`;
    else if (!o) body = `${setupHtml(setupSteps([], now))}<div class="lo-card"><h2>Set up desk phones</h2><p>Riyeser Link Office is the office phone system: it runs on one PC at the office, and the office's desk phones connect to it and call each other. Nothing has been set up yet.</p>
        <p>Once it's running, this page shows the address to type into phones, every desk phone and extension, and lets you give phones to people from here.</p>
        <p><a class="btn" href="/help/link.html#desk-phones">📖 Read the guide: Setting up desk phones</a></p>${st === null ? '<p class="muted small">Riyeser is finishing an update to this page. If Riyeser Link Office is already running, its details show here soon.</p>' : ''}</div>${relayHtml(now)}`;
    else {
      const [stText, stCls, stWhy] = officeState(o, now);
      const addr = (o.addresses || [])[0] || '';
      // Link Office 1.2.0: the names the PC answers to, what desk phones are given, and its last address change
      const named = o.phone_server && o.phone_server !== addr ? o.phone_server : '';
      const moved = (o.address_changes || [])[0];
      const movedNew = moved && moved.at && now - Date.parse(moved.at) < 7 * 86400000 && moved.to === addr ? moved : null;
      const shortTo = (a, b) => { const x = String(a).split('.'); const y = String(b).split('.'); return x.length === 4 && y.length === 4 && x.slice(0, 3).join('.') === y.slice(0, 3).join('.') ? `.${y[3]}` : b; };
      const support = st.support && new Date(st.support.until) > Date.now() ? st.support : null;
      // Link Office 1.2.3: one control panel. Overview (what needs attention, tiles), Phones (every phone, filters, tick
      // boxes, a bar for many at once, and a panel on the right for one), Extensions, Help and support.
      const ui = loUi(); const rowsAll = loRows(o, now);
      const attn = loAttention(o, now, desk, found, movedNew);
      const tab = (k, t, badge = '') => `<button role="tab" data-lotab="${k}" aria-selected="${ui.tab === k}" class="${ui.tab === k ? 'on' : ''}">${t}${badge}</button>`;
      const nOn = desk.filter((p) => p.registered).length; const nOff = rowsAll.filter((r) => r.status === 'Offline').length;
      const exts = o.extensions || []; const dnd = exts.filter((x) => x.type === 'person' && x.dnd);
      // 1.3.0: with the Riyeser relay on (or several sites), say which site a desk phone is at; phones at home are listed too
      const multiSite = offices.length > 1 || !!(S.lo.relay && S.lo.relay.enabled);
      const siteTag = multiSite ? ` <small class="lo-site">at ${esc(o.pc_name || 'this site')}</small>` : '';
      const relayDevs = (ext) => (S.lo.relay && S.lo.relay.enabled ? S.lo.relay.devices || [] : []).filter((d) => String(d.extension) === String(ext));
      const tile = (cls, h, big, p, acts = '') => `<section class="lo-tile ${cls}"><h4>${h}</h4><div class="lo-tbig">${big}</div>${p ? `<p>${p}</p>` : ''}${acts ? `<div class="lo-tacts">${acts}</div>` : ''}</section>`;
      const num = (n, label, f) => `<button class="lo-num" data-lof="${f}"><b>${n}</b><span>${esc(label)}</span></button>`;
      body = `${setupHtml(setupSteps(offices, now))}
      ${offices.length > 1 ? `<label class="lo-pick">Riyeser Link Office on <select id="lopick">${offices.map((x) => `<option value="${esc(x.office_id)}"${x === o ? ' selected' : ''}>${esc(x.pc_name || 'a PC')} · seen ${ago(x.last_seen)}</option>`).join('')}</select></label>` : ''}
      <div class="lo-shell">
        <nav class="lo-nav" role="tablist" aria-label="Desk phones">${tab('overview', 'Overview', attn.length ? `<span class="lo-badge${attn.some((a) => a.cls !== 'info') ? ' warn' : ''}">${attn.length}</span>` : '')}${tab('phones', 'Phones', found.length ? `<span class="lo-badge">${found.length}</span>` : '')}${tab('ext', 'Extensions')}${S.lo.relay ? tab('relay', 'Sites &amp; relay', (() => { const n = relaySummary(S.lo.relay, o).problems.length; return n ? `<span class="lo-badge warn">${n}</span>` : ''; })()) : ''}${Array.isArray(S.groups) ? `<button data-lorings="1">Ring groups${groupsToCheck().length ? `<span class="lo-badge warn">${groupsToCheck().length}</span>` : ''}</button>` : ''}${tab('help', 'Help and support')}</nav>
        <div class="lo-panes">
        <div data-lopane="overview"${ui.tab === 'overview' ? '' : ' hidden'}>
      <section class="lo-card lo-top">
        <div class="lo-addr"><small>Server address to type into phones</small>
          <div class="lo-big"><code id="loaddr">${esc(addr || '—')}</code><span>port <b id="loport">${esc(o.sip_port || 5060)}</b></span><button class="btn sm" id="locopy">Copy</button></div>
          ${named ? `<p class="lo-name" id="loname">Desk phones are given the name <code>${esc(named)}</code>, which follows the PC when its address changes.</p>` : ''}
          ${o.mdns_name || o.router_name ? `<p class="muted small" id="lonames">The PC also answers to ${[o.mdns_name, o.router_name].filter(Boolean).map((n) => `<code>${esc(n)}</code>`).join(' and ')} on the office network (for computers and apps that look up names).</p>` : ''}
          <p class="muted small">Username: the person's extension. Password: <b>Set up a phone by hand</b> next to them. Yealink, Grandstream, Snom and Polycom desk phones set themselves up once you give them to someone.</p>
          ${movedNew ? `<div class="lo-moved" id="lomoved" role="status"><b>ℹ️ The office PC's address changed from ${esc(moved.from)} to ${esc(shortTo(moved.from, moved.to))} — phones updated</b> (${esc(ago(moved.at))}). Riyeser Link Office moved by itself and asked the desk phones it set up to pick up the new address. Phones or apps typed in by hand need <code>${esc(named || addr)}</code> typed in.</div>` : ''}
          ${o.address_stable === false ? `<div class="lo-warn"><b>⚠️ This address isn't stable.</b> The office router has given the Riyeser Link Office PC a new address several times this month, so phones may lose touch. In the router's settings, add a <b>DHCP reservation</b> (also called a "static lease") so it always gives this PC ${esc(addr)}${o.pc_mac ? ` — the PC's MAC address is <code>${esc(o.pc_mac)}</code>` : ''}. Your IT person or internet provider can do this in a few minutes. <a href="/help/link.html#stable-address">How to reserve it, router by router</a></div>`
            : movedNew ? `<p class="muted small">To stop it changing, reserve the PC's address in your router${o.pc_mac ? ` (MAC address <code>${esc(o.pc_mac)}</code>)` : ''}: <a href="/help/link.html#stable-address">how to, router by router</a>.</p>` : ''}
        </div>
        <dl class="lo-kv"><dt>Riyeser Link Office</dt><dd><span class="pl ${stCls}" id="lostate">${esc(stText)}</span>${stWhy ? `<small>${esc(stWhy)}</small>` : ''}</dd>
          <dt>Last seen</dt><dd id="loseen">${ago(o.last_seen)}</dd><dt>PC</dt><dd>${esc(o.pc_name || '—')}</dd><dt>Version</dt><dd>${esc(o.version || '—')}</dd>
          <dt>Licence</dt><dd>${o.licence && o.licence.active ? `<span class="pl ok">${esc(o.licence.text || 'On')}</span>` : `<span class="pl bad">${esc((o.licence && o.licence.text) || 'Riyeser Link Chat isn\'t active on this PC')}</span>`}</dd>
          <dt>Phones</dt><dd>${desk.length} · ${nOn} connected${(o.counts && o.counts.calls_in_progress) ? ` · ${o.counts.calls_in_progress} call${o.counts.calls_in_progress === 1 ? '' : 's'} now` : ''}</dd></dl>
      </section>
      <section class="lo-card lo-attn${attn.length ? '' : ' good'}" id="loattn">${attn.length ? `<h2>Needs attention</h2><ul>${attn.map((a) => `<li class="${a.cls}"><i aria-hidden="true"></i><span>${a.html}</span>${a.act ? `<button class="btn sm" data-loact="${a.act}">${esc(a.label)}</button>` : ''}</li>`).join('')}</ul>`
        : '<b>✓ Nothing needs attention</b> <span class="muted">The office PC and its phones are fine.</span>'}</section>
      <div class="lo-tiles">
        ${tile(nOff ? 'warn' : found.length ? 'info' : desk.length ? 'ok' : '', '☎ Phones', `<div class="lo-nums">${num(nOn, 'online', 'Online')}${num(nOff, 'offline', 'Offline')}${num(found.length, 'new', 'New')}</div>`, '',
          `${found.length ? `<button class="btn p sm" data-loact="givenew">Give out ${found.length} new phone${found.length === 1 ? '' : 's'}</button>` : ''}<button class="btn sm" data-loact="addmany">+ Add several phones</button>`)}
        ${tile(stCls === 'ok' ? 'ok' : stCls === 'bad' ? 'bad' : 'warn', '🖥 Office PC', `<code>${esc(addr || '—')}</code>`, `${esc(o.pc_name || 'Office PC')} · ${esc(stText)} · seen ${esc(ago(o.last_seen))} · version ${esc(o.version || '—')}`)}
        ${tile(dnd.length ? 'info' : 'ok', '👥 People', `<div class="lo-nums">${num(exts.filter((x) => x.type === 'person').length, 'extensions', 'ext')}${num(dnd.length, 'do not disturb', 'ext')}${num(exts.filter((x) => x.type === 'group').length, 'ring groups', 'ext')}</div>`, '')}
        ${tile('ok', '↗ Calls', `<div class="lo-nums">${num((o.counts && o.counts.calls_in_progress) || 0, 'now', 'calls')}${num((o.counts && o.counts.calls_made) || 0, 'answered (kept on the PC)', 'calls')}</div>`, 'Who called whom stays on the office PC, never online.')}
        ${Array.isArray(S.groups) ? tile(groupsToCheck().length ? 'warn' : S.groups.length ? 'ok' : '', '☏ Ring groups', `<div class="lo-nums"><button class="lo-num" data-lorings="1"><b>${S.groups.length}</b><span>numbers</span></button><button class="lo-num" data-lorings="1"><b>${groupsToCheck().length}</b><span>to check</span></button></div>`,
          'Who answers each branch and group number (like Sales or Reception).', '<button class="btn sm" data-lorings="1">Manage ring groups</button>') : ''}
        ${(() => { const rs = relaySummary(S.lo.relay, o); return tile(rs.cls, '🏢 Branches and relay', esc(rs.big), esc(rs.p), rs.tab ? '<button class="btn sm" data-lotab="relay">Sites and the relay</button>' : ''); })()}
      </div>
        </div>
        <div data-lopane="phones"${ui.tab === 'phones' ? '' : ' hidden'}>
      <div class="lo-dphead"><h3 class="hsec">All phones <small id="locount"></small></h3><span class="lo-dpacts"><button class="btn" id="loaddmany">+ Add several phones</button><button class="btn p" id="loaddphone">+ Add desk phone</button></span></div>
      ${found.length ? `<div class="lo-found" id="lofoundh"><b>${found.length} new phone${found.length === 1 ? '' : 's'} found</b><span class="muted">Plugged in at the office, not given to anyone yet.</span><button class="btn p sm" data-loact="givenew">Give them out…</button><button class="btn sm" data-lof="New">Show them</button></div>` : ''}
      <div class="lo-split" id="losplit"><div class="lo-listbox"><div class="lo-filters" id="lofilters"></div><div class="lo-bulk" id="lobulk" hidden></div><div class="lo-tbox" id="lolist"></div></div><aside class="lo-side" id="lopanel" hidden aria-label="Phone details"></aside></div>
        </div>
        <div data-lopane="ext"${ui.tab === 'ext' ? '' : ' hidden'}>
      <div class="lo-dphead"><h3 class="hsec">Extensions <small>Each person's number. Their desk phones and Riyeser Link Chat apps ring together.</small></h3>${Array.isArray(S.groups) ? '<button class="btn" data-lorings="1">Ring groups: who answers each number</button>' : ''}</div>
      <div class="lo-tw"><table class="lo lo-ext"><thead><tr><th>Ext.</th><th>Person or group</th><th>Desk phones</th><th>App users</th><th>Do not disturb</th><th></th></tr></thead><tbody>
        ${exts.map((x) => x.type === 'group'
          ? `<tr class="grp"><td data-l="Ext."><b>${esc(x.extension)}</b></td><td data-l="Group">${esc(x.name)} <small class="muted">ring group · ${x.members || 0} ${x.members === 1 ? 'person' : 'people'}</small></td><td data-l="Desk phones" class="muted">—</td><td data-l="App users" class="muted">—</td><td data-l="Do not disturb" class="muted">—</td><td></td></tr>`
          : `<tr><td data-l="Ext."><b>${esc(x.extension)}</b></td><td data-l="Person">${esc(x.name)}${x.shared ? ' <small class="muted">shared phone</small>' : ''}</td>
            <td data-l="Desk phones">${desk.filter((p) => p.extension === x.extension).map((p) => `<div>${dot(p.registered)} ${phoneLine(p)}${siteTag}</div>`).join('')}${relayDevs(x.extension).map((d) => `<div>${dot(d.online)} <span class="lo-ph">${esc(d.label || 'Phone at home')} <small class="lo-site">through the relay</small></span></div>`).join('') || (desk.some((p) => p.extension === x.extension) ? '' : '<span class="muted">None</span>')}</td>
            <td data-l="App users">${x.app_users ? `${dot(true)} ${x.app_users}` : '<span class="muted">0</span>'}</td>
            <td data-l="Do not disturb"><label class="sw"><input type="checkbox" data-dnd="${esc(x.extension)}"${x.dnd ? ' checked' : ''} aria-label="Do not disturb for ${esc(x.name)}"><span></span></label></td>
            <td><button class="btn sm" data-hand="${esc(x.extension)}">Set up a phone by hand</button></td></tr>`).join('')}</tbody></table></div>
        </div>
        <div data-lopane="relay"${ui.tab === 'relay' ? '' : ' hidden'}>
      ${relayHtml(now)}
        </div>
        <div data-lopane="help"${ui.tab === 'help' ? '' : ' hidden'}>
      <section class="lo-card lo-help-us"><h4>🤝 Let Riyeser help</h4>${support
        ? `<p id="losupport">Riyeser support can see and change your phone set-up until <b>${esc(timeShort(support.until))}</b>. Everything they do is in your 🕘 History.</p><button class="btn" id="losupend">End it now</button>`
        : `<p id="losupport">Stuck? Give Riyeser support access to your phone set-up for 1 hour. They can do what you can on this page, except see passwords: if a phone needs one, they can ask Riyeser Link Office to make a new password, and only you can see it. Everything they do is in your 🕘 History, and you can end it early.</p><button class="btn" id="losupon">Let Riyeser help</button>`}</section>
        </div>
        </div>
      </div>`;
    }
    $app.innerHTML = `<header class="htop"><button class="btn sm" id="phback">← ${backLabel(S.phonesBack)}</button><b class="hbrand-t">Management › ☎ Desk phones</b><span class="hme">${esc(t.name)}</span></header>
      <main class="hmain lo-wide" id="phonesPage"><h1>${PH.TITLE}</h1><p class="muted lo-sub">Riyeser Link Office: the office phone system for ${esc(t.name)}.</p>
        ${S.lo.error ? `<div class="err">${esc(S.lo.error)}</div>` : ''}${needs2step() && admin ? '<button class="hnag" id="phmfa">🔐 Turn on <b>two-step sign-in</b> to change the phones. It takes 2 minutes.</button>' : ''}
        ${body}
        <h3 class="hsec">Good to know</h3><div class="lo-tips">${PH.HELP.map(([h, x]) => `<div><b>${h}</b><span>${esc(x)}</span></div>`).join('')}</div>
        <p class="muted small hfoot"><a href="/help/link.html#desk-phones">Help: Setting up desk phones</a> · <a href="/help/link.html#own-desk-phone">Set up your own desk phone</a></p></main>`;
    window.scrollTo(0, keepY);
    const on = (sel, fn) => { const el = $app.querySelector(sel); if (el) el.onclick = fn; };
    on('#phback', () => { clearInterval(S.loTimer); S.view = null; goBack(S.phonesBack); });
    on('#phmfa', security); on('#phmine', () => myPhonePage(S.phonesBack));
    on('#locopy', async () => { try { await navigator.clipboard.writeText($app.querySelector('#loaddr').textContent); $app.querySelector('#locopy').textContent = 'Copied'; } catch { /* select it */ } });
    on('#loaddphone', () => addDeskPhone());
    const pk = $app.querySelector('#lopick'); if (pk) pk.onchange = () => { S.lo.pick = pk.value; drawPhones(); };
    on('#losupon', async () => { if (needs2step()) return security();
      if (!(await ask('Let Riyeser support see and change your phone set-up for the next hour?'))) return;
      try { await api.linkSupport(t.id, true); phMsg('Riyeser support can help for the next hour.', 'ok'); } catch (err) { phMsg(esc(plainError(err)), 'bad'); } refreshPhones(); });
    on('#losupend', async () => { try { await api.linkSupport(t.id, false); phMsg('Riyeser support can\'t change your phones any more.', 'ok'); } catch (err) { phMsg(esc(plainError(err)), 'bad'); } refreshPhones(); });
    $app.querySelectorAll('[data-step]').forEach((b) => b.onclick = () => { const s = b.dataset.step;
      if (s === 'show') S.loStepsOpen = true; if (s === 'hide') S.loStepsOpen = false; if (s === 'test') setTestTicked(true);
      if (s === 'add') return addDeskPhone();
      if (s === 'found') { const h = $app.querySelector('#lofoundh'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      drawPhones(); });
    $app.querySelectorAll('[data-hand]').forEach((b) => b.onclick = () => byHand(b.dataset.hand));
    $app.querySelectorAll('[data-wiz]').forEach((b) => b.onclick = () => addDeskPhone(b.dataset.wiz));
    $app.querySelectorAll('[data-dnd]').forEach((c) => c.onchange = async () => { const r = await sendCmd('set_dnd', { extension: c.dataset.dnd, on: c.checked }, phMsg); if (!r) c.checked = !c.checked; });
    $app.querySelectorAll('[data-give]').forEach((b) => b.onclick = () => giveTo(b.dataset.give));
    if (o && plus && admin) wireLoPanel();
    wireRelay();
  }
  // ---------- Sites and the Riyeser relay: other sites on other internet connections, and phones at home ----------
  // (link_relay_status / link_relay_set / link_relay_revoke / link_relay_device_add in team-chat.sql; design in desktop/RELAY.md)
  function relayState(o) {
    const r = o.relay || {};
    if (o.revoked) return ['Disconnected from the relay', 'bad', 'An owner or admin disconnected this office. Allow it again to reconnect.'];
    if (r.state === 'connected') return [`${r.backup ? 'Using backup relay' : 'Connected'} · ${r.region || r.relay || ''}${r.rtt_ms != null ? ` · ${r.rtt_ms} ms` : ''}`, 'ok', r.udp === 'blocked' ? 'Calls connect, but there may be no sound: this office\'s firewall blocks UDP to the relay.' : ''];
    if (r.state === 'refused') return ['Refused by the relay', 'bad', r.error || ''];
    if (r.state === 'connecting') return ['Not connected', 'warn', r.error ? `Trying again by itself (${r.error}).` : 'Trying again by itself. Calls inside that office work as normal.'];
    if (!o.version || !/^1\.(?:[3-9]|\d\d)|^[2-9]\./.test(o.version)) return ['Update needed', 'warn', 'Update Riyeser Link Office to 1.3.0 or later (Riyeser Central does it) to connect this site.'];
    return ['Not connected yet', 'warn', ''];
  }
  /** The Overview tile and Needs attention (1.3.0): { cls, big, p, tab, problems: [{ cls, html }] }. o: the office shown. */
  function relaySummary(R, o) {
    if (!R) return { cls: 'off', big: 'Not set up', p: 'Phones at your other sites and at home join through the Riyeser relay, once this page has been updated for it. Until then, phones work on the office network.', tab: false, problems: [] };
    const relays = R.relays || []; const online = relays.filter((x) => x.online);
    if (!relays.length) return { cls: 'off', big: 'Not set up', p: 'The Riyeser relay isn\'t running yet. Riyeser is setting it up; phones work on the office network until then.', tab: true, problems: [] };
    if (!R.enabled) return { cls: 'off', big: 'Not set up', p: 'Switch on the Riyeser relay to join your other sites and phones at home into one phone system. Nothing to change on your routers.', tab: true, problems: [] };
    const offs = R.offices || []; const problems = [];
    if (!online.length) problems.push({ cls: 'bad', html: '<b>The Riyeser relays aren\'t answering.</b> Calls between sites and to phones at home don\'t connect; calls inside each office work as normal.' });
    else if (relays[0] && !relays[0].online) problems.push({ cls: 'warn', html: `<b>The main relay (${esc(relays[0].region || relays[0].host)}) isn't answering.</b> Sites use the backup (${esc(online[0].region || online[0].host)}) by themselves.` });
    const st = offs.map((x) => [x, relayState(x)]);
    for (const [x, [t, c, why]] of st) if ((c !== 'ok' || why) && online.length) problems.push({ cls: c === 'bad' ? 'bad' : 'warn', html: `<b>${esc(x.pc_name || 'A site')}: ${esc(t)}.</b> ${esc(why || '')}` });
    const okN = st.filter(([, [, c]]) => c === 'ok').length; const me = offs.find((x) => o && x.office_id === o.office_id);
    const mine = me && me.relay && me.relay.state === 'connected' ? `${me.relay.backup ? 'Using backup relay' : 'Connected'} · ${me.relay.region || me.relay.relay || ''}${me.relay.rtt_ms != null ? ` · ${me.relay.rtt_ms} ms` : ''}` : '';
    const devs = (R.devices || []).length;
    return { cls: problems.some((x) => x.cls === 'bad') ? 'bad' : problems.length ? 'warn' : 'ok', big: `${okN} of ${offs.length} site${offs.length === 1 ? '' : 's'} connected`,
      p: `${mine ? `${o.pc_name || 'This site'}: ${mine}. ` : ''}Relays: ${relays.map((x, i) => `${x.region || x.host}${i ? ' (backup)' : ' (main)'}`).join(', ')}${devs ? ` · ${devs} phone${devs === 1 ? '' : 's'} at home` : ''}.`, tab: true, problems };
  }
  function relayHtml(now) {
    const R = S.lo.relay; if (!R) return '';
    const relays = R.relays || []; const online = relays.filter((x) => x.online);
    const avail = relays.length > 0;
    const row = (o) => { const [t, c, why] = relayState(o); return `<tr><td data-l="Site"><b>${esc(o.pc_name || 'Riyeser Link Office')}</b>${o.version ? `<small class="muted"> · ${esc(o.version)}</small>` : ''}</td>
      <td data-l="Relay"><span class="pl ${c}">${esc(t)}</span>${why ? `<small>${esc(why)}</small>` : ''}</td><td data-l="Last seen">${o.last_seen ? ago(o.last_seen) : '—'}</td>
      <td>${R.admin ? `<button class="btn sm" data-relayoff="${esc(o.office_id)}" data-allow="${o.revoked ? '1' : ''}">${o.revoked ? 'Allow again' : 'Disconnect'}</button>` : ''}</td></tr>`; };
    const dev = (d) => `<tr><td data-l="Phone"><b>${esc(d.label)}</b><small class="mono"> ${esc(d.username)}</small></td><td data-l="Extension"><b>${esc(d.extension)}</b> ${esc(extName(d.extension) || ((S.people || []).find((p) => String(p.extension) === String(d.extension)) || {}).display_name || '')}</td>
      <td data-l="Status"><span class="pl ${d.online ? 'ok' : ''}">${d.online ? 'Online' : d.last_seen ? `Last seen ${esc(ago(d.last_seen))}` : 'Not connected yet'}</span></td><td><button class="btn sm" data-relaydev="${esc(d.id)}">Remove</button></td></tr>`;
    return `<section class="lo-card lo-relay" id="lorelay"><h3>🌐 Sites and the Riyeser relay</h3>
      <p class="muted">Join your branches into one phone system: a desk phone at one site can dial any extension at another, and phones at home ring like desk phones. Each site keeps its own Riyeser Link Office; nothing changes on your routers. Calls inside each office stay inside it and keep working with no internet.</p>
      ${avail ? '' : '<p class="lo-warn" id="lorelaynone">The Riyeser relay isn\'t running yet. Riyeser is setting it up; this switches on once it is.</p>'}
      <label class="lo-relaysw"><span class="sw"><input type="checkbox" id="lorelayon"${R.enabled ? ' checked' : ''}${!avail || !R.admin ? ' disabled' : ''}><span></span></span> <b>Connect our sites through the Riyeser relay</b></label>
      ${avail ? `<p class="muted small" id="lorelays">Relays: ${relays.map((x, i) => `${esc(x.region || x.host)}${i === 0 ? ' (main)' : ' (backup)'} · ${x.online ? '<span class="pl ok">online</span>' : '<span class="pl bad">offline</span>'}`).join(' → ')}. If the main one stops, sites move to the backup by themselves within seconds.</p>` : ''}
      ${R.admin && Array.isArray(R.manage) ? relayManageHtml(R) : ''}
      ${R.enabled ? `<div class="lo-tw"><table class="lo lo-sites"><thead><tr><th>Site</th><th>Relay</th><th>Last seen</th><th></th></tr></thead><tbody>${(R.offices || []).map(row).join('') || '<tr><td colspan="4" class="muted">No Riyeser Link Office has been in touch yet.</td></tr>'}</tbody></table></div>
        ${(R.offices || []).some((o) => o.relay && Array.isArray(o.relay.checks)) ? `<h4 class="lo-chkh">Each site's checklist</h4><div class="lo-chksites">${(R.offices || []).map((o) => siteChecksHtml(o, R)).join('')}</div>` : ''}
        <div class="lo-dphead"><h4>Phones at home or at another site</h4><button class="btn p" id="lorelayadd">+ Set up a phone at home or another site</button></div>
        ${(R.devices || []).length ? `<div class="lo-tw"><table class="lo lo-rdev"><thead><tr><th>Phone</th><th>Extension</th><th>Status</th><th></th></tr></thead><tbody>${R.devices.map(dev).join('')}</tbody></table></div>` : '<p class="muted small">None yet. Any SIP phone or app that can use TLS works (Linphone, Zoiper, most desk phones); it connects straight to the relay.</p>'}` : ''}
      ${online.length || !avail ? '' : '<p class="lo-warn">The relays aren\'t answering right now. Calls inside each office still work.</p>'}</section>`;
  }
  function wireRelay() {
    const t = S.team; const sw = $app.querySelector('#lorelayon');
    if (sw) sw.onchange = async () => {
      if (needs2step()) { sw.checked = !sw.checked; return security(); }
      if (!sw.checked && !(await ask('Switch the Riyeser relay off? Sites can\'t call each other, and phones at home stop working, until it\'s switched on again. Calls inside each office carry on.'))) { sw.checked = true; return; }
      try { await api.linkRelaySet(t.id, sw.checked); phMsg(sw.checked ? 'The relay is on. Each Riyeser Link Office connects within 5 minutes (or press Reconnect now in its Settings).' : 'The relay is off.', 'ok'); }
      catch (err) { phMsg(esc(plainError(err)), 'bad'); }
      refreshPhones();
    };
    $app.querySelectorAll('[data-relayoff]').forEach((b) => b.onclick = async () => {
      const allow = !!b.dataset.allow;
      if (!allow && !(await ask('Disconnect this office from the relay? Its phones can still call each other, but not the other sites. Its relay passes stop working within 30 seconds.'))) return;
      try { await api.linkRelayRevoke(t.id, b.dataset.relayoff, allow); phMsg(allow ? 'Allowed again. It reconnects within 5 minutes.' : 'Disconnected from the relay.', 'ok'); } catch (err) { phMsg(esc(plainError(err)), 'bad'); }
      refreshPhones();
    });
    $app.querySelectorAll('[data-relaydev]').forEach((b) => b.onclick = async () => {
      if (!(await ask('Remove this phone from the relay? It stops working straight away.'))) return;
      try { await api.linkRelayDeviceRemove(t.id, b.dataset.relaydev); phMsg('Removed.', 'ok'); } catch (err) { phMsg(esc(plainError(err)), 'bad'); }
      refreshPhones();
    });
    const add = $app.querySelector('#lorelayadd'); if (add) add.onclick = () => relayPhone();
    // 1.3.1: relays, and each site's checklist with Advanced checks (sent to that site's Link Office; in the history)
    $app.querySelectorAll('[data-rlyact]').forEach((b) => b.onclick = () => relayManage(b.dataset.rid, b.dataset.rlyact));
    $app.querySelectorAll('[data-rlymove]').forEach((b) => b.onclick = () => relayCode(b.dataset.rlymove));
    const radd = $app.querySelector('#lorlyadd'); if (radd) radd.onclick = () => relayCode(null);
    $app.querySelectorAll('.lo-chksite').forEach((d) => d.addEventListener('toggle', () => { S.loui = S.loui || {}; if (d.open) S.loui.chkOpen = d.dataset.office; else if (S.loui.chkOpen === d.dataset.office) S.loui.chkOpen = null; }));
    $app.querySelectorAll('[data-chk]').forEach((b) => b.onclick = async () => {
      if (needs2step()) return security();
      const box = b.closest('.lo-chksite'); const office = box.dataset.office; const out = box.querySelector('.lo-advout');
      const action = b.dataset.chk; const data = { action };
      if (action === 'run_check') data.step = box.querySelector('[data-chkstep]').value;
      if (action === 'force_relay') data.relay = box.querySelector('[data-chkrelay]').value;
      const show = (html, cls = '') => { out.innerHTML = `<div class="lo-advcard c-${cls || 'none'}">${html}</div>`; };
      show(`<span class="spin sm"></span> Asking that site's Riyeser Link Office…`);
      let id; try { id = await api.linkCommand(t.id, office, 'relay_check', data); } catch (err) { show(esc(plainError(err)), 'bad'); return; }
      const r = await followCmd(id, show, { page: 'phonesPage' });
      if (r && r.st) {
        // kept for this visit, so the page refreshing every 20 seconds doesn't lose it
        const html = advResultHtml(action, r.st.result); S.loui = S.loui || {}; S.loui.advOut = { ...(S.loui.advOut || {}), [office]: html }; S.loui.advRaw = r.st.result;
        const now = document.getElementById(`advout-${office}`) || out; now.innerHTML = html;
      }
    });
    $app.querySelectorAll('[data-copyraw]').forEach((b) => b.onclick = () => { if (navigator.clipboard) navigator.clipboard.writeText(JSON.stringify((S.loui || {}).advRaw || {}, null, 2)); phMsg('Copied. Paste it into your message to Riyeser support.', 'ok'); });
  }
  /** Lazily load the QR code maker (vendor/qrcode-1.4.4.js, MIT), only when one is needed. */
  function qrSvg(text) {
    const make = () => { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); };
    if (window.qrcode) return Promise.resolve(make());
    return new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'vendor/qrcode-1.4.4.js'; sc.onload = () => res(make()); sc.onerror = () => rej(new Error('The QR code couldn\'t be made. Type the details in instead.')); document.head.appendChild(sc); });
  }
  /** Set up a phone at home (or at a site with no Riyeser Link Office): extension and name, then the details, shown once. */
  function relayPhone(ext) {
    const people = (S.people || []).filter((p) => p.extension);
    modal(`<h3>Set up a phone at home or another site</h3><p class="muted">It connects straight to the Riyeser relay over the internet (TLS), and rings and dials like the person's desk phone.</p>
      <div class="lo-rpform"><label>Whose phone<select id="rpext">${people.map((p) => `<option value="${esc(p.extension)}"${String(p.extension) === String(ext || '') ? ' selected' : ''}>${esc(p.extension)} ${esc(p.display_name || '')}</option>`).join('')}</select></label>
      <label>Name it<input id="rplabel" maxlength="40" placeholder="e.g. Home, Mobile, Lautoka desk"></label></div>
      <div id="rpout"></div><div class="mfoot"><button class="btn" id="cl">Close</button><button class="btn p" id="rpgo">Make the details</button></div>`, (d, close) => {
      d.querySelector('#cl').onclick = () => { close(); refreshPhones(); };
      d.querySelector('#rpgo').onclick = async () => {
        const go = d.querySelector('#rpgo'); go.disabled = true;
        try {
          const r = await api.linkRelayDeviceAdd(S.team.id, d.querySelector('#rpext').value, d.querySelector('#rplabel').value.trim());
          const kv = [['Server (domain)', r.server], ['Port', r.port], ['Transport', 'TLS'], ['Username', r.username], ['Password', r.password], ['Authentication name', r.username]];
          d.querySelector('#rpout').innerHTML = `<div class="lo-relaydet"><dl class="lo-kv">${kv.map(([k, v]) => `<dt>${esc(k)}</dt><dd><code>${esc(v)}</code></dd>`).join('')}</dl>
            <p class="lo-warn small"><b>Copy the password now:</b> it's shown only this once. If it's lost, remove the phone and make new details.</p>
            <div class="lo-qr" id="rpqr"></div><p class="muted small">Linphone (free, iPhone, Android, Windows, Mac): <b>Assistant → Fetch remote configuration → Scan QR code</b>. The code works once, for 15 minutes. Other apps and desk phones: type the details above (choose TLS; for a desk phone, the server's port is ${esc(r.port)}).</p>
            ${r.self_signed ? '<p class="muted small">This relay uses its own certificate. In the phone, turn off "verify the server\'s certificate" (or ask Riyeser to add one your phone trusts).</p>' : ''}</div>`;
          go.remove(); d.querySelector('.lo-rpform').hidden = true;
          if (r.prov_url) qrSvg(r.prov_url).then((svg) => { const q = d.querySelector('#rpqr'); if (q) q.innerHTML = svg; }).catch((e) => { const q = d.querySelector('#rpqr'); if (q) q.textContent = e.message; });
        } catch (err) { d.querySelector('#rpout').innerHTML = `<p class="err">${esc(plainError(err))}</p>`; go.disabled = false; }
      };
    });
  }
  // ------------------------------------------------------------------ Link Office 1.2.3: the control panel's Phones list
  // Every phone in one list (given to someone, new, ignored): search, sort, filters, tick boxes and a bar for many at
  // once; one phone in the panel on the right. The same as Riyeser Link Office's own screen (desktop/src/renderer/link.js).
  const LB = () => window.LinkBulk;
  const loUi = () => { if (!S.loui || S.loui.team !== S.team.id) S.loui = { team: S.team.id, tab: 'overview', q: '', status: 'all', vendor: '', location: '', assigned: '', sort: 'status', dir: 1, sel: new Set(), cur: null }; return S.loui; };
  const LO_ORDER = ['New', 'Offline', 'Waiting for phone', 'Configuring', 'Online', 'Ignored'];
  const vkey = (v) => { const t = String(v || '').toLowerCase(); return t.startsWith('poly') ? 'polycom' : t; };
  function loRows(o, now) {
    return ((o && o.phones) || []).map((p) => {
      const [st, cls] = p.assigned ? phoneStatus(p, now) : p.ignored ? ['Ignored', ''] : ['New', 'cfg'];
      return { p, mac: p.mac, kind: p.assigned ? 'phone' : p.ignored ? 'ignored' : 'new', title: p.name || (p.assigned ? [p.vendor, p.model].filter(Boolean).join(' ') || 'Desk phone' : p.ignored ? 'Ignored phone' : 'New phone'),
        location: p.location || '', ext: p.assigned ? p.extension : '', person: p.assigned ? extName(p.extension) : '', vendor: p.vendor || '', model: p.model || '', ip: p.ip || '', status: st, cls,
        seen: p.registered ? new Date(now).toISOString() : (p.last_registered || p.last_seen || null) };
    });
  }
  const versionBelow = (v, want) => { const a = String(v || '0').split('.').map(Number); const b = want.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== b[i]) return (a[i] || 0) < b[i]; } return false; };
  function loAttention(o, now, desk, found, movedNew) {
    const a = []; const [stText, stCls, stWhy] = officeState(o, now);
    if (stCls === 'bad' || stCls === 'warn') a.push({ cls: stCls === 'bad' ? 'bad' : 'warn', html: `<b>Riyeser Link Office: ${esc(stText)}.</b> ${esc(stWhy || '')}` });
    if (o.licence && !o.licence.active) a.push({ cls: 'bad', html: 'Riyeser Link Chat isn\'t active on the office PC, so its phones are paused.' });
    if (found.length) a.push({ cls: 'info', html: `${found.length} new phone${found.length === 1 ? '' : 's'} waiting to be given out.`, act: 'givenew', label: `Give out ${found.length} new phone${found.length === 1 ? '' : 's'}` });
    const off = desk.filter((p) => phoneStatus(p, now)[0] === 'Offline');
    if (off.length) a.push({ cls: 'warn', html: `${off.length} phone${off.length === 1 ? '' : 's'} offline: ${esc(off.slice(0, 3).map((p) => p.name || extName(p.extension) || prettyMac(p.mac)).join(', '))}${off.length > 3 ? '…' : ''}.`, act: 'f-Offline', label: 'Show them' });
    if (o.address_stable === false) a.push({ cls: 'warn', html: 'The office PC\'s address keeps changing, so phones may lose touch.', act: 'stable', label: 'How to fix it' });
    else if (movedNew) a.push({ cls: 'info', html: `The office PC's address changed to ${esc((o.addresses || [])[0] || '')}. Phones typed in by hand need it typed in.` });
    const rg = typeof groupsToCheck === 'function' ? groupsToCheck() : [];
    if (rg.length) a.push({ cls: 'warn', html: `${rg.length} ring group${rg.length === 1 ? '' : 's'} to check: who answers ${esc(rg.slice(0, 3).map((g) => g.name).join(', '))}.`, act: 'rings', label: 'Check ring groups' });
    for (const p of relaySummary(S.lo.relay, o).problems) a.push({ ...p, act: 'relay', label: 'Sites and the relay' });
    if (versionBelow(o.version, '1.2.3')) a.push({ cls: 'info', html: `Update Riyeser Link Office on ${esc(o.pc_name || 'the office PC')} (version ${esc(o.version || '?')}) to manage many phones at once and each phone's settings from here. Riyeser Central updates it.` });
    return a;
  }
  function loFiltered() {
    const ui = loUi(); const st = S.lo.status || {}; const now = st.now ? Date.parse(st.now) : Date.now(); const q = ui.q.trim().toLowerCase();
    const rows = loRows(S.lo.office, now).filter((r) => (ui.status === 'all' || r.status === ui.status) && (!ui.vendor || r.vendor === ui.vendor) && (!ui.location || (ui.location === '-' ? !r.location : r.location === ui.location))
      && (!ui.assigned || (ui.assigned === 'yes' ? r.kind === 'phone' : r.kind !== 'phone'))
      && (!q || [r.title, r.location, r.ext, r.person, r.vendor, r.model, prettyMac(r.mac), r.mac, r.ip, r.status].some((v) => String(v || '').toLowerCase().includes(q))));
    const key = { name: (r) => r.title.toLowerCase(), ext: (r) => r.ext || '~', person: (r) => (r.person || '~').toLowerCase(), model: (r) => `${r.vendor} ${r.model}`.toLowerCase(), mac: (r) => r.mac,
      ip: (r) => (r.ip ? r.ip.split('.').map((n) => n.padStart(3, '0')).join('.') : '~'), status: (r) => LO_ORDER.indexOf(r.status), seen: (r) => (r.seen ? -Date.parse(r.seen) : Infinity) }[ui.sort] || ((r) => r.title);
    const nm = (r) => r.title.toLowerCase();
    return rows.sort((a, b) => { const x = key(a); const y = key(b); return ((x < y ? -1 : x > y ? 1 : 0) * ui.dir) || (nm(a) < nm(b) ? -1 : nm(a) > nm(b) ? 1 : 0); });
  }
  function drawLoFilters() {
    const box = document.getElementById('lofilters'); if (!box) return;
    const ui = loUi(); const all = loRows(S.lo.office, Date.now());
    const vendors = [...new Set(all.map((r) => r.vendor).filter(Boolean))].sort(); const locs = [...new Set(all.map((r) => r.location).filter(Boolean))].sort();
    const n = (st) => all.filter((r) => r.status === st).length;
    box.innerHTML = all.length ? `<input type="search" id="loq" placeholder="Search name, extension, person, MAC, IP…" value="${esc(ui.q)}" aria-label="Search phones">
      <select id="lost" aria-label="Status"><option value="all">All statuses</option>${LO_ORDER.filter((x) => n(x) || ui.status === x).map((x) => `<option value="${esc(x)}"${ui.status === x ? ' selected' : ''}>${esc(x)} (${n(x)})</option>`).join('')}</select>
      <select id="lovd" aria-label="Maker"><option value="">All makers</option>${vendors.map((v) => `<option${ui.vendor === v ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <select id="loloc" aria-label="Location"><option value="">All locations</option>${locs.map((v) => `<option${ui.location === v ? ' selected' : ''}>${esc(v)}</option>`).join('')}<option value="-"${ui.location === '-' ? ' selected' : ''}>No location</option></select>
      <select id="loas" aria-label="Given to someone"><option value="">All phones</option><option value="yes"${ui.assigned === 'yes' ? ' selected' : ''}>Assigned</option><option value="no"${ui.assigned === 'no' ? ' selected' : ''}>Not assigned</option></select>` : '';
  }
  function drawLoList() {
    const box = document.getElementById('lolist'); if (!box) return;
    const ui = loUi(); const rows = loFiltered(); const all = loRows(S.lo.office, Date.now());
    const known = new Set(all.map((r) => r.mac)); for (const m of [...ui.sel]) if (!known.has(m)) ui.sel.delete(m);
    const th = (k, t, cls = '') => `<th class="sort ${cls}" data-sort="${k}" aria-sort="${ui.sort === k ? (ui.dir > 0 ? 'ascending' : 'descending') : 'none'}">${t}${ui.sort === k ? `<span class="arr">${ui.dir > 0 ? '▲' : '▼'}</span>` : ''}</th>`;
    const allOn = rows.length > 0 && rows.every((r) => ui.sel.has(r.mac));
    box.innerHTML = !all.length ? '<p class="muted lo-empty">No desk phones yet. Plug one in at the office and it shows up here as <b>New</b>, or add them by MAC address.</p>'
      : `<table class="lo lo-dp"><thead><tr><th class="ck"><input type="checkbox" id="loall" aria-label="Select all ${rows.length} shown"${allOn ? ' checked' : ''}></th>${th('name', 'Name · location')}${th('ext', 'Ext.')}${th('person', 'Person')}${th('model', 'Model')}${th('mac', 'MAC', 'opt')}${th('ip', 'IP', 'opt')}${th('status', 'Status')}${th('seen', 'Last seen')}<th class="lo-morec"><span class="sr">More</span></th></tr></thead><tbody>
        ${rows.map((r) => `<tr data-mac="${esc(r.mac)}" class="${ui.sel.has(r.mac) ? 'sel' : ''}${ui.cur === r.mac ? ' cur' : ''}"><td class="ck" data-l=""><input type="checkbox" data-pick="${esc(r.mac)}"${ui.sel.has(r.mac) ? ' checked' : ''} aria-label="Select ${esc(r.title)}"></td>
          <td data-l="Name"><span class="lo-nm"><span class="lo-ico" aria-hidden="true">☎</span><span><b>${esc(r.title)}</b><small>${esc(r.location || '—')}</small></span></span></td>
          <td data-l="Extension">${r.ext ? `<b>${esc(r.ext)}</b>` : '<span class="muted">—</span>'}</td><td data-l="Person">${r.person ? `${esc(r.person)}${r.p.shared ? ' <small class="muted">shared</small>' : ''}` : '<span class="muted">—</span>'}</td>
          <td data-l="Model"><span class="lo-two"><b>${esc(r.vendor || 'Not known')}</b><small>${esc(r.model || '—')}</small></span></td>
          <td data-l="MAC" class="mono opt">${esc(prettyMac(r.mac))}</td><td data-l="IP" class="mono opt">${esc(r.ip || '—')}</td>
          <td data-l="Status">${statusPillT(r.status, r.cls)}</td><td data-l="Last seen">${r.seen ? esc(r.p.registered ? 'Now' : ago(r.seen)) : 'Never'}</td>
          <td class="lo-morec"><button class="btn sm lo-dots" data-more="${esc(r.mac)}" aria-label="Manage ${esc(r.title)}" title="Manage this phone">⋯</button></td></tr>`).join('')
          || '<tr><td colspan="10" class="lo-empty">No phones match. <button class="linkbtn" data-lof="all">Clear the filters</button></td></tr>'}</tbody></table>`;
    const c = document.getElementById('locount'); if (c) c.textContent = `${all.length} phone${all.length === 1 ? '' : 's'}${rows.length !== all.length ? ` · ${rows.length} shown` : ''}`;
    drawLoBulk();
  }
  const statusPillT = (t, c) => `<span class="lo-pill ${c}" data-st="${esc(t)}"><i aria-hidden="true"></i>${esc(t)}</span>`;
  function drawLoBulk() {
    const bar = document.getElementById('lobulk'); if (!bar) return;
    const ui = loUi(); const sel = loRows(S.lo.office, Date.now()).filter((r) => ui.sel.has(r.mac));
    bar.hidden = !sel.length; if (!sel.length) { bar.innerHTML = ''; return; }
    const n = (k) => sel.filter((r) => r.kind === k).length;
    const b = (a, t, show = true, cls = '') => (show ? `<button class="btn sm ${cls}" data-bulk="${a}">${t}</button>` : '');
    bar.innerHTML = `<b>${sel.length} phone${sel.length === 1 ? '' : 's'} selected</b>${b('give', 'Give to…', n('new') + n('ignored') > 0, 'p')}${b('shared', 'Add as shared phones', n('new') + n('ignored') > 0)}${b('location', 'Move location')}
      ${b('restart', 'Restart', sel.some((r) => r.ip))}${b('resync', 'Re-send settings', sel.some((r) => r.ip && r.kind === 'phone'))}${b('unassign', 'Take back', n('phone') > 0)}
      ${b('ignore', 'Ignore', n('new') > 0)}${b('unignore', 'Bring back', n('ignored') > 0)}${b('remove', 'Remove', true, 'lo-danger')}<span class="lo-grow"></span><button class="linkbtn" data-bulk="clear">Clear</button>`;
  }
  // One phone, in the panel on the right: everything about it, and what can be done to it from here.
  function drawLoPanel() {
    const box = document.getElementById('lopanel'); const split = document.getElementById('losplit'); if (!box) return;
    const ui = loUi(); const st = S.lo.status || {}; const now = st.now ? Date.parse(st.now) : Date.now();
    const r = loRows(S.lo.office, now).find((x) => x.mac === ui.cur);
    if (!r) { box.hidden = true; split.classList.remove('open'); ui.cur = null; return; }
    box.hidden = false; split.classList.add('open');
    const p = r.p; const c = LB() ? LB().caps(vkey(p.vendor)) : {}; const s = p.settings || {}; const keys = s.lineKeys || [];
    const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const ppl = people();
    const old = versionBelow((S.lo.office || {}).version, '1.2.3');
    const settings = r.kind !== 'phone' ? '' : !Object.keys(c).length ? `<h4>Phone settings</h4><p class="lo-hint">${esc(p.vendor || 'This maker')} phones aren't set up by Riyeser Link Office, so their settings are changed on the phone itself.</p>`
      : `<h4>Phone settings <small>${esc(p.vendor)}</small></h4><form id="lopsf"><div class="lo-two2">
        ${c.label ? `<label class="f"><span>Name on the line key</span><input name="label" maxlength="20" value="${esc(s.label || '')}" placeholder="${esc(r.person)}"></label>` : ''}
        ${c.displayName ? `<label class="f"><span>Name shown on calls</span><input name="displayName" maxlength="40" value="${esc(s.displayName || '')}" placeholder="${esc(r.person)}"></label>` : ''}
        ${c.timezone ? `<label class="f"><span>Time zone</span><select name="timezone"><option value="">Phone's own</option>${opts(['+14', '+13', '+12', '+11', '+10', '+9:30', '+9', '+8', '+5:30', '+0', '-5', '-8'].map((z) => [z, `UTC${z}`]), s.timezone)}</select></label>` : ''}
        ${c.timeFormat ? `<label class="f"><span>Clock</span><select name="timeFormat"><option value="">Phone's own</option>${opts([['12', '12-hour'], ['24', '24-hour']], s.timeFormat)}</select></label>` : ''}
        ${c.language ? `<label class="f"><span>Language</span><select name="language"><option value="">Phone's own</option>${opts(LB().LANGS, s.language)}</select></label>` : ''}
        ${c.ringtone ? `<label class="f"><span>Ringtone</span><select name="ringtone"><option value="">Phone's own</option>${opts(Array.from({ length: c.ringtone }, (_, i) => [i + 1, `Ringtone ${i + 1}`]), s.ringtone)}</select></label>` : ''}
        ${c.ringVolume ? `<label class="f"><span>Ring volume</span><select name="ringVolume"><option value="">Phone's own</option>${opts(Array.from({ length: 15 }, (_, i) => [i + 1, String(i + 1)]), s.ringVolume)}</select></label>` : ''}
        ${c.dnd ? `<label class="f"><span>Do not disturb</span><select name="dnd"><option value="">Phone's own</option>${opts([['person', `Follow ${r.person || 'the person'}`], ['off', 'Off']], s.dnd)}</select></label>` : ''}</div>
        ${c.lineKeys ? `<p class="lo-hint"><b>Speed-dial keys</b> (up to ${c.lineKeys}): an extension or ring group, called with one press. Busy lamps come later.</p><div class="lo-keys">${Array.from({ length: Math.min(c.lineKeys, Math.max(3, keys.length + 1)) }, (_, i) => `<span>Key ${i + (vkey(p.vendor) === 'yealink' ? 2 : 1)}</span><input name="kv${i}" value="${esc((keys[i] || {}).value || '')}" placeholder="e.g. 102" inputmode="numeric" maxlength="8" aria-label="Key ${i + 1} number"><input name="kl${i}" value="${esc((keys[i] || {}).label || '')}" placeholder="Label" maxlength="20" aria-label="Key ${i + 1} label">`).join('')}</div>` : ''}
        <p class="lo-hint">Changes reach the phone when it next fetches its settings. <b>Save and restart</b> does it now.</p>
        <div class="lo-row"><button class="btn p sm" name="go" value="restart">Save and restart</button><button class="btn sm" name="go" value="save">Save</button></div></form>`;
    box.innerHTML = `<div class="lo-sh"><div><h3>${esc(r.title)}</h3><small>${esc(p.vendor || 'Maker not known')} ${esc(p.model || '')} · <span class="mono">${esc(prettyMac(p.mac))}</span></small></div><button class="lo-x" id="lopclose" aria-label="Close">✕</button></div>
      ${statusPillT(r.status, r.cls)}
      <dl class="lo-kv lo-pkv">${(S.lo.status && (S.lo.status.offices || []).length > 1) || (S.lo.relay && S.lo.relay.enabled) ? `<dt>Site</dt><dd>${esc((S.lo.office && S.lo.office.pc_name) || 'This site')}</dd>` : ''}${r.kind === 'phone' ? `<dt>Extension</dt><dd><b>${esc(r.ext)}</b> ${esc(r.person)}${p.shared ? ' <small>shared phone</small>' : ''}</dd>` : ''}<dt>Location</dt><dd>${esc(r.location || '—')}</dd>${p.note ? `<dt>Notes</dt><dd>${esc(p.note)}</dd>` : ''}
        <dt>IP address</dt><dd class="mono">${esc(p.ip || '—')}</dd>${p.firmware ? `<dt>Firmware</dt><dd class="mono">${esc(p.firmware)}</dd>` : ''}${p.registered_since ? `<dt>Connected since</dt><dd>${esc(ago(p.registered_since))}</dd>` : ''}
        <dt>Last seen</dt><dd>${r.seen ? esc(p.registered ? 'Now' : ago(r.seen)) : 'Never'}</dd>${r.kind === 'phone' ? `<dt>Settings fetched</dt><dd>${p.provisioned_at ? esc(ago(p.provisioned_at)) : 'Not yet'}</dd>` : ''}</dl>
      ${old ? `<p class="lo-hint lo-old">Restart, Find this phone, Ignore, Remove and phone settings need Riyeser Link Office 1.2.3 on ${esc((S.lo.office || {}).pc_name || 'the office PC')}.</p>` : ''}
      <h4>Actions</h4><div class="lo-pacts">
        ${p.ip ? '<button class="btn sm" data-pa="restart">Restart</button>' : ''}${r.kind === 'phone' && p.ip ? '<button class="btn sm" data-pa="resync">Re-send settings</button>' : ''}${r.kind === 'phone' && p.registered ? '<button class="btn sm" data-pa="find">Find this phone</button>' : ''}
        ${r.kind === 'phone' ? `<button class="btn sm" data-m="view">View setup</button>${r.status !== 'Online' ? '<button class="btn sm" data-m="trouble">Troubleshoot</button>' : ''}<button class="btn sm" data-m="replace">Replace phone</button><button class="btn sm" data-m="adv">Advanced setup (manual SIP)</button><button class="btn sm" data-m="remove">Remove from this person</button>` : ''}
        ${r.kind === 'new' ? `<button class="btn p sm" data-give="${esc(p.mac)}">Give to…</button><button class="btn sm" data-wiz="${esc(p.mac)}">Name it and add…</button><button class="btn sm" data-pa="ignore">Ignore (not ours)</button>` : ''}
        ${r.kind === 'ignored' ? '<button class="btn sm" data-pa="unignore">Bring back</button>' : ''}<button class="btn sm lo-danger" data-pa="remove">Remove</button></div>
      <div id="lopstat" class="lo-stat"></div>
      ${r.kind === 'phone' ? `<h4>Extension or person</h4><form id="lopmove" class="lo-row"><select name="to" aria-label="Who the phone is for">${ppl.map((x) => `<option value="${esc(x.extension)}"${x.extension === r.ext ? ' selected' : ''}>${esc(x.extension)} · ${esc(x.name)}${x.shared ? ' (shared)' : ''}</option>`).join('')}<option value="+shared">A new shared phone (Reception, Meeting room…)</option></select>
        <input name="shared" placeholder="Shared phone's name" maxlength="40" hidden aria-label="Shared phone's name"><button class="btn sm">Change</button></form>` : ''}
      ${r.kind === 'phone' ? `<h4>Name and location</h4><form id="lopname"><div class="lo-two2"><label class="f"><span>Phone name</span><input name="name" maxlength="40" value="${esc(p.name || '')}" placeholder="e.g. Reception"></label>
        <label class="f"><span>Location</span><select name="branch">${branchOptions(p.location || '')}</select></label></div><label class="f"><span>Notes</span><input name="note" maxlength="60" value="${esc(p.note || '')}" placeholder="e.g. S/N 1234"></label>
        <div class="lo-row"><button class="btn sm">Save</button></div></form>` : ''}
      ${settings}
      ${r.kind === 'phone' ? `<h4>Recent calls</h4><p class="lo-hint">Who called whom stays on the office PC (Riyeser Link Office → Calls), never online.${(S.lo.office.counts || {}).calls_in_progress ? ` Calls in progress now: ${S.lo.office.counts.calls_in_progress}.` : ''}</p>
        <p class="lo-hint">Do not disturb and the password belong to the person: see <button class="linkbtn" data-lotab="ext">Extensions</button>.</p>` : ''}`;
  }
  function loSay(html, cls = '') { const el = document.getElementById('lopstat'); if (el) { el.className = `lo-stat ${cls}`; el.innerHTML = html; } else phMsg(html, cls); }
  // Send a change for one phone or many; then show the office's own summary ("Gave out 3 phones, 1 skipped: …").
  async function loSend(kind, data, say = phMsg, sending) {
    const r = await sendCmd(kind, data, (h, c) => { if (c !== 'ok') say(h, c); }, sending ? { sending } : {});
    if (r) say(esc((r.st && r.st.result && r.st.result.summary) || PH.DONE), 'ok');
    return r;
  }
  function wireLoPanel() {
    const page = document.getElementById('phonesPage'); if (!page) return;
    const ui = loUi();
    drawLoFilters(); drawLoList(); drawLoPanel();
    const tabTo = (t) => { ui.tab = t; page.querySelectorAll('[data-lotab]').forEach((b) => { if (b.closest('.lo-nav')) { b.classList.toggle('on', b.dataset.lotab === t); b.setAttribute('aria-selected', b.dataset.lotab === t); } });
      page.querySelectorAll('[data-lopane]').forEach((x) => { x.hidden = x.dataset.lopane !== t; }); };
    const filterTo = (st) => { Object.assign(ui, { status: st, q: '', vendor: '', location: '', assigned: '' }); tabTo('phones'); drawLoFilters(); drawLoList(); };
    page.addEventListener('click', async (e) => {
      const t = e.target;
      const tb = t.closest('[data-lotab]'); if (tb) { tabTo(tb.dataset.lotab); return; }
      if (t.closest('[data-lorings]')) { clearInterval(S.loTimer); S.view = null; S.home = false; openRingGroups('manage'); return; }   // the same Ring groups page as Management
      const lf = t.closest('[data-lof]'); if (lf) { const f = lf.dataset.lof; if (f === 'ext' || f === 'calls') tabTo('ext'); else filterTo(f); return; }
      const la = t.closest('[data-loact]');
      if (la) { const a = la.dataset.loact;
        if (a === 'givenew') { tabTo('phones'); giveMany((S.lo.office.phones || []).filter((p) => !p.assigned && !p.ignored).map((p) => p.mac)); }
        if (a === 'addmany') addManyWeb();
        if (a.startsWith('f-')) filterTo(a.slice(2));
        if (a === 'stable') location.href = '/help/link.html#stable-address';
        if (a === 'relay') tabTo('relay');
        if (a === 'rings') { clearInterval(S.loTimer); S.view = null; S.home = false; openRingGroups('manage'); }
        return; }
      const th = t.closest('th[data-sort]'); if (th) { const k = th.dataset.sort; if (ui.sort === k) ui.dir *= -1; else { ui.sort = k; ui.dir = 1; } drawLoList(); return; }
      const bk = t.closest('[data-bulk]'); if (bk) { loBulk(bk.dataset.bulk); return; }
      const more = t.closest('[data-more]'); const row = t.closest('tr[data-mac]');
      if (more || (row && !t.closest('input,button,a,label,select'))) { const m = (more || row).dataset.more || row.dataset.mac; ui.cur = m; drawLoList(); drawLoPanel();
        if (window.innerWidth < 1100) document.getElementById('lopanel').scrollTop = 0; return; }
      if (t.closest('#lopclose')) { ui.cur = null; drawLoList(); drawLoPanel(); return; }
      if (t.closest('#loaddmany')) { addManyWeb(); return; }
      const pa = t.closest('[data-pa]'); if (pa) { loPhoneAction(pa.dataset.pa); return; }
      const pm = t.closest('#lopanel [data-m]'); if (pm) { const m = pm.dataset.m; const mac = ui.cur; const p = (S.lo.office.phones || []).find((x) => x.mac === mac);
        if (m === 'view') viewSetup(mac); if (m === 'trouble') troubleshoot(mac); if (m === 'replace') replacePhone(mac); if (m === 'adv' && p) byHand(p.extension); if (m === 'rename') renamePhone(mac); if (m === 'remove') removePhone(mac); return; }
      const gv = t.closest('#lopanel [data-give]'); if (gv) { giveTo(gv.dataset.give); return; }
      const wz = t.closest('#lopanel [data-wiz]'); if (wz) { addDeskPhone(wz.dataset.wiz); return; }
    });
    page.addEventListener('input', (e) => { if (e.target.id === 'loq') { ui.q = e.target.value; drawLoList(); } });
    page.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'lost') { ui.status = t.value; drawLoList(); } if (t.id === 'lovd') { ui.vendor = t.value; drawLoList(); } if (t.id === 'loloc') { ui.location = t.value; drawLoList(); } if (t.id === 'loas') { ui.assigned = t.value; drawLoList(); }
      if (t.id === 'loall') { const rows = loFiltered(); rows.forEach((r) => (t.checked ? ui.sel.add(r.mac) : ui.sel.delete(r.mac))); drawLoList(); }
      if (t.dataset.pick) { if (t.checked) ui.sel.add(t.dataset.pick); else ui.sel.delete(t.dataset.pick); drawLoList(); }
      if (t.name === 'to' && t.closest('#lopmove')) { const i = t.closest('#lopmove').querySelector('[name=shared]'); i.hidden = t.value !== '+shared'; if (!i.hidden) i.focus(); }
    });
    page.addEventListener('submit', async (e) => {
      const f = e.target; if (!['lopmove', 'lopname', 'lopsf'].includes(f.id)) return;
      e.preventDefault(); const v = Object.fromEntries(new FormData(f)); const mac = ui.cur; const btn = f.querySelector('.btn'); if (btn) btn.disabled = true;
      try {
        if (f.id === 'lopmove') {
          if (v.to === '+shared' && !String(v.shared || '').trim()) { loSay('Type a name for the shared phone, like Reception.', 'bad'); return; }
          await loSend(v.to === '+shared' ? 'phone_action' : 'assign_phone', v.to === '+shared' ? { mac, action: 'move', shared_name: String(v.shared).trim() } : { mac, extension: v.to }, loSay);
        }
        if (f.id === 'lopname') await loSend('name_phone', { mac, name: String(v.name || '').trim(), branch: String(v.branch || ''), note: String(v.note || '').trim() }, loSay);
        if (f.id === 'lopsf') {
          const keys = []; for (let i = 0; i < 12; i++) if (v[`kv${i}`]) keys.push({ value: v[`kv${i}`], label: v[`kl${i}`] || '' });
          const settings = Object.fromEntries(Object.entries({ label: v.label, displayName: v.displayName, timezone: v.timezone, timeFormat: v.timeFormat, language: v.language, ringtone: v.ringtone, ringVolume: v.ringVolume, dnd: v.dnd }).filter(([, x]) => x));
          if (keys.length) settings.lineKeys = keys;
          const ok = await loSend('phone_settings', { mac, settings }, loSay, 'Saving the phone\'s settings…');
          if (ok && e.submitter && e.submitter.value === 'restart') await loSend('phone_action', { mac, action: 'restart' }, loSay, 'Asking the phone to restart…');
        }
      } finally { if (btn) btn.disabled = false; }
    });
  }
  async function loPhoneAction(a) {
    const ui = loUi(); const mac = ui.cur; if (!mac) return;
    if (a === 'remove' && !(await ask('Remove this phone from the list? If it asks for its settings again, it shows up as New.', { yes: 'Remove', danger: true }))) return;
    const words = { restart: 'Asking the phone to restart…', resync: 'Asking the phone to fetch its settings…', find: 'Ringing the phone for 5 seconds…', ignore: 'Ignoring it…', unignore: 'Bringing it back…', remove: 'Removing it…' };
    const r = await loSend('phone_action', { mac, action: a }, loSay, words[a]);
    if (r && a === 'remove') { ui.cur = null; }
  }
  async function loBulk(a) {
    const ui = loUi(); if (a === 'clear') { ui.sel.clear(); drawLoList(); return; }
    const macs = [...ui.sel]; if (!macs.length) return;
    if (a === 'give') { giveMany(macs); return; }
    if (needs2step()) { security(); return; }
    const n = `${macs.length} phone${macs.length === 1 ? '' : 's'}`;
    let data = { action: a, macs };
    if (a === 'location') {
      const loc = await new Promise((resolve) => modal(`<h3>Move ${n}</h3><p>Their new location (one of your branches).</p><label class="f"><span>Location</span><select id="lomloc">${branchOptions('')}</select></label>
        <div class="mfoot"><button class="btn" id="cl">Cancel</button><button class="btn p" id="ok">Move</button></div>`, (d, close) => {
        d.querySelector('#cl').onclick = () => { close(); resolve(null); }; d.querySelector('#ok').onclick = () => { const v = d.querySelector('#lomloc').value; close(); resolve(v); }; }));
      if (loc == null) return; data.location = loc;
    }
    const askFor = { remove: [`Remove ${n}? Phones given to someone stop getting their settings, and all of them leave the list. A removed phone that asks again shows up as New.`, 'Remove', true],
      unassign: [`Take back ${n}? They stop getting their settings (they keep what they have until reset). To lock them out, also make new passwords for their people.`, 'Take back'],
      restart: [`Restart ${n}? Calls on them are cut off.`, 'Restart'],
      shared: [`Add ${n} as shared phones? Each gets its own new extension, named after the phone (or its location), like Reception or Meeting room.`, 'Add as shared'] }[a];
    if (askFor && !(await ask(askFor[0], { yes: askFor[1], danger: !!askFor[2] }))) return;
    if (a === 'shared') data.start = firstFreeExt();
    const r = await loSend('bulk_phones', data, phMsg, `Sending to Riyeser Link Office (${n})…`);
    if (r && ['remove', 'ignore', 'shared', 'unassign', 'unignore'].includes(a)) ui.sel.clear();
  }
  const firstFreeExt = () => (LB() ? LB().nextFree(201, ((S.lo.office || {}).extensions || []).map((x) => x.extension))[0] : '201') || '201';
  // Give to…: each ticked new phone to a person, or new extensions numbered in order (one change for all of them)
  function giveMany(macs) {
    if (needs2step()) return security();
    const list = (S.lo.office.phones || []).filter((p) => macs.includes(p.mac) && !p.assigned);
    if (!list.length) { phMsg('Tick new phones to give out.', 'warn'); return; }
    const opts = `<option value="">Who is it for?</option>${people().map((x) => `<option value="${esc(x.extension)}">${esc(x.extension)} · ${esc(x.name)}</option>`).join('')}`;
    modal(`<h3>Give ${list.length} phone${list.length === 1 ? '' : 's'} to…</h3>
      <label class="opt"><input type="radio" name="gm" value="each" checked> Choose a person for each</label>
      <div class="lo-givelist">${list.map((p) => `<div class="lo-gr"><span><b>${esc(p.name || [p.vendor, p.model].filter(Boolean).join(' ') || 'New phone')}</b> <span class="mono">${esc(prettyMac(p.mac))}</span>${p.ip ? ` <small>· ${esc(p.ip)}</small>` : ''}</span><select data-gto="${esc(p.mac)}" aria-label="Who ${esc(prettyMac(p.mac))} is for">${opts}</select></div>`).join('')}</div>
      <label class="opt"><input type="radio" name="gm" value="auto"> Give each its own new extension, in order, from <input id="gmstart" value="${esc(firstFreeExt())}" maxlength="3" inputmode="numeric" class="lo-n" aria-label="First extension"> up</label>
      <p class="muted small">New extensions are named after each phone (its name or location), or "Phone 201".</p><div id="gmstat" class="lo-stat"></div>
      <div class="mfoot"><button class="btn" id="cl">Cancel</button><button class="btn p" id="gmgo">Give them out</button></div>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      const say = (h, c) => { const el = d.querySelector('#gmstat'); el.className = `lo-stat ${c || ''}`; el.innerHTML = h; };
      d.querySelector('#gmstart').onfocus = () => { d.querySelector('[name=gm][value=auto]').checked = true; };
      d.querySelector('#gmgo').onclick = async () => {
        const auto = d.querySelector('[name=gm]:checked').value === 'auto'; const to = {};
        d.querySelectorAll('[data-gto]').forEach((x) => { if (x.value) to[x.dataset.gto] = x.value; });
        if (!auto && !Object.keys(to).length) { say('Choose who each phone is for, or give them new extensions in order.', 'bad'); return; }
        d.querySelector('#gmgo').disabled = true;
        const r = await loSend('bulk_phones', auto ? { action: 'give', macs: list.map((p) => p.mac), auto: true, start: d.querySelector('#gmstart').value } : { action: 'give', macs: Object.keys(to), to }, say);
        if (r) { loUi().sel.clear(); setTimeout(close, 1400); } else d.querySelector('#gmgo').disabled = false;
      };
    });
  }
  // Add several phones: paste MAC addresses or import a CSV, check every row here, fix it in place, then one change.
  function addManyWeb() {
    const o = S.lo.office; if (!o) return; if (needs2step()) return security();
    if (!LB()) { phMsg('This page needs reloading to add several phones.', 'bad'); return; }
    const st = { rows: [], mode: 'wait', start: firstFreeExt(), sent: false };
    const ctx = () => ({ phones: (o.phones || []).filter((p) => p.assigned).map((p) => ({ mac: p.mac, ext: p.extension })), found: (o.phones || []).filter((p) => !p.assigned).map((p) => ({ mac: p.mac, ignored: p.ignored })),
      people: people().map((x) => ({ ext: x.extension, name: x.name })), used: (o.extensions || []).filter((x) => x.type === 'group').map((x) => x.extension), start: st.start, auto: st.mode === 'auto', shared: st.mode === 'auto' });
    modal(`<div class="lo-many"><h3>Add several phones</h3>
      <p class="muted small">Paste MAC addresses, one per line, in any format (001565aabbcc, 00:15:65:AA:BB:CC, 00-15-65-…), or import a CSV with the columns MAC address, model or maker, extension, person (name or email), phone name and location. Only the MAC is needed.</p>
      <textarea id="amtext" spellcheck="false" placeholder="00:15:65:12:34:56&#10;000B82123457&#10;00-04-F2-AA-BB-CC" aria-label="MAC addresses or CSV"></textarea>
      <div class="lo-row"><label class="btn sm lo-file">Import a CSV…<input type="file" id="amfile" accept=".csv,.txt,text/csv,text/plain" hidden></label><a class="btn sm" id="amtpl" download="Riyeser desk phones template.csv">Download the CSV template</a><span class="muted small">Checked as you type.</span></div>
      <div class="lo-opts"><b>Phones with no person or extension:</b><label><input type="radio" name="ammode" value="wait" checked> wait under New</label>
        <label><input type="radio" name="ammode" value="auto"> each gets a new extension from <input id="amstart" class="lo-n" value="${esc(st.start)}" maxlength="3" inputmode="numeric" aria-label="First extension"> up</label></div>
      <datalist id="amppl">${people().map((x) => `<option value="${esc(x.name)}">`).join('')}</datalist><datalist id="amloc">${S.branches.map((b) => `<option value="${esc(b.name)}">`).join('')}</datalist>
      <div id="amprev"></div><div id="amstat" class="lo-stat"></div>
      <div class="mfoot"><span class="lo-sum" id="amsum" role="status"></span><button class="btn" id="cl">Close</button><button class="btn p" id="amgo" disabled>Add phones</button></div></div>`, (d, close) => {
      d.querySelector('.mcard').classList.add('lo-bigcard');
      const tpl = d.querySelector('#amtpl'); tpl.href = URL.createObjectURL(new Blob([LB().csvTemplate()], { type: 'text/csv' }));
      const say = (h, c) => { const el = d.querySelector('#amstat'); el.className = `lo-stat ${c || ''}`; el.innerHTML = h; };
      const draw = () => {
        const pv = LB().preview(st.rows, ctx()); const c = pv.counts;
        const badge = (r) => (r.state === 'ok' ? '<span class="lo-pill ok">OK</span>' : r.state === 'warn' ? '<span class="lo-pill wait">Check</span>' : r.state === 'skip' ? '<span class="lo-pill">Skip</span>' : '<span class="lo-pill bad">Fix</span>');
        d.querySelector('#amprev').innerHTML = st.rows.length ? `<div class="lo-tbox"><table class="lo lo-am"><thead><tr><th>#</th><th>MAC address</th><th>Model or maker</th><th>Ext.</th><th>Person</th><th>Phone name</th><th>Location</th><th>Check</th><th></th></tr></thead><tbody>
          ${pv.rows.map((r, i) => `<tr data-i="${i}"><td class="muted">${i + 1}</td><td><input class="mono" data-f="macText" value="${esc(r.macText)}" aria-label="MAC address, row ${i + 1}"></td>
            <td><input data-f="model" value="${esc(r.model)}" placeholder="${esc(r.vendorName || 'Not known')}" aria-label="Model or maker, row ${i + 1}"></td><td><input data-f="ext" value="${esc(st.rows[i].ext)}" placeholder="${esc(r.ext || '—')}" maxlength="3" inputmode="numeric" class="lo-n" aria-label="Extension, row ${i + 1}"></td>
            <td><input data-f="person" value="${esc(st.rows[i].person)}" list="amppl" placeholder="${esc(r.person ? r.person.name : '')}" aria-label="Person, row ${i + 1}"></td><td><input data-f="name" value="${esc(r.name)}" maxlength="40" aria-label="Phone name, row ${i + 1}"></td>
            <td><input data-f="location" value="${esc(r.location)}" maxlength="60" list="amloc" aria-label="Location, row ${i + 1}"></td>
            <td class="lo-chk">${badge(r)} ${r.vendorName ? `<b>${esc(r.vendorName)}</b>` : ''}${r.ext ? `${r.vendorName ? ' · ' : ''}ext. <b>${esc(r.ext)}</b>${r.person ? ` (${esc(r.person.name)})` : r.newExt ? ` (new: ${esc(r.extName)})` : ''}` : ''}${r.notes.length ? `<small>${esc(r.notes.join(' · '))}</small>` : ''}</td>
            <td><button class="btn sm" data-del="${i}" aria-label="Remove row ${i + 1}">✕</button></td></tr>`).join('')}</tbody></table></div>` : '';
        if (!st.sent) d.querySelector('#amsum').textContent = st.rows.length ? `${c.add} phone${c.add === 1 ? '' : 's'} to add${c.skip ? ` · ${c.skip} skipped (already added or twice in the list)` : ''}${c.error ? ` · ${c.error} to fix` : ''}${c.warn ? ` · ${c.warn} to check` : ''}` : '';
        const go = d.querySelector('#amgo'); go.disabled = !c.add; go.textContent = c.add ? `Add ${c.add} phone${c.add === 1 ? '' : 's'}` : 'Add phones';
      };
      const parse = () => { st.rows = LB().parseInput(d.querySelector('#amtext').value).rows; st.sent = false; draw(); };
      d.querySelector('#amtext').addEventListener('input', () => { clearTimeout(parse.t); parse.t = setTimeout(parse, 300); });
      d.querySelector('#amfile').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; if (f.size > 1024 * 1024) { say('That file is too big. Up to 1 MB.', 'bad'); return; } d.querySelector('#amtext').value = await f.text(); parse(); };
      d.querySelectorAll('[name=ammode]').forEach((r) => { r.onchange = () => { st.mode = d.querySelector('[name=ammode]:checked').value; draw(); }; });
      d.querySelector('#amstart').oninput = (e) => { st.start = e.target.value.replace(/\D/g, ''); draw(); };
      d.addEventListener('change', (e) => { const tr = e.target.closest('tr[data-i]'); if (!tr || !e.target.dataset.f) return; st.rows[Number(tr.dataset.i)][e.target.dataset.f] = e.target.value; draw(); });
      d.addEventListener('click', (e) => { const x = e.target.closest('[data-del]'); if (x) { st.rows.splice(Number(x.dataset.del), 1); draw(); } });
      d.querySelector('#cl').onclick = () => { close(); refreshPhones(); };
      d.querySelector('#amgo').onclick = async () => {
        const pv = LB().preview(st.rows, ctx()); const rows = pv.rows.filter((r) => r.state === 'ok' || r.state === 'warn').map((r) => ({ macText: r.macText, model: r.model, ext: st.rows[pv.rows.indexOf(r)].ext, person: st.rows[pv.rows.indexOf(r)].person, name: r.name, location: r.location }));
        d.querySelector('#amgo').disabled = true;
        const r = await loSend('bulk_phones', { action: 'add', rows, auto: st.mode === 'auto', shared: st.mode === 'auto', start: st.start }, say, `Sending ${rows.length} phone${rows.length === 1 ? '' : 's'} to Riyeser Link Office…`);
        if (!r) { d.querySelector('#amgo').disabled = false; return; }
        st.sent = true; d.querySelector('#amsum').textContent = (r.st.result && r.st.result.summary) || 'Added.';
        st.rows = pv.rows.filter((x) => x.state === 'error').map((x) => st.rows[pv.rows.indexOf(x)]); d.querySelector('#amtext').value = ''; draw();
      };
      d.querySelector('#amtext').focus(); draw();
    });
  }

  // A new phone found: choose who it's for.
  function giveTo(mac) {
    const o = S.lo.office; const p = o.phones.find((x) => x.mac === mac);
    modal(`<h3>Give this phone to…</h3><p>${esc([p.vendor, p.model].filter(Boolean).join(' ') || 'Desk phone')} · <span class="mono">${esc(prettyMac(mac))}</span>${p.ip ? ` · at ${esc(p.ip)}` : ''}</p>
      <div class="lo-who">${o.extensions.filter((x) => x.type === 'person').map((x) => `<button class="btn" data-to="${esc(x.extension)}"><b>${esc(x.extension)}</b> ${esc(x.name)}</button>`).join('')}</div>
      <div id="gstat" class="lo-stat"></div><p class="muted small">The phone sets itself up within a minute. If it doesn't, restart it.</p>
      <div class="mfoot"><button class="btn" id="cl">Close</button></div>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      const say = (h, c) => { d.querySelector('#gstat').className = `lo-stat ${c || ''}`; d.querySelector('#gstat').innerHTML = h; };
      d.querySelectorAll('[data-to]').forEach((b) => b.onclick = async () => { d.querySelectorAll('[data-to]').forEach((x) => { x.disabled = true; });
        const r = await sendCmd('assign_phone', { mac, extension: b.dataset.to }, say);
        if (r) setTimeout(close, 900); else d.querySelectorAll('[data-to]').forEach((x) => { x.disabled = false; }); });
    });
  }
  // Set up a phone by hand: the details to type into any SIP phone or app. The password only on Show.
  function byHand(ext) {
    const o = S.lo.office; const x = o.extensions.find((e) => e.extension === ext) || { name: '' };
    const addr = o.phone_server || (o.addresses || [])[0] || ''; let pw = null; let busyShow = false;
    modal(`<h3>Set up a phone by hand <small class="lo-h3s">Advanced setup (manual SIP)</small></h3><p><b>${esc(ext)}</b> · ${esc(x.name)}. Type these into the phone's SIP account settings, or into a SIP app such as Linphone or Zoiper.</p>
      <dl class="lo-sip"><dt>Server address</dt><dd><code>${esc(addr)}</code><button class="btn sm" data-cp="${esc(addr)}">Copy</button></dd>
        <dt>Port</dt><dd><code>${esc(o.sip_port || 5060)}</code></dd>
        <dt>Username</dt><dd><code>${esc(ext)}</code><button class="btn sm" data-cp="${esc(ext)}">Copy</button></dd>
        <dt>Password</dt><dd><code id="pw">••••••••••••••••</code><button class="btn sm" id="show">Show</button><button class="btn sm" id="cppw">Copy</button></dd></dl>
      <p class="muted small">Authentication name: the same as the username. Transport: UDP. The phone must be on the same office network as ${esc(o.pc_name || 'the Riyeser Link Office PC')}. Showing a password is recorded in your company's 🕘 History.</p>
      ${menusHtml('hmenus')}
      <div id="hstat" class="lo-stat"></div>
      <div class="mfoot"><button class="btn" id="newpw" style="margin-right:auto">Make a new password</button><button class="btn p" id="cl">Done</button></div>`, (d, close) => {
      const say = (h, c) => { const el = d.querySelector('#hstat'); el.className = `lo-stat ${c || ''}`; el.innerHTML = h; };
      d.querySelector('#cl').onclick = () => { pw = null; close(); };
      d.querySelectorAll('[data-cp]').forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.cp); b.textContent = 'Copied'; } catch { /* select it */ } });
      const show = async () => {
        if (pw) return pw; if (busyShow) return null; busyShow = true;
        try {
          const { kp, jwk } = await oneOffKey();
          const r = await sendCmd('reveal_password', { extension: ext, key: jwk }, say, { wantReveal: true, sending: 'Asking Riyeser Link Office for the password…' });
          if (!r) return null;
          const sealed = await api.linkRevealTake(r.id);
          if (!sealed) { say('That password was already shown, or 5 minutes have passed. Press Show again.', 'bad'); return null; }
          pw = await openSealed(kp, sealed);
          d.querySelector('#pw').textContent = pw; d.querySelector('#show').textContent = 'Hide';
          say('Shown to you only, on this screen. It isn\'t kept anywhere online.', 'ok');
          return pw;
        } catch (err) { say(esc(plainError(err)), 'bad'); return null; } finally { busyShow = false; }
      };
      d.querySelector('#show').onclick = async () => {
        if (pw && d.querySelector('#show').textContent === 'Hide') { d.querySelector('#pw').textContent = '••••••••••••••••'; d.querySelector('#show').textContent = 'Show'; return; }
        if (pw) { d.querySelector('#pw').textContent = pw; d.querySelector('#show').textContent = 'Hide'; return; }
        await show(); };
      d.querySelector('#cppw').onclick = async () => { const v = await show(); if (!v) return; try { await navigator.clipboard.writeText(v); d.querySelector('#cppw').textContent = 'Copied'; } catch { /* shown instead */ } };
      d.querySelector('#newpw').onclick = async () => {
        if (!(await ask(`Make a new password for extension ${ext}? Phones using the old one stop working until they get the new one. Desk phones set up by Riyeser Link Office get it when they restart.`))) return;
        pw = null; d.querySelector('#pw').textContent = '••••••••••••••••'; d.querySelector('#show').textContent = 'Show';
        const r = await sendCmd('new_password', { extension: ext }, say);
        if (r) say('New password made. Press <b>Show</b> to see it. Restart desk phones that Riyeser Link Office set up, so they get it.', 'ok');
      };
    });
  }

  // ------------------------------------------------------------------ Desk phones list, Add desk phone, ⋯ menu (Settings → Desk phones)
  // A desk phone's status: Online (connected now), Configuring (fetched its settings, not connected yet), Offline (was
  // connected, isn't now), Waiting for phone (given to someone, hasn't asked for its settings yet). The same rules as
  // Riyeser Link Office's own screen (desktop/src/renderer/link-text.js phoneStatus).
  function phoneStatus(p, now = Date.now()) {
    const t = (x) => (x ? Date.parse(x) : 0); const fetched = t(p.provisioned_at); const reg = t(p.last_registered);
    if (p.registered) return ['Online', 'ok'];
    if (fetched && fetched > reg && now - fetched < 15 * 60000) return ['Configuring', 'cfg'];
    if (reg) return ['Offline', 'bad'];
    if (fetched) return ['Configuring', 'cfg'];
    return ['Waiting for phone', 'wait'];
  }
  const statusPill = (p, now) => { const [t, c] = phoneStatus(p, now); return `<span class="lo-pill ${c}" data-st="${esc(t)}"><i aria-hidden="true"></i>${esc(t)}</span>`; };
  const phoneLabel = (p) => p.name || [p.vendor, p.model].filter(Boolean).join(' ') || 'Desk phone';
  const modelLine = (p) => `${esc([p.vendor, p.model].filter(Boolean).join(' ') || 'Desk phone')} · <span class="mono">${esc(prettyMac(p.mac))}</span>`;
  const checkIn = (p) => (p.registered ? 'Now' : p.last_registered ? ago(p.last_registered) : 'Never');
  const SVG_PHONE = '<svg class="pic" viewBox="0 0 64 48" aria-hidden="true"><rect x="6" y="14" width="52" height="30" rx="5" fill="#e0f2f7" stroke="#0e7490" stroke-width="2"/><path d="M10 14c0-6 6-10 22-10s22 4 22 10" fill="none" stroke="#0e7490" stroke-width="5" stroke-linecap="round"/><rect x="14" y="19" width="18" height="9" rx="2" fill="#fff" stroke="#0e7490" stroke-width="1.5"/>'
    + [0, 1, 2].map((r) => [0, 1, 2].map((c) => `<circle cx="${40 + c * 6}" cy="${21 + r * 7}" r="2" fill="#0e7490"/>`).join('')).join('') + '</svg>';
  const SVG_SOCKET = '<svg class="pic" viewBox="0 0 64 48" aria-hidden="true"><rect x="8" y="6" width="34" height="36" rx="4" fill="#f8fafc" stroke="#64708a" stroke-width="2"/><path d="M17 18h16v12h-4v4h-8v-4h-4z" fill="#fff" stroke="#64708a" stroke-width="2"/><path d="M25 30c0 8 6 12 14 12h20" fill="none" stroke="#1f62f0" stroke-width="4" stroke-linecap="round"/><text x="25" y="15" font-size="6" text-anchor="middle" fill="#64708a" font-family="sans-serif">LAN</text></svg>';
  // Where to type the details on common desk phones. Menus differ by model, so this stays general.
  const PHONE_MENUS = [
    ['Yealink', 'Type the phone\'s IP address into a web browser (press <b>OK</b> on the phone to see it). Sign in, then go to <b>Account → Register</b>. Turn <b>Line Active</b> on and fill in <b>Register Name</b> and <b>User Name</b> (your extension), <b>Password</b>, and <b>Server Host</b> (the server address) with port 5060.'],
    ['Grandstream', 'Type the phone\'s IP address into a web browser (it\'s in the phone\'s <b>Status</b> menu). Sign in, then go to <b>Account → Account 1 → General Settings</b>. Set <b>Account Active</b> to Yes, then fill in <b>SIP Server</b>, <b>SIP User ID</b> and <b>Authenticate ID</b> (your extension) and <b>Authenticate Password</b>.'],
    ['Snom', 'Type the phone\'s IP address into a web browser (it\'s under the phone\'s settings or info menu). Go to <b>Identity 1 → Login</b>, then fill in <b>Account</b> (your extension), <b>Password</b> and <b>Registrar</b> (the server address).'],
    ['Polycom / Poly', 'Type the phone\'s IP address into a web browser, starting with https:// (it\'s under <b>Settings → Status → Network</b> on the phone). Sign in as Admin, then go to <b>Settings → Lines → Line 1</b>. Fill in <b>Address</b>, <b>Auth User ID</b> (your extension), <b>Password</b>, and <b>Server 1 Address</b> with port 5060.'],
  ];
  const menusHtml = (id) => `<details class="lo-menus" id="${id}"><summary>Where do I type these on my phone?</summary>
    <p class="muted small">Every phone has a settings web page at its own IP address. There, the place for these details is usually called <b>Account</b> or <b>Line</b>, then <b>Register</b>. Menus differ by model, so check the phone's manual if yours looks different.</p>
    <dl>${PHONE_MENUS.map(([m, t]) => `<dt>${m}</dt><dd>${t}</dd>`).join('')}</dl></details>`;
  // The office PC's checklist when a phone won't connect.
  function troubleHtml(p, o, now) {
    const fresh = o && now - Date.parse(o.last_seen) < OFFLINE_AFTER;
    return `<div class="lo-trouble"><h4>🛠 Troubleshoot</h4><ol class="lo-check">
      <li><b>Power.</b> Is the phone's screen on? Many desk phones need power over the network cable (PoE) or their own power adapter.</li>
      <li><b>Network cable in the LAN port.</b> Plug the cable from the wall (or the network switch) into the phone's <b>LAN</b> port, not its <b>PC</b> port.</li>
      <li><b>Same office network.</b> The phone must be on the same office network as the Riyeser Link Office PC${o && o.pc_name ? ` (${esc(o.pc_name)})` : ''}. A phone at home or at another site can connect too, once your owner or admin has switched on the Riyeser relay (Phones → Sites and the Riyeser relay).</li>
      <li><b>The office PC is on and online.</b> ${o ? `Riyeser Link Office last reported <b>${ago(o.last_seen)}</b>${fresh ? '.' : '. Check the PC is on, awake and connected to the internet.'}` : 'Riyeser Link Office hasn\'t reported in yet.'}</li>
      <li><b>Restart the phone.</b> Unplug its power (or the network cable, for PoE) for 10 seconds, then plug it back in.</li></ol>
      ${p ? `<p class="small muted">Last check-in: <b>${esc(checkIn(p))}</b> · Last settings fetch: <b>${p.provisioned_at ? esc(ago(p.provisioned_at)) : 'never'}</b></p>` : ''}
      <button class="btn" data-report="${p ? esc(p.mac) : ''}">🛠 Report a phone issue</button></div>`;
  }
  // "Report a phone issue": the Get help form, filled in with the phone's details.
  function reportPhone(p, ext, extra = '') {
    const [st] = p ? phoneStatus(p) : ['No desk phone'];
    const lines = [p ? `Phone: ${[p.vendor, p.model].filter(Boolean).join(' ') || 'Desk phone'}${p.name ? ` (${p.name})` : ''}` : 'Phone: none yet',
      p ? `MAC: ${prettyMac(p.mac)}` : '', p ? `Connected: ${p.registered ? 'yes' : 'no'} (${st}, last check-in ${checkIn(p)})` : '', extra, '', 'What\'s happening: '].filter((x, i) => x || i > 3);
    getHelp(S.team.id, { topic: 'program', subject: `Phone problem: extension ${ext || '?'}`, message: lines.join('\n') });
  }
  const testKey = () => `riyeser.link.testcall.${S.team.id}`;
  const testTicked = () => { try { return localStorage.getItem(testKey()) === '1'; } catch { return false; } };
  const setTestTicked = (v) => { try { if (v) localStorage.setItem(testKey(), '1'); else localStorage.removeItem(testKey()); } catch { /* private mode */ } };
  // "Set up your office phones": 5 steps that tick themselves off from what Riyeser Link Office reports.
  function setupSteps(offices, now) {
    const phones = offices.flatMap((x) => x.phones || []); const last = offices[0];
    const fresh = offices.some((x) => now - Date.parse(x.last_seen) < 10 * 60000);
    const called = offices.some((x) => x.counts && ((x.counts.calls_made || 0) > 0 || (x.counts.calls_in_progress || 0) > 0));
    return [
      { t: 'Install Riyeser Link Office on a PC at the office that stays on.', s: 'Get it from <b>Riyeser Central → Add a program</b>, or from <a href="/downloads.html">riyeser.com → Downloads</a>.', done: offices.length > 0, act: '<a class="btn sm" href="/help/link.html#desk-phones">How to install</a>' },
      { t: 'Sign in on that PC.', s: last && !fresh ? `Riyeser Link Office last reported ${ago(last.last_seen)}. Is the PC on, and signed in to your Riyeser account?` : 'Open Riyeser Link Office and sign in with your Riyeser account. It brings in your people and extensions.', done: fresh },
      { t: 'Plug in your desk phones.', s: 'Into a network socket at the office, and into power.', done: phones.length > 0, act: offices.length ? '<button class="btn sm" data-step="add">+ Add desk phone</button>' : '' },
      { t: 'Give each phone to a person.', s: 'New phones show up below. Choose who each one is for.', done: phones.length > 0 && phones.every((p) => p.assigned), act: phones.some((p) => !p.assigned) ? '<button class="btn sm" data-step="found">New phones found</button>' : '' },
      { t: 'Make a test call.', s: 'Pick up a desk phone and dial another extension.', done: called || testTicked(), act: offices.length ? '<button class="btn sm" data-step="test">Done</button>' : '' },
    ];
  }
  function setupHtml(steps) {
    const n = steps.filter((x) => x.done).length;
    if (n === steps.length && !S.loStepsOpen) return '<div class="lo-setdone" id="losetup"><b>✓ Office phones are set up</b> · <button class="linkbtn" data-step="show">Show the steps</button></div>';
    return `<section class="lo-card lo-setup" id="losetup"><div class="lo-sethead"><h2>Set up your office phones</h2><span class="muted small">${n} of ${steps.length} done</span></div>
      <ol class="lo-tick">${steps.map((x, i) => `<li class="${x.done ? 'done' : ''}"><span class="tk" aria-hidden="true">${x.done ? '✓' : i + 1}</span><div><b>${x.t}</b><small>${x.s}</small></div>${!x.done && x.act ? x.act : ''}</li>`).join('')}</ol>
      ${n === steps.length ? '<button class="linkbtn" data-step="hide">Hide the steps</button>' : ''}</section>`;
  }
  // The new phone's progress, live: Waiting for phone → Configuring → Online (checks every few seconds).
  function liveStatus(box, mac, onOnline) {
    const stages = ['Waiting for phone', 'Configuring', 'Online'];
    const draw = () => {
      const st = S.lo.status || {}; const now = st.now ? Date.parse(st.now) : Date.now();
      const p = ((S.lo.office || {}).phones || []).find((x) => x.mac === mac);
      const [t] = p ? phoneStatus(p, now) : ['Waiting for phone']; const cur = t === 'Offline' ? 0 : stages.indexOf(t);
      box.innerHTML = `<div class="lo-live" data-st="${esc(t)}">${stages.map((s, i) => `<span class="${i < cur ? 'past' : i === cur ? 'now' : ''}">${i < cur ? '✓ ' : ''}${s}</span>`).join('<i aria-hidden="true">→</i>')}</div>`;
      if (t === 'Online' && onOnline) { const f = onOnline; onOnline = null; f(); }
      return t;
    };
    draw();
    const tick = async () => {
      if (!document.body.contains(box)) return;
      try { S.lo.status = await api.linkStatus(S.team.id); const offs = (S.lo.status && S.lo.status.offices) || [];
        S.lo.office = offs.find((x) => S.lo.office && x.office_id === S.lo.office.office_id) || offs[0] || S.lo.office; } catch { /* try again */ }
      if (draw() !== 'Online') setTimeout(tick, 4000);
    };
    setTimeout(tick, 2500);
  }
  const people = () => ((S.lo.office || {}).extensions || []).filter((x) => x.type === 'person');
  const extName = (ext) => (((S.lo.office || {}).extensions || []).find((x) => x.extension === ext) || {}).name || '';
  const branchOptions = (cur) => `<option value="">No location</option>${S.branches.map((b) => `<option${b.name === cur ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}`;
  // Add desk phone: name → location → extension → identify the handset → plug it in (live status) → test call.
  function addDeskPhone(preMac) {
    const o = S.lo.office; if (!o) return; if (needs2step()) return security();
    const w = { step: 1, name: '', branch: '', ext: '', pick: preMac || '', mac: '', vendor: '', sn: '' };
    const found = () => (S.lo.office.phones || []).filter((p) => !p.assigned);
    modal('<div id="wiz"></div>', (d, close) => {
      const root = d.querySelector('#wiz');
      const nav = (back, next, nextLabel = 'Next') => `<div class="mfoot">${back ? '<button type="button" class="btn" data-w="back">Back</button>' : '<button type="button" class="btn" data-w="close">Cancel</button>'}${next ? `<button class="btn p">${nextLabel}</button>` : ''}</div>`;
      const head = (t) => `<p class="lo-wstep">Step ${w.step} of 6</p><h3>${t}</h3>`;
      const draw = () => {
        let h = '';
        if (w.step === 1) h = `${head('Name the phone')}<p>So everyone knows which phone is which, like <b>Reception</b> or <b>Workshop</b>.</p>
          <label class="f"><span>Phone name</span><input name="name" maxlength="40" required value="${esc(w.name)}" placeholder="e.g. Reception"></label>${nav(false, true)}`;
        if (w.step === 2) h = `${head('Choose a location')}<p>Which branch is it at?</p><label class="f"><span>Location</span><select name="branch">${branchOptions(w.branch)}</select></label>${nav(true, true)}`;
        if (w.step === 3) h = `${head('Choose the extension')}<p>Whose number rings on this phone?</p><div class="lo-pickx">${people().map((x) => `<label class="opt"><input type="radio" name="ext" value="${esc(x.extension)}"${w.ext === x.extension ? ' checked' : ''} required> <b>${esc(x.extension)}</b> ${esc(x.name)}</label>`).join('') || '<p class="muted">No one has an extension yet. Give people extensions under ⚙ Branches and extensions.</p>'}</div>
          <p class="muted small">A shared phone, such as Reception? Give it to the person who sits there, or add a person called Reception on the Riyeser Link Office PC (People tab) and put them in the ring group. Callers can then ring the whole group.</p>${nav(true, true)}`;
        if (w.step === 4) h = `${head('Identify the handset')}<p>Pick it from the new phones found, or type the details from the label under the phone.</p>
          <div class="lo-pickx">${found().map((p) => `<label class="opt"><input type="radio" name="pick" value="${esc(p.mac)}"${w.pick === p.mac ? ' checked' : ''}> <b>New phone found:</b> ${modelLine(p)}${p.ip ? ` <small>at ${esc(p.ip)}</small>` : ''}</label>`).join('')}
          <label class="opt"><input type="radio" name="pick" value=""${!w.pick ? ' checked' : ''}> <b>Type its MAC address</b></label>
          <label class="opt lo-off" title="Coming with Riyeser Link Chat Cloud"><input type="radio" disabled> Use a setup code <small>Coming with Riyeser Link Chat Cloud.</small></label></div>
          <div id="wtyped"${w.pick ? ' hidden' : ''}><div class="f2"><label class="f"><span>MAC address</span><input name="mac" value="${esc(w.mac)}" placeholder="e.g. 00:15:65:12:34:56" autocomplete="off" spellcheck="false"></label>
            <label class="f"><span>S/N <small class="muted">(optional)</small></span><input name="sn" maxlength="40" value="${esc(w.sn)}" autocomplete="off" spellcheck="false"></label></div>
            <label class="f"><span>Maker</span><select name="vendor"><option value="">Not sure</option>${['yealink', 'grandstream', 'snom', 'polycom'].map((v) => `<option value="${v}"${w.vendor === v ? ' selected' : ''}>${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select></label></div>
          <details class="lo-label"><summary>Where's the label?</summary><img src="/assets/help/phone-label.webp" alt="The label under a desk phone, showing its MAC and S/N, above the LAN port" loading="lazy">
            <p class="small muted">Turn the phone over. The label shows <b>MAC</b> (12 letters and numbers, like 00:15:65:12:34:56) and <b>S/N</b> (the serial number). It's often on the box too. Labels differ by model.</p></details>
          <div id="wstat" class="lo-stat"></div>${nav(true, true, 'Add phone')}`;
        if (w.step === 5) h = `${head('Plug it in')}<div class="lo-plug">${SVG_SOCKET}${SVG_PHONE}<p>Plug the network cable into the phone's <b>LAN</b> port (not the PC port), and plug in power if it has an adapter. It sets itself up in a minute or two.</p></div>
          ${w.warn ? `<div class="lo-stat warn">${w.warn}</div>` : ''}<div id="wlive"></div><p class="muted small">Not moving? <button type="button" class="linkbtn" data-w="trouble">Troubleshoot</button></p><div id="wtrouble"></div>
          <div class="mfoot"><button type="button" class="btn" data-w="close">Close</button><button class="btn p" id="wnext" disabled>Next: test call</button></div>`;
        if (w.step === 6) h = `${head('Make a test call')}<p>Pick up the new phone and dial another extension${S.lo.office && (S.lo.office.extensions || []).find((x) => x.type === 'group') ? `, or ${esc(S.lo.office.extensions.find((x) => x.type === 'group').extension)} to ring ${esc(S.lo.office.extensions.find((x) => x.type === 'group').name)}` : ''}.</p>
          <label class="opt"><input type="checkbox" name="ok"${testTicked() ? ' checked' : ''}> The test call worked</label>
          <div class="mfoot"><button class="btn p">Finish</button></div>`;
        root.innerHTML = `<form id="wf">${h}</form>`;
        const f = root.querySelector('#wf'); const i = f.querySelector('input:not([type=radio]):not([type=checkbox]),select'); if (i && w.step < 4) i.focus();
        f.querySelectorAll('[data-w]').forEach((b) => b.onclick = () => {
          if (b.dataset.w === 'back') { w.step -= 1; draw(); } else if (b.dataset.w === 'close') { close(); refreshPhones(); }
          else if (b.dataset.w === 'trouble') { const t = f.querySelector('#wtrouble'); const p = (S.lo.office.phones || []).find((x) => x.mac === w.mac); t.innerHTML = troubleHtml(p, S.lo.office, Date.now()); wireReport(t, w.ext); } });
        f.querySelectorAll('input[name=pick]').forEach((r) => r.onchange = () => { f.querySelector('#wtyped').hidden = !!f.querySelector('input[name=pick]:checked').value; });
        if (w.step === 5) liveStatus(f.querySelector('#wlive'), w.mac, () => { const n = f.querySelector('#wnext'); if (n) { n.disabled = false; n.focus(); } });
        f.onsubmit = async (e) => {
          e.preventDefault(); const v = new FormData(f);
          if (w.step === 1) { w.name = String(v.get('name') || '').trim(); if (!w.name) return; }
          if (w.step === 2) w.branch = String(v.get('branch') || '');
          if (w.step === 3) { w.ext = String(v.get('ext') || ''); if (!w.ext) return; }
          if (w.step === 4) {
            let last = ''; const say = (html, cls) => { last = html; const el = f.querySelector('#wstat'); el.className = `lo-stat ${cls || ''}`; el.innerHTML = html; };
            w.pick = String(v.get('pick') || ''); w.mac = String(v.get('mac') || ''); w.vendor = String(v.get('vendor') || ''); w.sn = String(v.get('sn') || '').trim();
            const mac = (w.pick || w.mac).replace(/[\s:.-]/g, '').toLowerCase();
            if (!/^[0-9a-f]{12}$/.test(mac)) { say('That isn\'t a MAC address. It\'s 12 letters and numbers, on the label under the phone (like 00:15:65:12:34:56).', 'bad'); return; }
            w.mac = mac; f.querySelector('.btn.p').disabled = true;
            const data = { mac, extension: w.ext }; if (!w.pick && w.vendor) data.vendor = w.vendor;
            const r = await sendCmd(w.pick ? 'assign_phone' : 'add_phone', data, say, { sending: 'Adding the phone…' });
            // the name and location are extras: an older Riyeser Link Office (or database) can't keep them yet, and the phone still works
            w.warn = r && !(await sendCmd('name_phone', { mac, name: w.name, branch: w.branch, note: w.sn ? `S/N ${w.sn}` : '' }, say, { sending: 'Saving its name and location…' }))
              ? `The phone is added, but its name and location weren't saved: ${last}` : '';
            if (!r) { f.querySelector('.btn.p').disabled = false; const t = document.createElement('div'); t.innerHTML = troubleHtml(null, S.lo.office, Date.now()); f.querySelector('#wstat').after(t); wireReport(t, w.ext); return; }
          }
          if (w.step === 6) { setTestTicked(!!v.get('ok')); close(); refreshPhones(); return; }
          w.step += 1; draw();
        };
      };
      draw();
    });
  }
  function wireReport(root, ext) {
    root.querySelectorAll('[data-report]').forEach((b) => b.onclick = () => {
      const p = ((S.lo.office || {}).phones || []).find((x) => x.mac === b.dataset.report);
      reportPhone(p, ext || (p && p.extension), S.lo.office ? `Riyeser Link Office: ${S.lo.office.pc_name || 'office PC'}, last reported ${ago(S.lo.office.last_seen)}` : '');
    });
  }
  function viewSetup(mac) {
    const o = S.lo.office; const p = o.phones.find((x) => x.mac === mac); if (!p) return;
    modal(`<h3>Setup: ${esc(phoneLabel(p))}</h3><dl class="lo-kv lo-vs"><dt>Name</dt><dd>${esc(p.name || '—')}</dd><dt>Extension</dt><dd><b>${esc(p.extension)}</b> ${esc(extName(p.extension))}</dd>
        <dt>Location</dt><dd>${esc(p.location || '—')}</dd><dt>Phone</dt><dd>${modelLine(p)}</dd>${p.note ? `<dt>Note</dt><dd>${esc(p.note)}</dd>` : ''}
        <dt>Last check-in</dt><dd>${esc(checkIn(p))}</dd><dt>Settings fetched</dt><dd>${p.provisioned_at ? esc(ago(p.provisioned_at)) : 'Not yet'}</dd></dl>
      <ol class="lo-steps"><li>Plug the network cable into the phone's <b>LAN</b> port, and plug in power if it has an adapter.</li><li>The phone asks the office for its settings (<b>Configuring</b>), then connects (<b>Online</b>). If it hasn't within a few minutes, restart it.</li><li>Make a test call: dial another extension.</li></ol>
      <div id="vlive"></div><div class="mfoot"><button class="btn" data-t="1">Troubleshoot</button><button class="btn p" id="cl">Close</button></div>`, (d, close) => {
      d.querySelector('#cl').onclick = close; d.querySelector('[data-t]').onclick = () => { close(); troubleshoot(mac); };
      liveStatus(d.querySelector('#vlive'), mac);
    });
  }
  function troubleshoot(mac) {
    const o = S.lo.office; const p = o.phones.find((x) => x.mac === mac);
    modal(`<h3>${esc(p ? phoneLabel(p) : 'Desk phone')}: not connecting</h3>${p ? `<p>${modelLine(p)} · ${statusPill(p)}</p>` : ''}${troubleHtml(p, o, Date.parse((S.lo.status || {}).now || '') || Date.now())}
      <div class="mfoot"><button class="btn p" id="cl">Close</button></div>`, (d, close) => { d.querySelector('#cl').onclick = close; wireReport(d, p && p.extension); });
  }
  function renamePhone(mac) {
    const p = S.lo.office.phones.find((x) => x.mac === mac); if (!p) return;
    modal(`<h3>Rename or move</h3><p>${modelLine(p)}</p><form id="rnf"><label class="f"><span>Phone name</span><input name="name" maxlength="40" value="${esc(p.name || '')}" placeholder="e.g. Reception"></label>
      <label class="f"><span>Location</span><select name="branch">${branchOptions(p.location || '')}</select></label><div id="rstat" class="lo-stat"></div>
      <div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">Save</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = close;
      const say = (h, c) => { const el = d.querySelector('#rstat'); el.className = `lo-stat ${c || ''}`; el.innerHTML = h; };
      d.querySelector('#rnf').onsubmit = async (e) => { e.preventDefault(); const v = new FormData(e.target);
        if (await sendCmd('name_phone', { mac, name: String(v.get('name') || '').trim(), branch: String(v.get('branch') || ''), note: p.note || '' }, say)) setTimeout(close, 700); };
    });
  }
  function removePhone(mac) {
    modal('<h3>Remove this phone from its person?</h3><p>Riyeser Link Office stops giving it settings. To lock it out completely, also make a new password for that person.</p><div class="mfoot"><button class="btn" id="cl">Cancel</button><button class="btn p" id="ok">Remove</button></div>', (d, close) => {
      d.querySelector('#cl').onclick = close; d.querySelector('#ok').onclick = () => { close(); sendCmd('unassign_phone', { mac }, phMsg); };
    });
  }
  // Replace phone: the new handset keeps the extension, name and location; the old one stops getting its settings.
  function replacePhone(mac) {
    const o = S.lo.office; const old = o.phones.find((x) => x.mac === mac); if (!old) return;
    const found = o.phones.filter((p) => !p.assigned);
    modal(`<h3>Replace ${esc(phoneLabel(old))}</h3><p>Now: ${modelLine(old)} · extension <b>${esc(old.extension)}</b> ${esc(extName(old.extension))}</p>
      <form id="rpf"><span class="pkh">The new phone</span><div class="lo-pickx">${found.map((p) => `<label class="opt"><input type="radio" name="pick" value="${esc(p.mac)}"> <b>New phone found:</b> ${modelLine(p)}</label>`).join('')}
        <label class="opt"><input type="radio" name="pick" value="" checked> <b>Type its MAC address</b></label></div>
        <div class="f2" id="rptyped"><label class="f"><span>MAC address</span><input name="mac" placeholder="e.g. 00:15:65:12:34:56" autocomplete="off" spellcheck="false"></label>
          <label class="f"><span>Maker</span><select name="vendor"><option value="">Not sure</option><option value="yealink">Yealink</option><option value="grandstream">Grandstream</option><option value="snom">Snom</option><option value="polycom">Polycom</option></select></label></div>
        <div class="lo-warn" id="rpprev">The old phone (MAC ${esc(prettyMac(old.mac))}) stops getting its settings now; it keeps working until it's restarted or reset. To lock it out straight away, also make a new password.
          The new phone keeps extension <b>${esc(old.extension)}</b>${old.name ? `, the name <b>${esc(old.name)}</b>` : ''}${old.location ? ` and the location <b>${esc(old.location)}</b>` : ''}.</div>
        <div id="rpstat" class="lo-stat"></div><div id="rplive"></div>
        <div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p" id="rpgo">Replace phone</button></div></form>`, (d, close) => {
      d.querySelector('#cl').onclick = () => { close(); refreshPhones(); };
      const f = d.querySelector('#rpf');
      f.querySelectorAll('input[name=pick]').forEach((r) => r.onchange = () => { f.querySelector('#rptyped').hidden = !!f.querySelector('input[name=pick]:checked').value; });
      const say = (h, c) => { const el = d.querySelector('#rpstat'); el.className = `lo-stat ${c || ''}`; el.innerHTML = h; };
      f.onsubmit = async (e) => { e.preventDefault(); const v = new FormData(f);
        const picked = String(v.get('pick') || ''); const nm = (picked || String(v.get('mac') || '')).replace(/[\s:.-]/g, '').toLowerCase();
        if (!/^[0-9a-f]{12}$/.test(nm)) { say('That isn\'t a MAC address. It\'s 12 letters and numbers, on the label under the phone (like 00:15:65:12:34:56).', 'bad'); return; }
        if (nm === old.mac) { say('That\'s the same phone. Choose the new one.', 'bad'); return; }
        d.querySelector('#rpgo').disabled = true;
        const data = { mac: nm, extension: old.extension }; if (!picked && v.get('vendor')) data.vendor = String(v.get('vendor'));
        const ok = await sendCmd('unassign_phone', { mac: old.mac }, say, { sending: 'Taking the old phone off…' })
          && await sendCmd(picked ? 'assign_phone' : 'add_phone', data, say, { sending: 'Giving the new phone the same extension…' });
        if (!ok) { d.querySelector('#rpgo').disabled = false; return; }
        if (old.name || old.location) await sendCmd('name_phone', { mac: nm, name: old.name || '', branch: old.location || '', note: '' }, say, { sending: 'Keeping its name and location…' });   // an extra: the phone works either way
        say(`Replaced. Plug in the new phone: it keeps extension ${esc(old.extension)}.`, 'ok'); d.querySelector('#rpgo').hidden = true; d.querySelector('#cl').textContent = 'Close';
        liveStatus(d.querySelector('#rplive'), nm);
      };
    });
  }

  // ------------------------------------------------------------------ Management › Connections (owners and admins)
  // The business's website or online shop: API keys, the post box, the request log, webhooks and the booking widget.
  // Every call is an api_* function in team-chat.sql that checks "owner or admin with two-step sign-in" (aal2) itself;
  // this page also sits behind Management's fresh code. Staff never see it. A database without the api_* part of
  // team-chat.sql answers PGRST202: the page then says it isn't set up yet.
  const CN = {
    SCOPES: [['bookings:write', 'Send bookings', 'Booking requests go to Riyeser Bookings'], ['enquiries:write', 'Send enquiries', 'Questions and quote requests from a contact form'],
      ['orders:write', 'Send orders', 'Online orders go to Riyeser POS (or Accounting, as invoices)'], ['customers:write', 'Add or update customers', 'For sign-up and newsletter forms'],
      ['quotes:write', 'Accept quotes', 'Customers accept a quote online'], ['payments:write', 'Record invoice payments', 'Payments taken on your website'],
      ['availability:read', 'See free booking times', 'Services, staff and open times you publish'], ['catalog:read', 'See products and services', 'Names, descriptions and categories'],
      ['prices:read', 'See prices', 'Prices of active items'], ['stock:read', 'See stock levels', 'How many are in stock']],
    WIDGET: ['availability:read', 'bookings:write', 'enquiries:write'],
    PRESETS: [['widget', 'Website booking widget', 'For the booking form or enquiry form on your website. Safe to put in a web page: it can only see available times and send bookings and enquiries, only from the websites you list.'],
      ['shop', 'Online shop orders', 'For your online shop\'s server: send orders and customers, read products, prices and stock. Keep it secret.'],
      ['custom', 'Custom / developer', 'Choose exactly what it may do. For your web developer. Keep it secret.']],
    SHOP: ['orders:write', 'customers:write', 'catalog:read', 'prices:read', 'stock:read'],
    EVENTS: [['booking.received', 'A booking comes in'], ['booking.confirmed', 'A booking is confirmed'], ['booking.cancelled', 'A booking is cancelled'], ['order.received', 'An order comes in'],
      ['order.ready', 'An order is ready'], ['order.completed', 'An order is completed'], ['enquiry.received', 'An enquiry comes in'], ['quote.accepted', 'A quote is accepted'],
      ['payment.received', 'An invoice payment comes in'], ['stock.changed', 'Stock levels change']],
    KINDS: { booking: 'Booking', order: 'Order', enquiry: 'Enquiry', customer: 'Customer', quote_accept: 'Quote accepted', invoice_payment: 'Invoice payment' },
    BOX: [['', 'All'], ['waiting', 'Waiting'], ['taken', 'Being filed'], ['done', 'Done'], ['failed', 'Failed'], ['rejected', 'Rejected']],
    TABS: [['overview', 'Overview'], ['page', 'Booking page'], ['keys', 'API keys'], ['inbox', 'Post box'], ['log', 'Request log'], ['hooks', 'Webhooks'], ['site', 'Add to your website']],
    WIDGET_JS: 'https://riyeser.com/widget/book.js',
  };
  const cnMissing = (e) => /PGRST202|Could not find the function|schema cache/i.test(String((e && (e.message || e.code)) || '') + ' ' + String((e && e.code) || ''));
  const cnScope = (s) => (CN.SCOPES.find((x) => x[0] === s) || [s, s])[1];
  const cnWhen = (t) => (t ? new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
  const cnPill = (st) => { const c = { active: 'ok', done: 'ok', delivered: 'ok', waiting: 'wait', pending: 'wait', taken: 'cfg', failed: 'bad', rejected: 'bad', revoked: '' }[st] ?? '';
    const l = { taken: 'Being filed', active: 'Active', revoked: 'Revoked', waiting: 'Waiting', done: 'Done', failed: 'Failed', rejected: 'Rejected', pending: 'Waiting', delivered: 'Delivered' }[st] || st;
    return `<span class="lo-pill ${c}" data-st="${esc(st)}">${esc(l)}</span>`; };
  const lines = (s) => String(s || '').split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  // A personal account (one person, no business) has no booking page.
  const cnTabs = () => CN.TABS.filter(([id]) => id !== 'page' || (S.team && S.team.kind !== 'personal'));
  async function connectionsPage(back, tab) {
    if (!isAdmin()) return;
    if (needs2step()) return security();
    S.cnBack = back || S.cnBack || (S.home ? 'home' : 'manage'); S.view = 'connections'; S.home = false;
    if (tab === 'page' && S.team.kind === 'personal') tab = 'overview';
    S.cn = { tab: tab || (S.cn && S.cn.tab) || 'overview', box: '', reqKey: '', reqSt: '', widgetKey: S.cn && S.cn.widgetKey, site: (S.cn && S.cn.site) || { type: 'booking', accent: '#2563eb', theme: 'auto', sku: '', name: '', price: '' } };
    drawConn(); await cnLoad(); drawConn(true);
  }
  async function cnLoad() {
    const c = S.cn; const ws = S.team.id; c.err = ''; c.off = false;
    try {
      [c.ov, c.keys, c.hooks] = await Promise.all([api.conn('api_overview', { ws }), api.conn('api_keys_list', { ws }), api.conn('api_webhooks_list', { ws })]);
      // where things stand for the guide's checklist (an older database has no api_status: the checklist uses the overview)
      c.status = await api.conn('api_status', { ws, device: null }).catch(() => null);
      if (c.tab === 'page') await bpLoad();
      if (c.tab === 'inbox') c.inbox = await api.conn('api_inbox_recent', { ws, status: c.box || null, max_rows: 100 });
      if (c.tab === 'log') { c.reqs = await api.conn('api_requests_list', { ws, key_id: c.reqKey || null, max_rows: 100, before_id: null }); c.more = (c.reqs || []).length >= 100; }
    } catch (e) { if (cnMissing(e)) c.off = true; else c.err = plainError(e); }
  }
  function cnMsg(html, cls) { phMsg(html, cls); }
  function drawConn(loaded) {
    const c = S.cn; const t = S.team;
    tabIcon(false); document.title = 'Connections · Riyeser'; $app.className = 'acct home';
    const keepY = document.getElementById('connPage') ? window.scrollY : 0;
    let body;
    if (!loaded && !c.ov && !c.off) body = '<p class="muted">Loading…</p>';
    else if (c.off) body = `<div class="lo-card cn-off" id="cnoff"><h2>Connections aren't set up yet</h2><p>Riyeser is finishing an update for online connections (your website, booking widget and webhooks). It will be here soon: nothing needs doing on your side.</p><p class="muted small">If you look after the Riyeser database yourself: run the latest <code>team-chat.sql</code> in the Supabase SQL Editor.</p></div>`;
    else if (c.err && !c.ov) body = `<div class="err" role="alert">${esc(c.err)}</div><button class="btn" id="cnretry">Try again</button>`;
    else body = `${c.err ? `<div class="err" role="alert">${esc(c.err)}</div>` : ''}<div class="cn-tabs" role="tablist" aria-label="Connections">${cnTabs().map(([id, l]) => `<button role="tab" class="cn-tab${c.tab === id ? ' on' : ''}" id="cnt-${id}" data-tab="${id}" aria-selected="${c.tab === id}" aria-controls="cnpanel">${l}${id === 'inbox' && c.ov && c.ov.inbox.failed ? ` <span class="badge" title="Failed">${c.ov.inbox.failed}</span>` : ''}</button>`).join('')}</div>
      <section class="cn-panel" id="cnpanel" role="tabpanel" aria-labelledby="cnt-${c.tab}">${({ overview: cnOverview, page: cnPage, keys: cnKeys, inbox: cnInbox, log: cnLog, hooks: cnHooks, site: cnSite })[c.tab]()}</section>`;
    $app.innerHTML = `<header class="htop"><button class="btn sm" id="cnback">← ${backLabel(S.cnBack)}</button><b class="hbrand-t">Management › Connections</b><span class="hme">${esc(t.name)}</span></header>
      <main class="hmain" id="connPage"><h1>Connections</h1><p class="muted lo-sub">Connect ${esc(t.name)}'s website or online shop: bookings, orders and enquiries come straight into Riyeser.</p>${body}
        <p class="muted small hfoot"><a href="/help/link.html#connections">Help: Connections</a> · <a href="/developers/">Developer docs</a> (send this to your web developer)</p></main>`;
    window.scrollTo(0, keepY);
    cnWire();
  }
  function cnPlan(ov) {
    const a = (ov && ov.allowed) || {}; const out = [];
    const how = isOwner() ? '<button class="btn sm" data-cnplan>See your plan</button>' : '<span class="muted small">Ask the owner to add it.</span>';
    if (a.any === false) out.push(`<div class="lo-warn cn-plan" data-plan="any"><b>Online connections need a Riyeser program on its free trial or paid.</b> Until then your website's requests are refused (plan_required). ${how}</div>`);
    else {
      if (a.bookings === false) out.push(`<div class="lo-warn cn-plan" data-plan="bookings"><b>Online bookings and available times need Riyeser Bookings</b> (on its free trial or paid). The booking widget says "not available" until then. ${how}</div>`);
      if (a.orders === false) out.push(`<div class="lo-warn cn-plan" data-plan="orders"><b>Online orders and stock need Riyeser POS or Riyeser Accounting</b> (on its free trial or paid). ${how}</div>`);
    }
    return out.join('');
  }
  function cnHooksOff() {
    const off = (S.cn.hooks || []).filter((h) => !h.active && h.disabled_reason);
    return off.length ? `<div class="lo-warn cn-hookoff" id="cnhookoff"><b>⚠️ ${off.length === 1 ? 'A webhook was' : `${off.length} webhooks were`} turned off</b> after failing for 3 days: ${off.map((h) => `<code>${esc(h.url)}</code>`).join(', ')}. Fix the address, then turn it back on in <button class="linkbtn" data-tab="hooks">Webhooks</button>.</div>` : '';
  }
  function cnOverview() {
    const o = S.cn.ov; const p = o.published || {};
    const stat = (id, n, l, sub = '', bad = false) => `<div class="cn-stat${bad ? ' bad' : ''}" id="${id}"><b>${n}</b><span>${l}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const pub = (l, n, at, none) => `<li><b>${l}</b> ${at ? `${n} · updated ${esc(ago(at))}` : `<span class="muted">${none}</span>`}</li>`;
    const none = !(o.keys && o.keys.active);
    return `${cnPlan(o)}${cnHooksOff()}
      <div class="cn-stats">${stat('cnsk', o.keys.active, 'API keys in use', o.keys.revoked ? `${o.keys.revoked} revoked` : '')}
        ${stat('cnsw', o.inbox.waiting + o.inbox.taken, 'In the post box', `${o.inbox.done_7d} done this week`)}
        ${stat('cnsf', o.inbox.failed, 'Failed', o.inbox.rejected_7d ? `${o.inbox.rejected_7d} rejected this week` : '', o.inbox.failed > 0)}
        ${stat('cnsr', o.requests_24h, 'Requests today', o.errors_24h ? `${o.errors_24h} refused or failed` : 'last 24 hours')}
        ${stat('cnsh', o.webhooks.active, 'Webhooks on', o.webhooks.failing ? `${o.webhooks.failing} failing` : '', o.webhooks.failing > 0)}</div>
      ${cnGuide(none)}
      <section class="lo-card"><h2>What your website can read</h2><p class="muted small">Your PCs publish a copy of these for your website. It's never your books: only what you choose to show.</p>
        <ul class="cn-pub">${pub('Products and services', `${p.catalog_items} items`, p.catalog_at, 'Not published yet. Riyeser POS or Bookings publishes them once Connections are on.')}
        ${pub('Stock levels', `${p.stock_items} items`, p.stock_at, 'Not published yet.')}${pub('Free booking times', `${p.open_times} open times, ${p.staff} staff`, p.availability_at, 'Not published yet. Riyeser Bookings publishes them from your calendar.')}</ul></section>
      <section class="lo-card"><h2>When a booking comes in</h2><ol class="cn-steps"><li>Your website sends it to Riyeser. It waits in the <button class="linkbtn" data-tab="inbox">post box</button> and its time is held, so nobody else can book it.</li>
        <li>A PC running Riyeser Bookings collects it within a minute or two and puts it in your calendar as a request (or confirmed, if you've set that).</li><li>The customer's page shows "Booking request sent", then "confirmed" when you confirm it. Webhooks tell your other systems.</li></ol>
        <p class="muted small">Something sent with a <b>test</b> key shows in Riyeser as a test, never as a real booking or sale.</p></section>
      <section class="lo-card"><h2>For your web developer</h2><p>Send them this page: everything they need, with examples.</p><div class="copyrow"><input readonly id="cndevurl" value="https://riyeser.com/developers/" aria-label="Developer docs address"><button class="btn" data-copy="#cndevurl">Copy</button></div></section>`;
  }
  // "Connect your website": five steps, a checklist ticked from what really happened (api_status / api_overview),
  // and Send a test (api_send_test: a test through the real post box; a linked PC files it as a test within a minute).
  const CN_GUIDE = [['booking', 'A booking form', 'Customers pick a service and an available time. Needs Riyeser Bookings.'], ['enquiry', 'An enquiry form', 'Questions and quote requests from your website.'],
    ['order', 'An order button', '“Order” buttons on your products: you confirm each one.'], ['shop', 'An online shop', 'Your shop sends paid orders and reads prices and stock.'],
    ['developer', 'Something my developer builds', 'The full API: send them the developer docs.']];
  const CN_BUILDERS = [['WordPress', 'Edit the page, add a <b>Custom HTML</b> block, paste, then <b>Update</b>.'], ['Wix', '<b>Add Elements → Embed Code → Embed HTML</b>, choose <b>Code</b>, paste, <b>Update</b>, publish.'],
    ['Squarespace', 'Add a <b>Code</b> block, paste, untick <b>Display source</b>, <b>Save</b>.'], ['Shopify', '<b>Online Store → Themes → Customize</b>, add a <b>Custom Liquid</b> section, paste, <b>Save</b>.'],
    ['Plain HTML', 'Paste it where the form should appear, before <code>&lt;/body&gt;</code>, and upload.']];
  function cnChecklist() {
    const o = S.cn.ov || {}; const s = S.cn.status || null; const p = (s && s.published) || o.published || {};
    return [['key', 'A key made (API keys)', !!(o.keys && o.keys.active)], ['request', 'Your website has talked to Riyeser Online', !!((s && s.last_request_at) || o.requests_24h)],
      ['sync', 'A PC brings items in (Riyeser Central on the PC with the company file)', !!(s && s.sync_pc)], ['item', 'The first item filed on that PC', !!((s && s.inbox && s.inbox.done_total) || (o.inbox && o.inbox.done_7d))],
      ['publish', 'Prices and available times published for your website', !!(p.catalog_at || p.availability_at)]];
  }
  function cnGuide(open) {
    const c = S.cn; const g = c.guide || (c.guide = { pick: 'booking', test: null });
    const cl = cnChecklist(); const all = cl.every((x) => x[2]); const widget = ['booking', 'enquiry', 'order'].includes(g.pick);
    const step = (n, title, body, ok) => `<li class="cn-gstep${ok ? ' done' : ''}" id="cng${n}"><span class="cn-gn" aria-hidden="true">${ok ? '✓' : n}</span><div><h3>${title}</h3>${body}</div></li>`;
    const t = g.test; const kind = g.kind || (g.pick === 'booking' ? 'booking' : ['order', 'shop'].includes(g.pick) ? 'order' : 'enquiry');
    const prog = !t ? '' : t.err ? `<div class="cn-gprog bad" role="alert"><b>The test couldn't be sent.</b> ${esc(t.err)}</div>`
      : t.status === 'done' || t.status === 'rejected' ? `<div class="cn-gprog ok" id="cngok" role="status"><b>✓ It arrived on ${esc(t.pc || 'your PC')}.</b> ${esc((t.result && t.result.message) || 'Filed as a test.')} Nothing was added to your books.</div>`
        : `<div class="cn-gprog" role="status"><b>Sent.</b> It's in your <button class="linkbtn" data-tab="inbox">post box</button>${t.status === 'taken' ? `; ${esc(t.pc || 'a PC')} is filing it now` : '; the sync PC brings it in within a minute'}…</div>`;
    return `<details class="lo-card cn-guide" id="cnguide"${(g.open ?? (open || !all)) ? ' open' : ''}><summary><h2>Connect your website</h2><span class="muted small">${all ? 'All done ✓' : `${cl.filter((x) => x[2]).length} of ${cl.length} done`}</span></summary>
      <div class="cn-gtop"><ul class="cn-gcheck" aria-label="Checklist">${cl.map(([id, l, ok]) => `<li class="${ok ? 'on' : ''}" data-check="${id}"><span class="tk" aria-hidden="true">${ok ? '✓' : ''}</span>${esc(l)}</li>`).join('')}</ul>
        <p class="muted small">Your website sends to your Riyeser Online post box → Riyeser Central on your sync PC collects it every minute → it's filed in Bookings, POS or Accounting. Prices, stock and available times go back the other way. <a href="/help/online.html">How it works</a></p></div>
      <ol class="cn-gsteps">
        ${step(1, 'Choose what you want', `<div class="cn-opts cn-gopts" role="radiogroup" aria-label="What you want">${CN_GUIDE.map(([v, l, d]) => `<label class="opt"><input type="radio" name="cngpick" value="${v}"${g.pick === v ? ' checked' : ''}> <b>${l}</b><small>${d}</small></label>`).join('')}</div>`, false)}
        ${step(2, 'Make the key', `<p>${widget ? 'A <b>Website booking widget</b> key, with your website\'s address.' : g.pick === 'shop' ? 'An <b>Online shop orders</b> key. It\'s secret: only for your shop\'s settings.' : 'A <b>Custom / developer</b> key with only what they need.'} Make a <b>Test</b> key first to try it safely.</p><button class="btn p sm" data-cnnew="${widget ? 'widget' : g.pick === 'shop' ? 'shop' : 'custom'}">+ New key</button>`, cl[0][2])}
        ${step(3, widget ? 'Copy the code into your website' : 'Give the key to your shop or developer', widget
          ? `<p><button class="linkbtn" data-tab="site">Add to your website</button> fills in your key and colours. Where to paste it:</p><dl class="cn-gwhere">${CN_BUILDERS.map(([n, h]) => `<dt>${n}</dt><dd>${h}</dd>`).join('')}</dl>`
          : `<p>${g.pick === 'shop' ? 'Your shop\'s server sends paid orders to <code>POST /v1/orders</code> and reads <code>/v1/prices</code> and <code>/v1/stock</code>.' : 'Everything they need, with examples:'} <a href="/developers/">Developer docs</a></p>`, cl[1][2])}
        ${step(4, 'Send a test', `<p>A test through your post box: it shows on your sync PC within a minute and <b>never touches your books</b>.</p><div class="row cn-gtest"><select id="cngkind" aria-label="What to send">${[['enquiry', 'A test enquiry'], ['booking', 'A test booking'], ['order', 'A test order request']].map(([v, l]) => `<option value="${v}"${kind === v ? ' selected' : ''}>${l}</option>`).join('')}</select><button class="btn sm" id="cngsend"${t && !t.err && !['done', 'rejected'].includes(t.status) ? ' disabled' : ''}>Send a test</button></div>${prog}`, t && t.status === 'done')}
        ${step(5, 'Done', '<p>When every line is ticked, it\'s linked. Everything that comes in is in the <button class="linkbtn" data-tab="inbox">post box</button> here and in Riyeser Central\'s <b>Activity</b> on the sync PC.</p>', all)}
      </ol></details>`;
  }
  async function cnSendTest() {
    const c = S.cn; const g = c.guide; const sel = document.getElementById('cngkind'); g.kind = sel ? sel.value : 'enquiry';
    try { const r = await api.conn('api_send_test', { ws: S.team.id, device: null, kind: g.kind }); g.test = { id: r.id, status: 'waiting' }; } catch (e) { g.test = { err: cnMissing(e) ? 'Riyeser is finishing an update for this: try again later.' : plainError(e) }; }
    drawConn(true); clearInterval(cnSendTest.t); let n = 0;
    if (g.test && g.test.id) cnSendTest.t = setInterval(async () => {
      if (S.view !== 'connections' || ++n > 60) { clearInterval(cnSendTest.t); return; }
      try { const e = await api.conn('api_event_status', { ws: S.team.id, device: null, event_id: g.test.id }); Object.assign(g.test, { status: e.status, pc: e.taken_by_pc, result: e.result });
        if (['done', 'rejected', 'failed'].includes(e.status)) { clearInterval(cnSendTest.t); await cnLoad(); } drawConn(true); } catch { /* still on its way */ }
    }, 3000);
  }
  function cnKeyRow(k) {
    const sc = k.kind === 'widget' ? 'Booking widget' : (k.scopes || []).map(cnScope).join(', ');
    return `<tr data-key="${esc(k.id)}"><td data-l="Name"><div class="cn-c"><b>${esc(k.name)}</b> ${k.mode === 'test' ? '<span class="lo-pill cfg">Test</span>' : '<span class="lo-pill">Live</span>'}<small class="cn-sub">${k.kind === 'widget' ? 'Widget key (public)' : 'Secret key'} · made by ${esc(k.created_by_name || 'someone')} ${esc(ago(k.created_at))}</small></div></td>
      <td data-l="Key"><div class="cn-c"><code class="mono cn-prefix">${esc(k.prefix)}</code></div></td><td data-l="Can"><div class="cn-c"><span class="cn-scopes">${esc(sc)}</span>${(k.allowed_origins || []).length ? `<small class="cn-sub">Websites: ${esc(k.allowed_origins.join(', '))}</small>` : ''}${(k.allowed_ips || []).length ? `<small class="cn-sub">Addresses: ${esc(k.allowed_ips.join(', '))}</small>` : ''}</div></td>
      <td data-l="Last used"><div class="cn-c">${k.last_used_at ? esc(ago(k.last_used_at)) : '<span class="muted">Never</span>'}<small class="cn-sub">${k.requests_24h || 0} today</small></div></td><td data-l="Status"><div class="cn-c">${cnPill(k.status)}</div></td>
      <td class="lo-morec">${k.status === 'active' ? `<button class="btn sm lo-dots" data-kmore="${esc(k.id)}" aria-label="More for ${esc(k.name)}" title="Rename, websites, requests, revoke">⋯</button>` : ''}</td></tr>`;
  }
  function cnKeys() {
    const ks = S.cn.keys || []; const act = ks.filter((k) => k.status === 'active'); const rev = ks.filter((k) => k.status !== 'active');
    const head = '<thead><tr><th>Name</th><th>Key</th><th>What it can do</th><th>Last used</th><th>Status</th><th><span class="sr">More</span></th></tr></thead>';
    return `${cnPlan(S.cn.ov)}<div class="lo-dphead"><h3 class="hsec">API keys <small>A key lets your website or shop talk to Riyeser. Up to 25.</small></h3><button class="btn p" id="cnnewkey">+ New key</button></div>
      ${act.length ? `<div class="lo-tw"><table class="lo cn-keys">${head}<tbody>${act.map(cnKeyRow).join('')}</tbody></table></div>` : '<p class="muted" id="cnnokeys">No keys yet. Make one for your booking widget or online shop.</p>'}
      ${rev.length ? `<details class="cn-rev"><summary>Revoked keys (${rev.length})</summary><div class="lo-tw"><table class="lo cn-keys">${head}<tbody>${rev.map(cnKeyRow).join('')}</tbody></table></div></details>` : ''}
      <p class="muted small">Riyeser only keeps a fingerprint of each key, so a key is shown once, when it's made. Lost one? Revoke it and make a new one.</p>`;
  }
  function cnInbox() {
    const rows = S.cn.inbox; const o = S.cn.ov.inbox;
    return `<p class="muted">What your website sends waits here until a PC running Riyeser collects it and files it (a booking in Bookings, an order in POS or Accounting). Waiting: <b id="cnwaiting">${o.waiting}</b> · being filed: ${o.taken} · failed: <b>${o.failed}</b>.</p>
      <div class="cn-chips" role="group" aria-label="Show">${CN.BOX.map(([v, l]) => `<button class="chip${S.cn.box === v ? ' on' : ''}" data-box="${v}" aria-pressed="${S.cn.box === v}">${l}</button>`).join('')}</div>
      ${!rows ? '<p class="muted">Loading…</p>' : !rows.length ? '<p class="muted" id="cnboxempty">Nothing here.</p>' : `<div class="lo-tw"><table class="lo cn-box"><thead><tr><th>When</th><th>What</th><th>Customer</th><th>Status</th><th>Result</th><th></th></tr></thead><tbody>
        ${rows.map((r) => `<tr data-ev="${esc(r.id)}"><td data-l="When"><div class="cn-c">${esc(cnWhen(r.created_at))}</div></td><td data-l="What"><div class="cn-c"><b>${esc(CN.KINDS[r.kind] || r.kind)}</b>${r.test ? ' <span class="lo-pill cfg">Test</span>' : ''}<small class="cn-sub">${r.source === 'widget' ? 'Booking widget' : 'API'}${r.key_name ? ` · ${esc(r.key_name)}` : ''}</small></div></td>
          <td data-l="Customer"><div class="cn-c">${esc(r.customer_name || '—')}</div></td><td data-l="Status"><div class="cn-c">${cnPill(r.status)}${r.attempts > 1 ? `<small class="cn-sub">${r.attempts} tries</small>` : ''}</div></td>
          <td data-l="Result"><div class="cn-c">${r.result && (r.result.reference || r.result.message) ? `${r.result.reference ? `<b>${esc(r.result.reference)}</b> ` : ''}${esc(r.result.message || '')}` : ''}${r.error ? `<small class="cn-sub cn-err">${esc(r.error)}</small>` : ''}${r.taken_by_pc ? `<small class="cn-sub">by ${esc(r.taken_by_pc)}</small>` : ''}</div></td>
          <td class="lo-morec">${['failed', 'rejected'].includes(r.status) ? `<button class="btn sm" data-retry="${esc(r.id)}">Try again</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`}`;
  }
  function cnLog() {
    const c = S.cn; const rows = (c.reqs || []).filter((r) => !c.reqSt || (c.reqSt === 'ok' ? r.status < 400 : r.status >= 400));
    return `<p class="muted">Every request from the last 30 days: when, which key, what was asked and Riyeser's answer. Internet addresses are shortened, and what was sent is never kept here.</p>
      <div class="cn-filters"><label>Key <select id="cnrqkey"><option value="">All keys</option>${(c.keys || []).map((k) => `<option value="${esc(k.id)}"${c.reqKey === k.id ? ' selected' : ''}>${esc(k.name)}${k.status !== 'active' ? ' (revoked)' : ''}</option>`).join('')}</select></label>
        <label>Answer <select id="cnrqst"><option value="">All</option><option value="ok"${c.reqSt === 'ok' ? ' selected' : ''}>Worked</option><option value="err"${c.reqSt === 'err' ? ' selected' : ''}>Refused or failed</option></select></label></div>
      ${!c.reqs ? '<p class="muted">Loading…</p>' : !rows.length ? '<p class="muted" id="cnlogempty">No requests.</p>' : `<div class="lo-tw"><table class="lo cn-log"><thead><tr><th>Time</th><th>Key</th><th>Request</th><th>Answer</th><th>Took</th><th>From</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td data-l="Time"><div class="cn-c">${esc(cnWhen(r.at))}</div></td><td data-l="Key"><div class="cn-c">${esc(r.key_name || '—')}</div></td><td data-l="Request"><div class="cn-c"><code class="mono">${esc(r.method)} ${esc(r.path)}</code></div></td>
          <td data-l="Answer"><div class="cn-c"><span class="lo-pill ${r.status < 300 ? 'ok' : r.status < 500 ? 'wait' : 'bad'}">${esc(r.status)}</span>${r.code ? ` <code class="mono">${esc(r.code)}</code>` : ''}</div></td><td data-l="Took"><div class="cn-c">${esc(r.ms)} ms</div></td><td data-l="From" class="mono"><div class="cn-c">${esc(r.ip || '—')}</div></td></tr>`).join('')}</tbody></table></div>`}
      ${c.more ? '<button class="btn" id="cnolder">Show older</button>' : ''}`;
  }
  function cnHooks() {
    const hs = S.cn.hooks || []; const ev = (e) => (CN.EVENTS.find((x) => x[0] === e) || [e, e])[1];
    return `${cnHooksOff()}<div class="lo-dphead"><h3 class="hsec">Webhooks <small>Riyeser tells your other systems when something happens. Up to 10.</small></h3><button class="btn p" id="cnaddhook">+ Add endpoint</button></div>
      ${hs.length ? hs.map((h) => `<section class="lo-card cn-hook" data-hook="${esc(h.id)}"><div class="cn-hookhead"><code class="mono cn-url">${esc(h.url)}</code>${h.mode === 'test' ? '<span class="lo-pill cfg">Test</span>' : '<span class="lo-pill">Live</span>'}
          ${!h.active ? `<span class="lo-pill bad" data-st="off">Turned off</span>` : h.failing_since ? `<span class="lo-pill wait" data-st="failing">Failing since ${esc(ago(h.failing_since))}</span>` : '<span class="lo-pill ok" data-st="active">On</span>'}</div>
        ${h.description ? `<p>${esc(h.description)}</p>` : ''}${!h.active && h.disabled_reason ? `<p class="cn-offnote" role="note">⚠️ ${esc(h.disabled_reason)} Nothing is sent to it until you turn it back on.</p>` : ''}
        <p class="muted small">${(h.events || []).map(ev).join(' · ')}</p><p class="muted small">Secret ${esc(h.secret_hint || '')} · last delivered ${h.last_success_at ? esc(ago(h.last_success_at)) : 'never'}${h.last_failure_at ? ` · last failed ${esc(ago(h.last_failure_at))}` : ''}${h.pending ? ` · ${h.pending} waiting to send` : ''}</p>
        <div class="row cn-hookbtns"><button class="btn sm" data-whping="${esc(h.id)}">Send test</button><button class="btn sm" data-whlog="${esc(h.id)}">Deliveries</button><button class="btn sm" data-whedit="${esc(h.id)}">Change</button>
          <button class="btn sm" data-whon="${esc(h.id)}">${h.active ? 'Turn off' : 'Turn back on'}</button><button class="btn sm" data-whrot="${esc(h.id)}">New secret</button><button class="btn sm danger" data-whrm="${esc(h.id)}">Delete</button></div></section>`).join('')
        : '<p class="muted" id="cnnohooks">No webhooks. Add one if another system (a CRM, your shop, a spreadsheet tool) should hear about bookings, orders and stock changes.</p>'}
      <p class="muted small">Each delivery is signed with the endpoint's secret: see <a href="/developers/webhooks.html">checking the signature</a>.</p>`;
  }
  const cnSnippet = (key) => { const s = S.cn.site; const a = [`src="${CN.WIDGET_JS}"`, `data-key="${key || 'rk_pub_live_…'}"`];
    if (s.type !== 'booking') a.push(`data-type="${s.type}"`);
    if (s.type === 'order') { if (s.sku) a.push(`data-sku="${s.sku}"`); if (s.name) a.push(`data-name="${s.name}"`); if (s.price) a.push(`data-price="${s.price}"`, `data-currency="${s.currency || 'USD'}"`); }
    if (s.accent && s.accent.toLowerCase() !== '#2563eb') a.push(`data-accent="${s.accent}"`); if (s.theme && s.theme !== 'auto') a.push(`data-theme="${s.theme}"`);
    return `<script ${a.join(' ')} async></` + 'script>'; };
  function cnSite() {
    const c = S.cn; const s = c.site; const wk = (c.keys || []).filter((k) => k.kind === 'widget' && k.status === 'active');
    const mine = c.widgetKey && wk.find((k) => c.widgetKey.startsWith(k.prefix.replace(/…$/, '')));
    return `${cnPlan(c.ov)}<section class="lo-card"><h2>1. Your widget key</h2>
      ${mine ? `<p id="cnwk">Using <b>${esc(mine.name)}</b> <code class="mono">${esc(mine.prefix)}</code>. It works on ${esc((mine.allowed_origins || []).join(', '))}.</p>`
        : `<p>The snippet needs a widget key. ${wk.length ? `You have ${wk.length === 1 ? 'one' : wk.length}: ${wk.map((k) => `<code class="mono">${esc(k.prefix)}</code>`).join(', ')}. Riyeser can't show a key again, so paste it here, or make a new one.` : 'Make one: it only works on the websites you list.'}</p>
        <div class="copyrow"><input id="cnwkin" placeholder="rk_pub_live_…" aria-label="Your widget key" autocomplete="off" spellcheck="false" value="${esc(c.widgetKey || '')}"><button class="btn p" id="cnmkwk">+ Make a widget key</button></div>`}</section>
      <section class="lo-card"><h2>2. What to add</h2><div class="cn-opts" role="radiogroup" aria-label="What to add">${[['booking', 'Booking form', 'Customers choose a service, a time and book.'], ['enquiry', 'Enquiry form', 'Questions and quote requests.'], ['order', 'Order button', 'An "Order" button for one product: the order request comes to you to confirm.']]
        .map(([v, l, d]) => `<label class="opt"><input type="radio" name="cnwtype" value="${v}"${s.type === v ? ' checked' : ''}> <b>${l}</b><small>${d}</small></label>`).join('')}</div>
        ${s.type === 'order' ? `<div class="cn-grid"><label class="f"><span>Product code (SKU)</span><input id="cnwsku" value="${esc(s.sku)}" maxlength="64" placeholder="CAKE-CHOC"></label><label class="f"><span>Name shown</span><input id="cnwname" value="${esc(s.name)}" maxlength="80" placeholder="Chocolate cake"></label>
          <label class="f"><span>Price (optional)</span><input id="cnwprice" value="${esc(s.price)}" inputmode="decimal" maxlength="12"></label></div>` : ''}
        <div class="cn-grid"><label class="f"><span>Colour</span><input type="color" id="cnwacc" value="${esc(s.accent)}"></label><label class="f"><span>Light or dark</span><select id="cnwtheme">${[['auto', 'Match the visitor\'s device'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<option value="${v}"${s.theme === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div></section>
      <section class="lo-card"><h2>3. Copy this into your website</h2><p class="muted small">Paste it where the form should show (in WordPress, Wix or Squarespace: an "HTML" or "Embed code" block).</p>
        <textarea id="cnsnip" class="cn-snip mono" readonly rows="3" aria-label="Code to copy">${esc(cnSnippet(c.widgetKey))}</textarea><div class="row"><button class="btn p" data-copy="#cnsnip">Copy code</button><a class="btn" href="/developers/widget.html">Widget guide</a></div></section>
      <section class="lo-card"><h2>Preview</h2><p class="muted small">How it looks on your website, with sample services and times. Nothing is sent from here.</p><div id="cnprev" class="cn-prev"></div></section>`;
  }
  function cnPreview() {
    const box = document.getElementById('cnprev'); if (!box) return; const s = S.cn.site;
    const go = () => { if (window.RiyeserWidget && document.getElementById('cnprev')) window.RiyeserWidget.mount(box, { demo: true, type: s.type, sku: s.sku || 'SAMPLE', name: s.name || 'Sample product', price: s.price, currency: 'USD', accent: s.accent, theme: s.theme }); };
    if (window.RiyeserWidget) return go();
    const sc = document.createElement('script'); sc.src = '/widget/book.js'; sc.onload = go; sc.onerror = () => { box.innerHTML = '<p class="muted">The preview couldn\'t load.</p>'; }; document.head.appendChild(sc);
  }
  // ---- Connections › Booking page: riyeser.com/book/<address>, switched on with one tick (booking_page_* in team-chat.sql).
  // Off until an owner or admin switches it on. No pop-ups or banners about it anywhere else: just this calm tab.
  // Switching it on makes the page's own key on the server; it never appears here or in API keys.
  const BP = { SITE: 'https://riyeser.com', MAX_LOGO: 140000 };
  const bpUrl = (slug) => `${BP.SITE}/book/${slug}`;
  async function bpLoad() {
    const c = S.cn;
    try { c.bp = await api.conn('booking_page_get', { ws: S.team.id }); c.bpOff = false; } catch (e) { if (cnMissing(e)) c.bpOff = true; else throw e; }
    if (c.bp) { const p = c.bp.page || {}; c.bpd = c.bpd && c.bpd.ws === S.team.id ? c.bpd : { ws: S.team.id, slug: p.slug || c.bp.suggested_slug, intro: p.intro || '', colour: p.colour || '#0e7c86', logo: p.logo || null,
      show_prices: p.show_prices !== false, show_staff: p.show_staff !== false, show_contact: p.show_contact !== false, dirty: false, check: null }; }
  }
  const bpOn = () => !!(S.cn.bp && S.cn.bp.page && S.cn.bp.page.enabled);
  function bpShareTexts(url) {
    const n = S.team.name;
    return [['whatsapp', 'WhatsApp', `Book your next visit with ${n} online, any time: ${url}`],
      ['facebook', 'Facebook', `You can now book with ${n} online! Choose a service and a time that suits you, and we'll confirm by text or email. Book here: ${url}`],
      ['instagram', 'Instagram (put the link in your bio)', `📅 Book online with ${n}: link in bio\n${url}`],
      ['google', 'Google Business Profile (Edit profile → Booking → add this link)', url]];
  }
  function bpPreviewCard(d) {
    const n = S.team.name; const ini = String(n || '').split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();
    return `<div class="bp-prev" style="--bpa:${esc(d.colour)}" aria-label="How the top of your page looks"><div class="bp-pbar"></div><div class="bp-phead"><span class="bp-plogo">${d.logo ? `<img src="${esc(d.logo)}" alt="">` : esc(ini)}</span><div><b>${esc(n)}</b>${d.show_contact && S.cn.bp.business.address ? `<small>${esc(S.cn.bp.business.address)}</small>` : ''}</div></div>
      ${d.intro ? `<p>${esc(d.intro)}</p>` : ''}<div class="bp-psvc"><span class="on">Cut &amp; style<small>45 min${d.show_prices ? ' · $45' : ''}</small></span><span>Colour<small>90 min${d.show_prices ? ' · $95' : ''}</small></span></div><span class="bp-pbtn">Request booking</span></div>`;
  }
  function cnPage() {
    const c = S.cn;
    if (c.bpOff) return '<div class="lo-card" id="bpoff"><h2>Booking pages are on their way</h2><p>Riyeser is finishing an update for booking pages. Nothing needs doing on your side.</p></div>';
    if (!c.bp) return '<p class="muted">Loading…</p>';
    const b = c.bp; const p = b.page || {}; const d = c.bpd; const on = bpOn(); const url = bpUrl(p.slug || d.slug);
    const chk = d.check; const pub = b.published || {};
    const status = on ? `<span class="lo-pill ok" data-st="on"><i></i>On</span> <a href="${esc(url)}" target="_blank" rel="noopener" id="bpopen">${esc(url.replace('https://', ''))}</a>`
      : '<span class="lo-pill" data-st="off">Off</span> <span class="muted small">Customers can\'t see it until you switch it on.</span>';
    const notes = [];
    if (!b.allowed) notes.push(`<p class="bp-note" data-note="plan">Your booking page needs <b>Riyeser Bookings</b> (on its free trial or paid). Until then it says you aren't taking online bookings. ${isOwner() ? '<button class="linkbtn" data-cnplan>See your plan</button>' : 'Ask the owner to add it.'}</p>`);
    else if (!pub.services) notes.push('<p class="bp-note" data-note="services">No services published yet. Add services with a duration in Riyeser Bookings: Riyeser Central on your PC publishes them, with your available times, within a minute.</p>');
    const tx = bpShareTexts(url);
    return `<section class="lo-card bp-main" id="bpcard"><div class="bp-head"><div><h2>Your booking page</h2><p class="muted">A page on riyeser.com where customers book with you. Your services, staff and available times come straight from Riyeser Bookings, and bookings arrive there for you to confirm. Nothing to paste into a website.</p></div>
        <label class="bp-switch"><input type="checkbox" role="switch" id="bpon"${on ? ' checked' : ''}${c.bpBusy ? ' disabled' : ''} aria-describedby="bpstate"><span class="bp-track" aria-hidden="true"></span><span>Take bookings on my page</span></label></div>
      <p class="bp-state" id="bpstate">${status}${on && b.bookings_7d ? ` <span class="muted small">· ${b.bookings_7d} booking${b.bookings_7d === 1 ? '' : 's'} from it this week</span>` : ''}</p>${notes.join('')}</section>
    <section class="lo-card" id="bpaddr"><h2>Address</h2><p class="muted small">Letters, numbers and dashes. Changing it later breaks links and QR codes you've already shared.</p>
      <div class="bp-slug"><span class="bp-pre" aria-hidden="true">riyeser.com/book/</span><input id="bpslug" value="${esc(d.slug)}" maxlength="60" autocomplete="off" spellcheck="false" aria-label="Your booking page address (after riyeser.com/book/)" aria-describedby="bpslugmsg"${chk && !chk.ok ? ' aria-invalid="true"' : ''}></div>
      <p class="bp-slugmsg ${chk ? (chk.ok ? 'ok' : 'bad') : ''}" id="bpslugmsg" role="status">${chk ? (chk.ok ? `✓ riyeser.com/book/${esc(chk.slug)} is free.` : esc(chk.message)) : ''}</p></section>
    <section class="lo-card" id="bplook"><h2>How it looks</h2><div class="bp-look"><div class="bp-fields">
        <div class="bp-f"><span class="bp-l">Logo <small>PNG, JPEG or WebP</small></span><div class="row"><label class="btn sm bp-file">${d.logo ? 'Change logo' : 'Add your logo'}<input type="file" id="bplogo" accept="image/png,image/jpeg,image/webp" class="sr"></label>${d.logo ? '<button class="btn sm" id="bplogorm">Remove</button>' : ''}</div></div>
        <div class="bp-f"><label class="bp-l" for="bpcol">Colour</label><div class="row bp-col"><input type="color" id="bpcol" value="${esc(d.colour)}"><code class="mono">${esc(d.colour)}</code></div></div>
        <label class="bp-f"><span class="bp-l">Welcome text <small>optional, up to 300 letters</small></span><textarea id="bpintro" maxlength="300" rows="3" placeholder="e.g. Cuts, colour and styling by the water. We confirm by text.">${esc(d.intro)}</textarea></label>
        <fieldset class="bp-show"><legend>Show on the page</legend>${[['show_prices', 'Prices'], ['show_staff', 'Staff names (customers can choose who)'], ['show_contact', `Your address and phone${b.business.address || b.business.phone ? '' : ' (add them in Company details)'}`]]
          .map(([k, l]) => `<label><input type="checkbox" data-bpshow="${k}"${d[k] ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</fieldset>
        <div class="row"><button class="btn p" id="bpsave"${d.dirty && !c.bpBusy ? '' : ' disabled'}>Save changes</button><button class="btn" id="bppreview">Preview full page</button></div></div>
      <div class="bp-side"><span class="muted small">Preview</span>${bpPreviewCard(d)}</div></div></section>
    ${on ? `<section class="lo-card" id="bpshare"><h2>Share it</h2><div class="bp-sharegrid"><div class="bp-links"><div class="copyrow"><input readonly id="bpurl" value="${esc(url)}" aria-label="Your booking page link"><button class="btn p" data-copy="#bpurl">Copy link</button></div>
        ${tx.map(([id, l, t]) => `<div class="bp-tx" data-share="${id}"><b>${esc(l)}</b><textarea readonly id="bptx-${id}" rows="${id === 'google' ? 1 : 3}" aria-label="Text for ${esc(l)}">${esc(t)}</textarea><div class="row"><button class="btn sm" data-copy="#bptx-${id}">Copy</button>${id === 'whatsapp' ? `<a class="btn sm" href="https://wa.me/?text=${encodeURIComponent(t)}" target="_blank" rel="noopener">Open WhatsApp</a>` : ''}</div></div>`).join('')}</div>
        <div class="bp-qr"><div id="bpqr" class="bp-qrbox" role="img" aria-label="QR code for ${esc(url)}"><span class="muted small">Making the QR code…</span></div><p class="muted small">For the counter, a window sticker or your cards.</p><div class="row"><button class="btn sm" id="bpqrsave">Download</button><button class="btn sm" id="bpqrprint">Print</button></div></div></div></section>` : ''}`;
  }
  async function bpSave(patch, okMsg) {
    const c = S.cn; c.bpBusy = true; drawConn(true);
    try { c.bp = await api.conn('booking_page_save', { ws: S.team.id, settings: patch }); const p = c.bp.page || {};
      Object.assign(c.bpd, { slug: p.slug, colour: p.colour, intro: p.intro || '', logo: p.logo || null, show_prices: p.show_prices, show_staff: p.show_staff, show_contact: p.show_contact, dirty: false, check: null });
      if (okMsg) cnMsg(okMsg, 'ok');
    } catch (e) { cnMsg(esc(cnMissing(e) ? 'Riyeser is finishing an update for booking pages: try again later.' : plainError(e)), 'bad'); }
    c.bpBusy = false; drawConn(true);
  }
  const bpLook = () => { const d = S.cn.bpd; return { slug: d.slug, intro: d.intro, colour: d.colour, logo: d.logo || '', show_prices: d.show_prices, show_staff: d.show_staff, show_contact: d.show_contact }; };
  // a picture → a PNG (or WebP/JPEG if that's smaller) at most 256 pixels across, small enough to keep with the page
  function bpShrink(file) {
    return new Promise((res, rej) => {
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return rej(new Error('Choose a PNG, JPEG or WebP picture.'));
      if (file.size > 8e6) return rej(new Error('That picture is too big (8 MB at most).'));
      const img = new Image(); const u = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(u); const k = Math.min(1, 256 / Math.max(img.width, img.height)); const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k)); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        const tries = [cv.toDataURL('image/png'), cv.toDataURL('image/webp', 0.9), cv.toDataURL('image/jpeg', 0.88)].filter((x) => /^data:image\/(png|jpeg|webp);base64,/.test(x));
        const best = tries.sort((a, b) => a.length - b.length)[0];
        if (!best || best.length > BP.MAX_LOGO) rej(new Error('That logo is too detailed to keep. Try a simpler or smaller picture.')); else res(best); };
      img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('That picture couldn\'t be opened.')); };
      img.src = u;
    });
  }
  function bpWire() {
    const c = S.cn; const d = c.bpd; if (!d) return;
    const q = (sel) => $app.querySelector(sel);
    const dirty = () => { d.dirty = true; const b = q('#bpsave'); if (b) b.disabled = false; const pv = q('.bp-side'); if (pv) pv.innerHTML = `<span class="muted small">Preview</span>${bpPreviewCard(d)}`; };
    const sw = q('#bpon'); if (sw) sw.onchange = () => {
      if (sw.checked && d.check && !d.check.ok) { sw.checked = false; cnMsg(esc(d.check.message), 'bad'); return; }
      bpSave(sw.checked ? { ...bpLook(), enabled: true } : { enabled: false }, sw.checked ? 'Your booking page is on. Share the link or QR code below.' : 'Your booking page is off. Customers see "not taking online bookings".');
    };
    const sl = q('#bpslug'); if (sl) sl.oninput = () => { d.slug = sl.value; d.dirty = true; const b = q('#bpsave'); if (b) b.disabled = false;
      clearTimeout(bpWire.t); bpWire.t = setTimeout(async () => { try { d.check = await api.conn('booking_page_slug_check', { ws: S.team.id, slug: sl.value }); } catch { d.check = null; }
        const m = q('#bpslugmsg'); if (m && d.check) { m.className = `bp-slugmsg ${d.check.ok ? 'ok' : 'bad'}`; m.textContent = d.check.ok ? `✓ riyeser.com/book/${d.check.slug} is free.` : d.check.message; sl.setAttribute('aria-invalid', String(!d.check.ok)); } }, 350); };
    const col = q('#bpcol'); if (col) col.oninput = () => { d.colour = col.value; const cd = col.parentElement.querySelector('code'); if (cd) cd.textContent = col.value; dirty(); };
    const it = q('#bpintro'); if (it) it.oninput = () => { d.intro = it.value; dirty(); };
    $app.querySelectorAll('[data-bpshow]').forEach((i) => { i.onchange = () => { d[i.dataset.bpshow] = i.checked; dirty(); }; });
    const lg = q('#bplogo'); if (lg) lg.onchange = async () => { const f = lg.files && lg.files[0]; if (!f) return;
      try { d.logo = await bpShrink(f); d.dirty = true; drawConn(true); } catch (e) { cnMsg(esc(e.message), 'bad'); } };
    const rm = q('#bplogorm'); if (rm) rm.onclick = () => { d.logo = null; d.dirty = true; drawConn(true); };
    const sv = q('#bpsave'); if (sv) sv.onclick = () => { if (d.check && !d.check.ok) { cnMsg(esc(d.check.message), 'bad'); sl && sl.focus(); return; } bpSave(bpLook(), 'Saved. Your booking page shows the changes straight away.'); };
    const pv = q('#bppreview'); if (pv) pv.onclick = () => {
      try { localStorage.setItem('riyeser.book.preview', JSON.stringify({ at: Date.now(), look: { name: S.team.name, intro: d.intro, colour: d.colour, logo: d.logo, address: c.bp.business.address, phone: c.bp.business.phone,
        show_prices: d.show_prices, show_staff: d.show_staff, show_contact: d.show_contact } })); } catch { /* private window: the preview shows the sample look */ }
      window.open('/book/?preview', '_blank', 'noopener'); };
    const box = q('#bpqr');
    if (box) qrSvg(bpUrl(c.bp.page.slug)).then((svg) => { if (q('#bpqr') === box) { box.innerHTML = svg; c.bpQr = svg; } }, (e) => { box.textContent = e.message; });
    const qs = q('#bpqrsave'); if (qs) qs.onclick = () => { if (!c.bpQr) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([c.bpQr], { type: 'image/svg+xml' })); a.download = `booking-page-${c.bp.page.slug}.svg`; document.body.appendChild(a); a.click(); a.remove(); };
    const qp = q('#bpqrprint'); if (qp) qp.onclick = () => { if (!c.bpQr) return; const w = window.open('', '_blank'); if (!w) return;
      w.document.write(`<!doctype html><title>Book online: ${esc(S.team.name)}</title><style>body{font-family:system-ui,sans-serif;text-align:center;padding:40px}svg{width:320px;height:320px}h1{font-size:28px;margin:0 0 6px}p{font-size:18px;color:#333}</style><h1>Book online</h1><p>${esc(S.team.name)}</p>${c.bpQr}<p>${esc(bpUrl(c.bp.page.slug).replace('https://', ''))}</p><script>print()</` + 'script>'); w.document.close(); };
  }
  async function cnTab(tab) { S.cn.tab = tab; if (tab === 'inbox') S.cn.inbox = null; if (tab === 'log') S.cn.reqs = null; drawConn(true); await cnLoad(); drawConn(true); const t = document.getElementById('cnt-' + tab); if (t) t.focus(); }
  function cnWire() {
    const on = (sel, fn) => { const el = $app.querySelector(sel); if (el) el.onclick = fn; };
    on('#cnback', () => { S.view = null; goBack(S.cnBack); }); on('#cnretry', () => connectionsPage());
    $app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => cnTab(b.dataset.tab));
    const tl = $app.querySelector('[role=tablist]'); if (tl) tl.onkeydown = (e) => { if (!['ArrowRight', 'ArrowLeft'].includes(e.key)) return; const T = cnTabs(); const i = T.findIndex((x) => x[0] === S.cn.tab); const n = T[(i + (e.key === 'ArrowRight' ? 1 : T.length - 1)) % T.length][0]; cnTab(n); };
    $app.querySelectorAll('[data-cnplan]').forEach((b) => b.onclick = () => { S.view = null; planBilling(); });
    $app.querySelectorAll('[data-copy]').forEach((b) => b.onclick = async () => { const i = $app.querySelector(b.dataset.copy); try { await navigator.clipboard.writeText(i.value); b.textContent = 'Copied'; } catch { i.select(); } });
    $app.querySelectorAll('[data-cnnew]').forEach((b) => b.onclick = () => cnNewKey(b.dataset.cnnew));
    on('#cnnewkey', () => cnNewKey()); on('#cnmkwk', () => cnNewKey('widget')); on('#cnaddhook', () => cnHookForm());
    on('#cngsend', () => cnSendTest());
    const gd = $app.querySelector('#cnguide'); if (gd) gd.ontoggle = () => { S.cn.guide.open = gd.open; };
    $app.querySelectorAll('input[name=cngpick]').forEach((i) => i.onchange = () => { S.cn.guide.pick = i.value; S.cn.guide.kind = null; drawConn(true); });
    $app.querySelectorAll('[data-kmore]').forEach((b) => b.onclick = () => cnKeyMenu(b.dataset.kmore));
    $app.querySelectorAll('[data-box]').forEach((b) => b.onclick = async () => { S.cn.box = b.dataset.box; S.cn.inbox = null; drawConn(true); await cnLoad(); drawConn(true); });
    $app.querySelectorAll('[data-retry]').forEach((b) => b.onclick = async () => { b.disabled = true;
      try { await api.conn('api_inbox_retry', { ws: S.team.id, event_id: b.dataset.retry }); cnMsg('Back in the post box: a PC will try it again.', 'ok'); } catch (e) { cnMsg(esc(plainError(e)), 'bad'); }
      await cnLoad(); drawConn(true); });
    const rk = $app.querySelector('#cnrqkey'); if (rk) rk.onchange = async () => { S.cn.reqKey = rk.value; S.cn.reqs = null; drawConn(true); await cnLoad(); drawConn(true); };
    const rs = $app.querySelector('#cnrqst'); if (rs) rs.onchange = () => { S.cn.reqSt = rs.value; drawConn(true); };
    on('#cnolder', async () => { const c = S.cn; const last = c.reqs[c.reqs.length - 1];
      try { const more = await api.conn('api_requests_list', { ws: S.team.id, key_id: c.reqKey || null, max_rows: 100, before_id: last.id }); c.reqs = c.reqs.concat(more || []); c.more = (more || []).length >= 100; } catch (e) { cnMsg(esc(plainError(e)), 'bad'); }
      drawConn(true); });
    const hk = (attr, fn) => $app.querySelectorAll(`[data-${attr}]`).forEach((b) => b.onclick = () => fn((S.cn.hooks || []).find((h) => h.id === b.getAttribute(`data-${attr}`)), b));
    hk('whping', async (h, b) => { b.disabled = true; try { await api.conn('api_webhook_ping', { ws: S.team.id, hook_id: h.id }); cnMsg('Test event on its way. It shows under Deliveries.', 'ok'); } catch (e) { cnMsg(esc(plainError(e)), 'bad'); } b.disabled = false; });
    hk('whlog', (h) => cnDeliveries(h)); hk('whedit', (h) => cnHookForm(h));
    hk('whon', async (h) => { try { await api.conn('api_webhook_update', { ws: S.team.id, hook_id: h.id, url: null, events: null, active: !h.active }); cnMsg(h.active ? 'Turned off.' : 'Turned back on.', 'ok'); } catch (e) { cnMsg(esc(plainError(e)), 'bad'); } await cnLoad(); drawConn(true); });
    hk('whrot', async (h) => { if (!(await ask('Make a new secret? The old one stops working straight away: update your system with the new one.', { yes: 'Make a new secret' }))) return;
      try { const r = await api.conn('api_webhook_rotate', { ws: S.team.id, hook_id: h.id }); cnSecretOnce(r); } catch (e) { cnMsg(esc(plainError(e)), 'bad'); } await cnLoad(); drawConn(true); });
    hk('whrm', async (h) => { if (!(await ask(`Delete the webhook to ${h.url}? Nothing more is sent to it.`, { yes: 'Delete', danger: true }))) return;
      try { await api.conn('api_webhook_delete', { ws: S.team.id, hook_id: h.id }); cnMsg('Webhook deleted.', 'ok'); } catch (e) { cnMsg(esc(plainError(e)), 'bad'); } await cnLoad(); drawConn(true); });
    // Add to your website
    const site = S.cn.site; const redraw = () => { const y = window.scrollY; drawConn(true); window.scrollTo(0, y); };
    $app.querySelectorAll('input[name=cnwtype]').forEach((r) => r.onchange = () => { site.type = r.value; redraw(); });
    const val = (id, k) => { const i = $app.querySelector(id); if (i) i.oninput = () => { site[k] = i.value.trim(); const sn = $app.querySelector('#cnsnip'); if (sn) sn.value = cnSnippet(S.cn.widgetKey); clearTimeout(cnWire.t); cnWire.t = setTimeout(cnPreview, 400); }; };
    val('#cnwsku', 'sku'); val('#cnwname', 'name'); val('#cnwprice', 'price'); val('#cnwacc', 'accent');
    const th = $app.querySelector('#cnwtheme'); if (th) th.onchange = () => { site.theme = th.value; redraw(); };
    const wi = $app.querySelector('#cnwkin'); if (wi) wi.oninput = () => { const v = wi.value.trim(); S.cn.widgetKey = /^rk_pub_(live|test)_[0-9a-f]{8,}$/.test(v) ? v : ''; $app.querySelector('#cnsnip').value = cnSnippet(S.cn.widgetKey || ''); };
    if (S.cn.tab === 'site') cnPreview();
    if (S.cn.tab === 'page') bpWire();
  }
  // + New key: a plain-English choice first (the presets), then exactly what it may do
  function cnNewKey(preset = 'widget') {
    const scopeTicks = CN.SCOPES.map(([v, l, d]) => `<label class="pk cn-sc"><input type="checkbox" name="scope" value="${v}"><span>${l}<small>${d}</small></span></label>`).join('');
    modal(`<h3>New API key</h3><form id="cnkf" novalidate><label class="f"><span>Name</span><input name="name" required maxlength="60" placeholder="e.g. Website booking form"></label>
      <div class="f"><span>What is it for?</span>${CN.PRESETS.map(([v, l, d]) => `<label class="opt"><input type="radio" name="preset" value="${v}"${v === preset ? ' checked' : ''}> <b>${l}</b><small>${d}</small></label>`).join('')}</div>
      <div class="f"><span>Live or test?</span><label class="opt"><input type="radio" name="mode" value="live" checked> <b>Live</b><small>Real bookings, orders and enquiries.</small></label>
        <label class="opt"><input type="radio" name="mode" value="test"> <b>Test</b><small>For trying things out: what it sends shows in Riyeser as a test, never as a real booking or sale. Also works from http://localhost.</small></label></div>
      <div class="f"><span>What it may do</span><div class="pick cn-scopes-pick">${scopeTicks}</div></div>
      <label class="f" id="cnorow"><span>Websites it works on <small id="cnohint"></small></span><textarea name="origins" rows="2" placeholder="https://www.example.com" spellcheck="false"></textarea></label>
      <label class="f" id="cniprow"><span>Only from these internet addresses <small>(optional; one per line, like 203.0.113.7 or 203.0.113.0/24. Empty: any)</small></span><textarea name="ips" rows="2" spellcheck="false"></textarea></label>
      <p class="ferr" id="cnkerr" role="alert" hidden></p><div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p" id="cnkgo">Make key</button></div></form>`, (d, close) => {
      d.dataset.mgmt = '1'; d.querySelector('#cl').onclick = close; const f = d.querySelector('#cnkf');
      const sync = (fromPreset) => {
        const p = f.querySelector('input[name=preset]:checked').value; const w = p === 'widget';
        f.querySelectorAll('input[name=scope]').forEach((x) => { if (fromPreset) x.checked = w ? CN.WIDGET.includes(x.value) : p === 'shop' ? CN.SHOP.includes(x.value) : false;
          x.disabled = w && !CN.WIDGET.includes(x.value); if (x.disabled) x.checked = false; });
        d.querySelector('#cniprow').hidden = w;
        d.querySelector('#cnohint').textContent = w ? '(needed: one per line, like https://www.example.com or https://*.example.com)' : '(only if this key is used inside a web page; usually leave empty)';
      };
      f.querySelectorAll('input[name=preset]').forEach((r) => r.onchange = () => sync(true)); sync(true);
      f.querySelector('input[name=name]').focus();
      f.onsubmit = async (e) => { e.preventDefault(); const err = d.querySelector('#cnkerr'); err.hidden = true; const fd = new FormData(f);
        const kind = fd.get('preset') === 'widget' ? 'widget' : 'secret'; const scopes = fd.getAll('scope');
        const say = (m) => { err.textContent = m; err.hidden = false; };
        if (!String(fd.get('name') || '').trim()) return say('Give the key a name, like "Website shop".');
        if (!scopes.length) return say('Tick at least one thing the key may do.');
        const origins = lines(fd.get('origins')); if (kind === 'widget' && !origins.length) return say('Add the website the widget is on, like https://www.example.com');
        d.querySelector('#cnkgo').disabled = true;
        try { const k = await api.conn('api_key_create', { ws: S.team.id, key_name: String(fd.get('name')).trim(), key_kind: kind, key_mode: fd.get('mode'), key_scopes: scopes, origins, ips: kind === 'widget' ? [] : lines(fd.get('ips')) });
          close(); if (k.kind === 'widget') S.cn.widgetKey = k.key; cnKeyOnce(k); await cnLoad(); drawConn(true);
        } catch (x) { say(cnMissing(x) ? 'Connections aren\'t set up yet. Riyeser is finishing an update: try again later.' : plainError(x)); d.querySelector('#cnkgo').disabled = false; }
      };
    });
  }
  // The key, once. It isn't kept anywhere on this page afterwards (a widget key is public, so it's kept for the snippet).
  function cnKeyOnce(k) {
    modal(`<h3>${ic('shield')} Copy your key now</h3><p><b>${esc(k.name)}</b> · ${k.kind === 'widget' ? 'widget key' : 'secret key'} · ${k.mode === 'test' ? 'test' : 'live'}</p>
      <div class="copyrow"><input id="cnnewkey" class="mono" readonly value="${esc(k.key)}" aria-label="Your new key"><button class="btn p" id="cnkcopy">Copy</button></div>
      <p class="lo-warn" role="note">⚠️ <b>You won't see this key again.</b> Riyeser only keeps a fingerprint of it. ${k.kind === 'widget' ? 'It goes in your website\'s code (it\'s safe to show: it only works on your websites).' : 'Keep it secret: put it in your server\'s settings, never in a web page, an email or a chat.'} Lost it? Revoke it and make a new one.</p>
      <div class="mfoot">${k.kind === 'widget' ? '<button class="btn" id="cnksite">Add to your website</button>' : ''}<button class="btn p" id="cnkdone">I've copied it</button></div>`, (d, close) => {
      d.dataset.mgmt = '1'; d.onclick = null;   // not closed by a stray click outside: only by "I've copied it"
      const i = d.querySelector('#cnnewkey'); i.focus(); i.select();
      d.querySelector('#cnkcopy').onclick = async () => { try { await navigator.clipboard.writeText(i.value); d.querySelector('#cnkcopy').textContent = 'Copied'; } catch { i.select(); } };
      d.querySelector('#cnkdone').onclick = close; const s = d.querySelector('#cnksite'); if (s) s.onclick = () => { close(); cnTab('site'); };
    });
  }
  function cnKeyMenu(id) {
    const k = S.cn.keys.find((x) => x.id === id);
    modal(`<h3>${esc(k.name)}</h3><p class="muted small"><code class="mono">${esc(k.prefix)}</code> · ${k.kind === 'widget' ? 'widget key' : 'secret key'} · ${k.mode}</p>
      <div class="lo-acts cn-kacts"><button class="btn" data-m="rename">${ic('edit')} Rename</button><button class="btn" data-m="access">${ic('shield')} Websites and addresses</button>
      <button class="btn" data-m="log">${ic('clock')} Request log</button><button class="btn danger" data-m="revoke">${ic('x')} Revoke</button></div><div class="mfoot"><button class="btn" id="cl">Close</button></div>`, (d, close) => {
      d.dataset.mgmt = '1'; d.querySelector('#cl').onclick = close;
      d.querySelectorAll('[data-m]').forEach((b) => b.onclick = async () => { close(); const m = b.dataset.m; const ws = S.team.id;
        if (m === 'log') { S.cn.reqKey = k.id; return cnTab('log'); }
        if (m === 'revoke') {
          if (!(await ask(`Revoke "${k.name}"? Anything using it (${k.kind === 'widget' ? 'the booking widget on your website' : 'your website or shop'}) stops working straight away. This can't be undone.`, { yes: 'Revoke key', danger: true, title: 'Revoke this key?' }))) return;
          try { await api.conn('api_key_revoke', { ws, key_id: k.id }); if (S.cn.widgetKey && S.cn.widgetKey.startsWith(k.prefix.replace(/…$/, ''))) S.cn.widgetKey = ''; cnMsg('Key revoked.', 'ok'); } catch (e) { cnMsg(esc(plainError(e)), 'bad'); }
          await cnLoad(); return drawConn(true);
        }
        const ren = m === 'rename';
        modal(`<h3>${ren ? 'Rename key' : 'Websites and addresses'}</h3><form id="cnkef">${ren ? `<label class="f"><span>Name</span><input name="name" maxlength="60" required value="${esc(k.name)}"></label>`
          : `<label class="f"><span>Websites it works on <small>${k.kind === 'widget' ? '(at least one)' : '(only if it\'s used inside a web page)'}</small></span><textarea name="origins" rows="3" spellcheck="false">${esc((k.allowed_origins || []).join('\n'))}</textarea></label>
            ${k.kind === 'widget' ? '' : `<label class="f"><span>Only from these internet addresses <small>(empty: any)</small></span><textarea name="ips" rows="3" spellcheck="false">${esc((k.allowed_ips || []).join('\n'))}</textarea></label>`}
            <p class="muted small">What it may do can't be changed: make a new key for that.</p>`}
          <p class="ferr" id="cnkeerr" role="alert" hidden></p><div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">Save</button></div></form>`, (dd, cl) => {
          dd.dataset.mgmt = '1'; dd.querySelector('#cl').onclick = cl;
          dd.querySelector('#cnkef').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target);
            try { if (ren) await api.conn('api_key_rename', { ws, key_id: k.id, key_name: String(fd.get('name') || '').trim() });
              else await api.conn('api_key_set_access', { ws, key_id: k.id, origins: lines(fd.get('origins')), ips: k.kind === 'widget' ? [] : lines(fd.get('ips')) });
              cl(); cnMsg('Saved.', 'ok'); await cnLoad(); drawConn(true);
            } catch (x) { const er = dd.querySelector('#cnkeerr'); er.textContent = plainError(x); er.hidden = false; } };
        });
      });
    });
  }
  function cnHookForm(h) {
    modal(`<h3>${h ? 'Change webhook' : 'Add a webhook endpoint'}</h3><form id="cnhf" novalidate><label class="f"><span>Address (https)</span><input name="url" type="url" required maxlength="500" placeholder="https://example.com/riyeser-webhook" value="${esc(h ? h.url : '')}" spellcheck="false"></label>
      ${h ? '' : `<label class="f"><span>What it's for (optional)</span><input name="description" maxlength="200" placeholder="e.g. Our CRM"></label>
      <div class="f"><span>Live or test?</span><label class="opt"><input type="radio" name="mode" value="live" checked> <b>Live</b><small>What live keys send, and real news from your PCs.</small></label><label class="opt"><input type="radio" name="mode" value="test"> <b>Test</b><small>Only what test keys send.</small></label></div>`}
      <div class="f"><span>Tell it when…</span><div class="pick">${CN.EVENTS.map(([v, l]) => `<label class="pk"><input type="checkbox" name="ev" value="${v}"${(h ? h.events || [] : ['booking.received', 'order.received', 'enquiry.received']).includes(v) ? ' checked' : ''}><span>${l}<small class="mono">${v}</small></span></label>`).join('')}</div></div>
      <p class="ferr" id="cnherr" role="alert" hidden></p><div class="mfoot"><button type="button" class="btn" id="cl">Cancel</button><button class="btn p">${h ? 'Save' : 'Add endpoint'}</button></div></form>`, (d, close) => {
      d.dataset.mgmt = '1'; d.querySelector('#cl').onclick = close;
      d.querySelector('#cnhf').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); const err = d.querySelector('#cnherr'); const say = (m) => { err.textContent = m; err.hidden = false; };
        const url = String(fd.get('url') || '').trim(); const events = fd.getAll('ev');
        let u = null; try { u = new URL(url); } catch { /* not an address */ }
        if (!u || u.protocol !== 'https:') return say('Use an address that starts with https:// (plain http isn\'t allowed).');
        if (/^(localhost|.*\.local|.*\.internal|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(u.hostname)) return say('Use a public address on the internet (not localhost, an internal name or a bare IP address).');
        if (!events.length) return say('Tick at least one thing to be told about.');
        try {
          if (h) { await api.conn('api_webhook_update', { ws: S.team.id, hook_id: h.id, url, events, active: null }); close(); cnMsg('Saved.', 'ok'); }
          else { const r = await api.conn('api_webhook_create', { ws: S.team.id, url, events, hook_mode: fd.get('mode'), description: String(fd.get('description') || '').trim() }); close(); cnSecretOnce(r); }
          await cnLoad(); drawConn(true);
        } catch (x) { say(plainError(x)); }
      };
    });
  }
  function cnSecretOnce(r) {
    modal(`<h3>${ic('shield')} Copy the signing secret now</h3><p>For <code class="mono">${esc(r.url)}</code>. Your system uses it to check each delivery really came from Riyeser.</p>
      <div class="copyrow"><input id="cnsecret" class="mono" readonly value="${esc(r.secret)}" aria-label="Signing secret"><button class="btn p" id="cnscopy">Copy</button></div>
      <p class="lo-warn" role="note">⚠️ <b>You won't see this secret again.</b> Keep it secret. Lost it? Make a new secret.</p><div class="mfoot"><a class="btn" href="/developers/webhooks.html" target="_blank" rel="noopener">How to check it</a><button class="btn p" id="cnsdone">I've copied it</button></div>`, (d, close) => {
      d.dataset.mgmt = '1'; d.onclick = null; const i = d.querySelector('#cnsecret'); i.select();
      d.querySelector('#cnscopy').onclick = async () => { try { await navigator.clipboard.writeText(i.value); d.querySelector('#cnscopy').textContent = 'Copied'; } catch { i.select(); } };
      d.querySelector('#cnsdone').onclick = close;
    });
  }
  async function cnDeliveries(h) {
    let rows = []; try { rows = await api.conn('api_webhook_deliveries_list', { ws: S.team.id, hook_id: h.id, max_rows: 50 }) || []; } catch (e) { return cnMsg(esc(plainError(e)), 'bad'); }
    modal(`<h3>Deliveries</h3><p class="muted small"><code class="mono">${esc(h.url)}</code> · the last 30 days</p>${rows.length ? `<div class="lo-tw"><table class="lo cn-del"><thead><tr><th>When</th><th>Event</th><th>Status</th><th>Answer</th></tr></thead><tbody>
      ${rows.map((x) => `<tr><td data-l="When"><div class="cn-c">${esc(cnWhen(x.created_at))}</div></td><td data-l="Event"><div class="cn-c"><code class="mono">${esc(x.event)}</code></div></td><td data-l="Status"><div class="cn-c">${cnPill(x.status)}${x.attempts > 1 ? `<small class="cn-sub">${x.attempts} tries${x.next_at && x.status === 'pending' ? `, next ${esc(cnWhen(x.next_at))}` : ''}</small>` : ''}</div></td>
        <td data-l="Answer"><div class="cn-c">${x.last_status ? esc(x.last_status) : ''}${x.last_error ? ` <small class="cn-sub cn-err">${esc(x.last_error)}</small>` : ''}${x.delivered_at ? `<small class="cn-sub">delivered ${esc(cnWhen(x.delivered_at))}</small>` : ''}</div></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" id="cndelempty">Nothing sent yet. Press <b>Send test</b> to try it.</p>'}
      <div class="mfoot"><button class="btn" id="cl">Close</button></div>`, (d, close) => { d.dataset.mgmt = '1'; d.querySelector('#cl').onclick = close; });
  }

  // ------------------------------------------------------------------ ☎ My phone (everyone): my extension, my desk phone, how to set it up
  // Back from the Desk phones and My phone pages: to Riyeser home, or the Link view they came from.
  const backLabel = (b) => ({ home: 'Riyeser home', manage: 'Back to Management', settings: 'Back to Settings', devices: 'Back to My phone and devices' })[b] || 'Back to chat';
  function goBack(b) {
    if (b === 'home') { S.home = true; renderHome(); return; }
    S.home = false; S.nav = ['manage', 'settings', 'devices', 'signin'].includes(b) ? b : 'chat'; S.pane = S.nav === 'chat' && S.ch && !narrow() ? 'main' : 'list'; render();
  }
  async function myPhonePage(back) {
    S.myBack = back || S.myBack || (S.home ? 'home' : 'chat'); S.view = 'myphone';
    S.my = { data: undefined, pw: null, shown: false };
    await loadMyPhone(); drawMyPhone();
    clearInterval(S.myTimer); S.myTimer = setInterval(async () => {
      if (!document.getElementById('myPhonePage')) { clearInterval(S.myTimer); return; }
      if (document.hidden || document.querySelector('.modal') || S.my.busy) return;
      await loadMyPhone(); drawMyPhone();
    }, 20000);
  }
  async function loadMyPhone() { try { S.my.data = await api.linkMyPhone(S.team.id); S.my.error = null; } catch (e) { S.my.error = plainError(e); } }
  function drawMyPhone() {
    const t = S.team; const d = S.my.data || {}; const me = S.people.find((p) => p.user_id === S.user.id) || {};
    const ext = d.extension != null ? String(d.extension) : (S.my.data === null && me.extension ? String(me.extension) : null);
    const owner = d.owner_name || (S.people.find((p) => p.role === 'owner') || {}).display_name || 'the business owner';
    const admin = isAdmin(); const calls = d.calls != null ? !!d.calls : !!(S.features && S.features.calls);
    const o = d.office || null; const phones = d.phones || [];
    const grp = d.first_group || (S.branches[0] && S.branches[0].extension ? { extension: String(S.branches[0].extension), name: S.branches[0].name } : null);
    const addr = (o && o.address) || '';
    tabIcon(false); document.title = 'My phone · Riyeser'; $app.className = 'acct home';
    const ready = calls && o;
    $app.innerHTML = `<header class="htop"><button class="btn sm" id="myback">← ${backLabel(S.myBack)}</button><b class="hbrand-t">☎ My phone</b><span class="hme">${esc(t.name)}</span></header>
      <main class="hmain" id="myPhonePage"><h1>My phone</h1>${S.my.error ? `<div class="err">${esc(S.my.error)}</div>` : ''}
        <section class="lo-card my-ext"><small>Your extension</small>${ext ? `<p class="my-big" id="myext">Others call you by dialling <b>${esc(ext)}</b></p>`
          : `<p id="myext">You don't have an extension yet. Ask ${esc(owner)} to give you one in People &amp; access.</p>`}</section>
        ${!ready ? `<section class="lo-card" id="mynone">${admin ? `<p>Your business hasn't set up office phones yet.</p><button class="btn p" id="mytophones">☎ Open the Phones set-up guide</button>`
          : `<p>Your business hasn't set up office phones yet. Ask ${esc(owner)}.</p>`}</section>` : `
        <h3 class="hsec">Your desk phone${phones.length > 1 ? 's' : ''}</h3>
        ${phones.length ? `<div class="hplan my-phones">${phones.map((p) => `<div><span>${SVG_PHONE}<span><b>${esc(phoneLabel(p))}</b><small>${modelLine(p)}</small></span></span>
          <span class="my-st"><span class="dot ${p.registered ? 'on' : ''}">${p.registered ? '●' : '○'}</span> ${p.registered ? 'connected' : 'not connected'}<small>${p.registered ? 'now' : p.last_registered ? `last seen ${ago(p.last_registered)}` : 'not seen yet'}</small></span></div>`).join('')}</div>`
          : '<p class="muted" id="mynophone">No desk phone yet.</p>'}
        <section class="lo-card my-guide" id="myguide"><h2>Set up my desk phone</h2>
          <ol class="lo-steps my-steps">
            <li><div><div class="my-pics">${SVG_SOCKET}${SVG_PHONE}</div>Plug the phone into a network socket at the office (and into power, if it has an adapter).</div></li>
            <li><div>Most phones set themselves up: your manager will see it appear and give it to you.</div></li>
            <li><div>If it doesn't, type these into the phone's account settings:
              ${ext ? `<dl class="lo-sip"><dt>Server address</dt><dd><code id="myaddr">${esc(addr || '—')}</code><button class="btn sm" data-cp="${esc(addr)}">Copy</button></dd>
                <dt>Port</dt><dd><code id="myport">${esc(o.sip_port || 5060)}</code></dd>
                <dt>Username / Account</dt><dd><code id="myuser">${esc(ext)}</code><button class="btn sm" data-cp="${esc(ext)}">Copy</button></dd>
                <dt>Password</dt><dd><code id="mypw">${S.my.shown && S.my.pw ? esc(S.my.pw) : '••••••••••••••••'}</code><button class="btn sm" id="myshow">${S.my.shown && S.my.pw ? 'Hide' : 'Show'}</button><button class="btn sm" id="mycppw">Copy</button></dd></dl>
                <div id="mystat" class="lo-stat"></div>
                <p class="muted small">Your password is kept on the office PC, never online. Showing it is recorded in your business's history.</p>`
                : '<p class="muted">You need an extension first.</p>'}
              ${menusHtml('mymenus')}</div></li>
            <li><div>Test it: dial another extension${grp ? `, e.g. <b>${esc(grp.extension)}</b> for ${esc(grp.name)}` : ''}.</div></li>
          </ol></section>
        ${ext ? `<section class="lo-card my-dnd"><label class="sw"><input type="checkbox" id="mydnd"${d.dnd ? ' checked' : ''} aria-label="Do not disturb"><span></span></label>
          <div><b>Do not disturb</b><small>Your phones don't ring, and callers hear busy. You can also dial *78 (on) and *79 (off) on your desk phone.</small></div></section>` : ''}`}
        <section class="lo-card"><h4>📞 Calls from this app</h4><p>You can also call people and branches from Riyeser Link Chat itself.</p>${calls ? '<button class="btn" id="mycall">📞 Call someone</button>' : ''}</section>
        <div class="lo-warn my-sos"><b>🚫 No emergency calls.</b> Office phones can only call each other. Keep a mobile or normal phone line for emergency calls (000, 111, 112, 911).</div>
        <h3 class="hsec">Something wrong?</h3><div class="hhelp"><button class="btn" id="myreport">🛠 Report a phone issue</button><a class="btn" href="/help/link.html#own-desk-phone">📖 Help: Set up your own desk phone</a></div>
      </main>`;
    const on = (sel, fn) => { const el = $app.querySelector(sel); if (el) el.onclick = fn; };
    on('#myback', () => { clearInterval(S.myTimer); S.view = null; S.my.pw = null; goBack(S.myBack); });
    on('#mytophones', mg(() => { clearInterval(S.myTimer); phonesPage(S.myBack === 'home' ? 'home' : 'manage'); }));
    on('#mycall', dialPad);
    on('#myreport', () => reportPhone(phones[0], ext, o ? `Riyeser Link Office last reported ${ago(o.last_seen)}` : ''));
    $app.querySelectorAll('[data-cp]').forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.cp); b.textContent = 'Copied'; } catch { /* select it */ } });
    const say = (h, c) => { const el = $app.querySelector('#mystat'); if (el) { el.className = `lo-stat ${c || ''}`; el.innerHTML = h; } };
    const show = async () => {
      if (S.my.pw) return S.my.pw; if (S.my.busy) return null; S.my.busy = true;
      try {
        const { kp, jwk } = await oneOffKey();
        say(`<span class="spin sm"></span> ${esc('Asking Riyeser Link Office for your password…')}`);
        const id = await api.linkMyReveal(t.id, jwk);
        const r = await followCmd(id, say, { wantReveal: true, page: 'myPhonePage' });
        if (!r) return null;
        const sealed = await api.linkRevealTake(id);
        if (!sealed) { say('That password was already shown, or 5 minutes have passed. Press Show again.', 'bad'); return null; }
        S.my.pw = await openSealed(kp, sealed); S.my.shown = true;
        $app.querySelector('#mypw').textContent = S.my.pw; $app.querySelector('#myshow').textContent = 'Hide';
        say('Shown to you only, on this screen. It isn\'t kept anywhere online.', 'ok');
        return S.my.pw;
      } catch (err) { say(esc(plainError(err)), 'bad'); return null; } finally { S.my.busy = false; }
    };
    on('#myshow', async () => {
      if (S.my.pw && S.my.shown) { S.my.shown = false; $app.querySelector('#mypw').textContent = '••••••••••••••••'; $app.querySelector('#myshow').textContent = 'Show'; return; }
      if (S.my.pw) { S.my.shown = true; $app.querySelector('#mypw').textContent = S.my.pw; $app.querySelector('#myshow').textContent = 'Hide'; return; }
      await show(); });
    on('#mycppw', async () => { const v = await show(); if (!v) return; try { await navigator.clipboard.writeText(v); $app.querySelector('#mycppw').textContent = 'Copied'; } catch { /* shown instead */ } });
    const dn = $app.querySelector('#mydnd');
    if (dn) dn.onchange = async () => {
      S.my.busy = true; const want = dn.checked;
      try { const id = await api.linkMyDnd(t.id, want); const r = await followCmd(id, phMsg, { page: 'myPhonePage' });
        if (r) { phMsg(want ? 'Do not disturb is on.' : 'Do not disturb is off.', 'ok'); if (S.my.data) S.my.data.dnd = want; } else dn.checked = !want; }
      catch (err) { phMsg(esc(plainError(err)), 'bad'); dn.checked = !want; } finally { S.my.busy = false; }
    };
  }
  // ⚙ Settings: the Settings view (about you; the business's own settings are in Management).
  function settingsMenu() { setNav('settings'); }

  const Calls = (() => {
    // ICE: only Riyeser's own relay (its STUN/TURN, with 12-hour passwords from link_relay_turn), never Google's or anyone
    // else's. With no relay set up, calls use only the computers' own addresses (fine on one network).
    let ICE = CFG.iceServers || []; let iceAt = 0; let iceTtl = 0; let iceFor = null;
    async function refreshIce() {
      if (!S.team || !api.linkRelayTurn) return ICE;
      if (iceFor === S.team.id && Date.now() - iceAt < (iceTtl * 1000) / 2) return ICE;
      try {
        const t = await Promise.race([api.linkRelayTurn(S.team.id), new Promise((r) => setTimeout(() => r(undefined), 2500))]);
        if (t === undefined) return ICE;
        ICE = t && Array.isArray(t.ice_servers) && t.ice_servers.length ? t.ice_servers : (CFG.iceServers || []);
        iceAt = Date.now(); iceTtl = (t && t.ttl) || 600; iceFor = S.team.id;
      } catch { /* keep what we have: the call still works on one network */ }
      return ICE;
    }
    let call = null; let listening = null;
    const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'c' + Date.now() + Math.random().toString(16).slice(2));
    const send = (to, kind, payload) => api.signal(S.team.id, call.id, to, kind, payload).catch((e) => console.warn('call signal', e));
    const myName = () => (S.people.find((p) => p.user_id === S.user.id) || {}).display_name || 'Someone';

    // ---- sounds: a ring for incoming calls, a softer ring-back while calling out
    let audio = null; let toneTimer = null;
    function tone(kind) {
      stopTone();
      try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
      const beep = (f1, f2, len) => { const t = audio.currentTime; const g = audio.createGain(); g.gain.value = kind === 'in' ? 0.12 : 0.05; g.connect(audio.destination);
        for (const f of [f1, f2]) { const o = audio.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + len); } };
      const once = () => (kind === 'in' ? (beep(440, 480, 0.4), setTimeout(() => beep(440, 480, 0.4), 600)) : beep(400, 450, 1.0));
      once(); toneTimer = setInterval(once, kind === 'in' ? 2500 : 3000);
    }
    function stopTone() { clearInterval(toneTimer); toneTimer = null; }

    // ---- the call pill: a slim bar across the top while you're on a call (the page moves down for it, so it never
    // covers the chat), a card for an incoming call, and a bigger window with video.
    function box() { let b = document.getElementById('callbox'); if (!b) { b = document.createElement('div'); b.id = 'callbox'; document.body.appendChild(b); } return b; }
    const fmtTime = (ms) => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
    const extLine = () => { const e = call.peer ? extOf(call.peer) : call.group ? (groupById(call.group) || {}).extension : null; return e ? `Ext. ${e}` : ''; };
    // a group call: who's ringing now ("Ringing Ana", "Ringing Ana, Sam", "Trying Sales: ringing Tom")
    const ringingLine = () => { const r = (call.ringing || []).map((u) => String(nameOf(u)).split(/\s+/)[0]); const who = r.length > 3 ? `${r.slice(0, 3).join(', ')} +${r.length - 3}` : r.join(', ');
      return `${call.trying ? `Trying ${esc(call.trying)}: ` : ''}${who ? `ringing ${esc(who)}` : 'Calling'}…`; };
    function draw() {
      const b = box();
      const pill = !!call && call.status !== 'incoming' && !(call.cam || call.remoteVideo);
      document.documentElement.classList.toggle('oncall', pill);
      if (!call) { b.innerHTML = ''; b.className = ''; return; }
      const who = call.peer ? nameOf(call.peer) : call.label; const ext = extLine();
      const sub = call.status === 'incoming' ? `${ext ? ext + ' · ' : ''}Incoming call${call.via ? ` to ${esc(call.via)}` : ''}`
        : call.status === 'calling' ? `${ext ? ext + ' · ' : ''}${call.gp ? ringingLine() : 'Calling…'}` : call.status === 'connecting' ? 'Connecting…'
        : call.status === 'live' ? `${ext ? ext + ' · ' : ''}<span id="ctime">${fmtTime(Date.now() - call.startedAt)}</span>${call.held ? ' · <b class="chold">On hold</b>' : ''}${call.remoteHeld ? ' · <b class="chold">They put you on hold</b>' : ''}${call.sim ? ' · demo call, no sound' : ''}`
        : esc(call.note || 'Call ended');
      const live = call.status === 'live';
      b.className = 'on' + (call.status === 'incoming' ? ' ringing' : pill ? ' pill' : ' bar') + (call.status === 'ended' ? ' ended' : '') + (call.cam || call.remoteVideo ? ' video' : '') + (call.cam && call.remoteVideo ? ' both' : '');
      const btn = (id, icon, label, extra = '') => `<button class="cb${extra}" id="${id}" title="${label}" aria-label="${label}">${ic(icon)}<span>${label}</span></button>`;
      const ctl = call.status === 'ended' ? '' : `${btn('c-mute', call.muted ? 'micoff' : 'mic', call.muted ? 'Unmute' : 'Mute', call.muted ? ' off' : '')}
            ${btn('c-hold', 'pause', call.held ? 'Resume' : 'Hold', call.held ? ' off' : '').replace('<button', live ? '<button' : '<button disabled')}
            ${btn('c-audio', 'speaker', 'Audio')}
            ${live && !call.sim ? btn('c-cam', 'cam', call.cam ? 'Camera off' : 'Camera', call.cam ? ' off' : '') : ''}
            <button class="cb no" id="c-end" title="${live ? 'End call' : 'Cancel'}" aria-label="${live ? 'End call' : 'Cancel'}">${ic('hang')}<span>${live ? 'End' : 'Cancel'}</span></button>`;
      const pic = (big) => (call.peer ? `<span class="lk-av">${av(call.peer, who, big ? 'big' : '')}${Presence.dot(call.peer)}</span>` : `<span class="av${big ? ' big' : ''} lk-brav">${ic('phone')}</span>`);
      b.innerHTML = pill
        ? `<div class="cpill${live ? ' live' : ''}" role="region" aria-label="Call"><span class="cwho">${pic(false)}<span><b>${esc(who || '')}</b><small>${sub}</small></span></span>
            <span class="cbtns">${ctl}</span><video id="rv" autoplay playsinline hidden></video><video id="lv" autoplay playsinline muted hidden></video><audio id="ra" autoplay></audio></div>`
        : `<div class="cwin" role="dialog" aria-label="${call.status === 'incoming' ? 'Incoming call' : 'Call'}">
        <video id="rv" autoplay playsinline ${call.remoteVideo ? '' : 'hidden'}></video><video id="lv" autoplay playsinline muted ${call.cam ? '' : 'hidden'}></video>
        <div class="cwho">${pic(true)}<div><b>${esc(who || '')}</b><small>${sub}</small></div></div>
        <div class="cbtns">${call.status === 'incoming'
          ? `<button class="cb no" id="c-dec">${ic('hang')}<span>Decline</span></button><button class="cb yes" id="c-ans">${ic('phone')}<span>Answer</span></button>` : ctl}</div>
        <audio id="ra" autoplay></audio></div>`;
      const on = (id, fn) => { const e = b.querySelector(id); if (e) e.onclick = fn; };
      on('#c-ans', answer); on('#c-dec', decline); on('#c-end', () => hangup()); on('#c-mute', mute); on('#c-cam', camera); on('#c-hold', hold); on('#c-audio', (e) => audioMenu(e.currentTarget));
      const ra = b.querySelector('#ra');
      if (call.remoteStream) { ra.srcObject = call.remoteStream; b.querySelector('#rv').srcObject = call.remoteStream; }
      ra.muted = !!call.held; if (call.sinkId && ra.setSinkId) ra.setSinkId(call.sinkId).catch(() => {});
      if (call.camTrack) b.querySelector('#lv').srcObject = new MediaStream([call.camTrack]);
      if (typeof Presence !== 'undefined' && S.team) Presence.changed();
    }
    // Someone on Busy / Do not disturb, At lunch or Unavailable: their phone doesn't ring, and you're told so.
    function notNow(label, why, text) {
      const c = { id: uuid(), status: 'ended', note: text || `${label} is ${why}, so the call didn't ring. Send a message instead.` }; call = c; draw();
      setTimeout(() => { if (call === c) { call = null; draw(); } }, 4500);
    }
    setInterval(() => { const t = document.getElementById('ctime'); if (t && call && call.startedAt) t.textContent = fmtTime(Date.now() - call.startedAt); }, 1000);
    // Mute and Hold: on hold, your microphone and camera stop and you don't hear them; they see "On hold".
    function tracks() {
      if (!call) return;
      if (call.local) call.local.getAudioTracks().forEach((t) => { t.enabled = !call.muted && !call.held; });
      if (call.camTrack) call.camTrack.enabled = !call.held;
      const ra = document.getElementById('ra'); if (ra) ra.muted = !!call.held;
    }
    function hold() { if (!call || call.status !== 'live') return; call.held = !call.held; tracks(); if (call.peer && !call.sim) send(call.peer, 'hold', { on: call.held }); draw(); }
    // Audio: choose the microphone, and the speaker or headset where the browser allows it.
    async function audioMenu(anchor) {
      let devs = []; try { devs = await navigator.mediaDevices.enumerateDevices(); } catch { /* no list */ }
      const ins = devs.filter((d) => d.kind === 'audioinput'); const outs = devs.filter((d) => d.kind === 'audiooutput');
      const canOut = 'setSinkId' in HTMLMediaElement.prototype;
      const curIn = call && call.local && call.local.getAudioTracks()[0] ? (call.local.getAudioTracks()[0].getSettings().deviceId || '') : '';
      const opt = (d, cur, i) => `<option value="${esc(d.deviceId)}"${d.deviceId === cur ? ' selected' : ''}>${esc(d.label || `Device ${i + 1}`)}</option>`;
      popMenu(anchor, `<div class="mh">Audio</div><form class="mform" id="audf"><label><span>Microphone</span><select id="ain">${ins.map((d, i) => opt(d, curIn, i)).join('') || '<option>Default microphone</option>'}</select></label>
        ${canOut ? `<label><span>Speaker or headset</span><select id="aout">${outs.map((d, i) => opt(d, (call && call.sinkId) || 'default', i)).join('') || '<option value="">Default speaker</option>'}</select></label>` : '<p class="mnote">This browser plays calls through your default speaker. Change it in Windows sound settings.</p>'}</form>`, (d) => {
        d.querySelector('#ain').onchange = async (e) => {
          if (!call || !call.local) return;
          try { const st = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: e.target.value }, echoCancellation: true, noiseSuppression: true } });
            const nt = st.getAudioTracks()[0]; const old = call.local.getAudioTracks()[0];
            const snd = call.pc && call.pc.getSenders().find((x) => x.track && x.track.kind === 'audio'); if (snd) await snd.replaceTrack(nt);
            if (old) { call.local.removeTrack(old); old.stop(); } call.local.addTrack(nt); tracks();
          } catch { tell('That microphone couldn\'t be used. Check it\'s plugged in.'); } };
        const ao = d.querySelector('#aout'); if (ao) ao.onchange = async (e) => { if (!call) return; call.sinkId = e.target.value; const ra = document.getElementById('ra');
          try { if (ra && ra.setSinkId) await ra.setSinkId(call.sinkId); } catch { tell('That speaker couldn\'t be used.'); } };
      }, 'audmenu');
    }

    async function mic() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser can\'t make calls. Use Riyeser Central, Chrome or Edge.');
      try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false }); }
      catch (e) { throw new Error('Riyeser Link Chat needs your microphone for calls. Allow it when asked (or in the browser\'s site settings), then try again.'); }
    }

    // ---- start a call to a person ({user}) or a ring group ({group}; {branch} = that branch's number)
    async function start(t) {
      if (!S.features.calls) return upsell();
      if (call && call.status !== 'ended') return;
      if (t.branch && !t.group) { const g = groupOfBranch(t.branch); if (!g) return; t = { group: g.id }; }
      if (t.group) return startGroup(t.group);
      if (Presence.quiet(t.user)) { const p = S.presence[t.user] || {};
        return notNow(nameOf(t.user), { lunch: 'at lunch', unavailable: 'unavailable' }[normManual(p.manual || p.status)] || 'busy (Do not disturb)'); }
      const targets = [t.user]; const label = nameOf(t.user);
      call = { id: uuid(), dir: 'out', status: 'calling', targets: new Set(targets), label, branch: null, peer: t.user, pendingIce: [], wantVideo: !!t.video, at: new Date().toISOString() };
      draw();
      try { call.local = await mic(); } catch (e) { call = null; draw(); return tell(e.message); }
      if (!call) return;
      tone('out');
      ringTo(call, targets, null);
      // M9: nobody it rings is online: 8 seconds (another tab may still wake up), then "… isn't online"; else 30 seconds
      const allOff = !Presence.off && targets.every((u) => Presence.info(u).status === 'offline');
      call.timeout = setTimeout(() => { if (call && call.status === 'calling') { for (const to of call.targets) send(to, 'cancel'); finish(allOff ? `${label} isn't online` : 'No answer', true); } }, allOff ? 8000 : 30000);
    }
    // Ring these people now (a group call says which group, so the database only lets its chosen people ring).
    function ringTo(c, users, gid) {
      for (const to of users) {
        c.targets.add(to);
        api.signal(S.team.id, c.id, to, 'ring', { from_name: myName(), via: gid ? c.label : null, ...(gid && !String(gid).startsWith('b:') ? { group: gid } : {}) }).catch((e) => {
          // the database refused: they've just chosen Busy / Do not disturb, At lunch or Unavailable (or aren't chosen for the group any more)
          if (call !== c || c.status !== 'calling') return;
          if (!/row-level|policy|403/i.test(String(e && e.message))) { console.warn('call signal', e); return; }
          c.targets.delete(to); if (!c.targets.size) { if (c.gp) stepDone(c); else { clearTimeout(c.timeout); finish(`${c.label} can't take calls right now (busy or away)`, true); } }
        });
      }
    }

    // ---- a ring group: only the people chosen for it (ring_group_plan), all at once, one after another, or starting
    // with the next person each time. Busy / Do not disturb, At lunch, Unavailable and On a call are skipped. If nobody
    // answers in the group's time: another group, one person, or a missed call (3 groups at most, never one twice).
    async function groupPlan(g) {
      let p = null;
      if (!g.legacy) p = await api.ringPlan(S.team.id, g.id);
      if (!p) {   // a database without ring_group_plan: the group as listed (and everyone in a branch on an older database)
        let ids = (g.members || []).filter((m) => m.user_id && m.user_id !== S.user.id).map((m) => m.user_id);
        if (g.strategy === 'rotate' && ids.length) { S.rot = S.rot || {}; const k = (S.rot[g.id] || 0) % ids.length; ids = [...ids.slice(k), ...ids.slice(0, k)]; S.rot[g.id] = k + 1; }
        p = { ...g, ring: ids, skipped: [] };
      }
      return p;
    }
    function usePlan(c, p) {
      const G = c.gp; const quiet = (p.ring || []).filter((u) => u === S.user.id || Presence.quiet(u));
      Object.assign(G, { groupId: p.id, strategy: p.strategy || 'all', queue: (p.ring || []).filter((u) => !quiet.includes(u)),
        stepMs: ((p.strategy === 'order' || p.strategy === 'rotate') ? Math.min(p.ring_seconds || 15, p.timeout_seconds || 30) : (p.timeout_seconds || 30)) * 1000,
        timeoutMs: (p.timeout_seconds || 30) * 1000, deadline: Date.now() + (p.timeout_seconds || 30) * 1000,
        fallback: p.fallback === 'group' && p.fallback_group ? { type: 'group', id: p.fallback_group } : p.fallback === 'person' && p.fallback_user ? { type: 'person', user: p.fallback_user } : null });
      G.tried.add(p.id); G.chosen += (p.ring || []).length + (p.skipped || []).length; G.skipped += (p.skipped || []).length + quiet.length;
    }
    async function startGroup(gid) {
      const g = groupById(gid); if (!g) return;
      call = { id: uuid(), dir: 'out', status: 'calling', targets: new Set(), label: g.name, group: g.id, branch: g.branch_id || null, peer: null, pendingIce: [], at: new Date().toISOString(),
        gp: { tried: new Set(), hops: 0, chosen: 0, skipped: 0, rang: 0, queue: [] } };
      const c = call; draw();
      let p; try { p = await groupPlan(g); } catch (e) { call = null; draw(); return tell(plainError(e)); }
      if (call !== c) return;
      usePlan(c, p);
      if (!c.gp.queue.length && !c.gp.fallback) {   // nobody to ring: say why, and it's a missed call
        call = null; draw();
        if (!c.gp.chosen) { logCall({ id: c.id, dir: 'out', group: g.id, branch: g.branch_id || null, label: g.name, at: c.at, dur: 0, result: 'no answer' });
          return notNow('', '', `Nobody is chosen to answer ${g.name}${g.extension ? ` (${g.extension})` : ''} yet, so it didn't ring. ${isAdmin() ? 'Choose who answers in Management › Ring groups.' : 'The owner or an admin chooses who answers it.'}`); }
        return notNow(`Everyone chosen for ${g.name}`, 'busy or away from their desk');
      }
      try { c.local = await mic(); } catch (e) { call = null; draw(); return tell(e.message); }
      if (call !== c) return;
      tone('out');
      ringNext(c);
    }
    // The current step is over (its time is up, or everyone in it said no): stop it ringing, then the next.
    function stepDone(c) {
      if (call !== c || c.status !== 'calling') return;
      clearTimeout(c.timeout);
      for (const to of c.targets) send(to, 'cancel');
      c.targets.clear();
      ringNext(c);
    }
    async function ringNext(c) {
      const G = c.gp;
      while (call === c && c.status === 'calling') {
        if (G.queue.length && Date.now() < G.deadline - 300) {
          const step = G.strategy === 'all' ? G.queue.splice(0) : [G.queue.shift()];
          G.rang += step.length; c.ringing = step; draw();
          ringTo(c, step, G.groupId);
          const off = !Presence.off && step.every((u) => Presence.info(u).status === 'offline');
          c.timeout = setTimeout(() => stepDone(c), Math.max(500, Math.min(off ? 8000 : G.stepMs, G.deadline - Date.now())));
          return;
        }
        const fb = G.fallback; G.fallback = null; G.queue = [];
        if (!fb || G.hops >= 3) break;
        G.hops++;
        if (fb.type === 'group') {
          const o = groupById(fb.id); if (!o || G.tried.has(o.id)) break;
          let p; try { p = await groupPlan(o); } catch { break; }
          if (call !== c) return;
          usePlan(c, p); c.trying = o.name;
        } else if (fb.type === 'person') {
          if (fb.user === S.user.id || Presence.quiet(fb.user)) continue;
          Object.assign(G, { strategy: 'all', queue: [fb.user], stepMs: G.timeoutMs, deadline: Date.now() + G.timeoutMs }); c.trying = nameOf(fb.user);
        }
      }
      if (call === c && c.status === 'calling') finish(G.rang ? 'No answer' : `Everyone chosen for ${c.label} is busy or away`, true);
    }

    function newPc() {
      const pc = new RTCPeerConnection({ iceServers: ICE });
      pc.onicecandidate = (e) => { if (e.candidate && call && call.peer) send(call.peer, 'ice', e.candidate.toJSON()); };
      pc.ontrack = (e) => { if (!call) return; call.remoteStream = call.remoteStream || new MediaStream();
        if (!call.remoteStream.getTracks().includes(e.track)) call.remoteStream.addTrack(e.track);
        if (e.track.kind === 'video') { e.track.onunmute = () => { if (call) { call.remoteVideo = true; draw(); } }; e.track.onmute = () => { if (call) { call.remoteVideo = false; draw(); } }; }
        draw(); };
      pc.onconnectionstatechange = () => {
        if (!call) return;
        if (pc.connectionState === 'connected' && call.status !== 'live') { call.status = 'live'; call.startedAt = Date.now(); stopTone(); draw(); if (call.wantVideo && !call.cam) { call.wantVideo = false; camera(); } }
        if (pc.connectionState === 'failed') { if (call.peer) send(call.peer, 'hangup'); finish('Couldn\'t connect. A network between you may be blocking calls.'); }
      };
      return pc;
    }
    async function flushIce() { if (!call || !call.pc || !call.pc.remoteDescription) return; for (const c of call.pendingIce.splice(0)) { try { await call.pc.addIceCandidate(c); } catch { /* old candidate */ } } }

    async function onSignal(sig) {
      if (!sig || !S.team) return;
      if (sig.created_at && Date.now() - new Date(sig.created_at) > 60000) return;   // something old
      const k = sig.kind; const from = sig.from_user; const pl = sig.payload || {};
      if (k === 'ring') {
        if (call && call.status !== 'ended') { api.signal(S.team.id, sig.call_id, from, 'busy').catch(() => {}); return; }
        if (!S.features.calls) return;
        if (Presence.quiet(S.user.id)) {   // Busy / Do not disturb, At lunch, Unavailable: it doesn't ring; they're told, you see it as missed
          api.signal(S.team.id, sig.call_id, from, 'decline', { dnd: true }).catch(() => {});
          logCall({ id: sig.call_id, dir: 'in', peer: from, at: new Date().toISOString(), dur: 0, result: 'missed', via: pl.via || null }); return;
        }
        call = { id: sig.call_id, dir: 'in', status: 'incoming', peer: from, via: pl.via || null, pendingIce: [], at: new Date().toISOString() };
        tone('in'); draw(); alertIncoming(); return;
      }
      if (!call || sig.call_id !== call.id) return;
      if (call.dir === 'in') {
        if (k === 'cancel') return finish('Missed call');
        if (k === 'taken') return finish('Answered by someone else');
        if (k === 'offer' && call.pc) {
          await call.pc.setRemoteDescription(pl);
          call.pc.getTransceivers().forEach((t) => { if (t.receiver.track && t.receiver.track.kind === 'video') t.direction = 'sendrecv'; });
          const ans = await call.pc.createAnswer(); await call.pc.setLocalDescription(ans);
          send(from, 'answer', { type: ans.type, sdp: ans.sdp }); await flushIce(); return;
        }
      } else {
        if (k === 'accept' && call.status === 'calling') {
          clearTimeout(call.timeout); call.peer = from; call.targets.delete(from);
          for (const to of call.targets) send(to, 'taken'); call.targets.clear();
          if (pl.demo) { call.sim = true; call.status = 'live'; call.startedAt = Date.now(); stopTone(); draw(); return; }
          call.status = 'connecting'; draw();
          await refreshIce(); if (!call || call.status !== 'connecting') return;
          call.pc = newPc();
          call.local.getTracks().forEach((tr) => call.pc.addTrack(tr, call.local));
          call.pc.addTransceiver('video', { direction: 'sendrecv' });
          const off = await call.pc.createOffer(); await call.pc.setLocalDescription(off);
          send(from, 'offer', { type: off.type, sdp: off.sdp }); return;
        }
        if (k === 'accept' && from !== call.peer) { api.signal(S.team.id, call.id, from, 'taken').catch(() => {}); return; }
        if ((k === 'decline' || k === 'busy') && call.status === 'calling') {
          call.targets.delete(from); if (!call.targets.size && call.gp) { stepDone(call); return; }
          if (!call.targets.size) { clearTimeout(call.timeout); finish(k === 'busy' ? `${call.label} is on another call` : pl.dnd || pl.mic ? `${call.label} is busy and can't take calls right now` : `${call.label} declined the call`, true); }
          return;
        }
        if (k === 'answer' && call.pc) { await call.pc.setRemoteDescription(pl); await flushIce(); return; }
      }
      if (k === 'ice' && from === call.peer) { if (call.pc && call.pc.remoteDescription) { try { await call.pc.addIceCandidate(pl); } catch { /* ignore */ } } else call.pendingIce.push(pl); return; }
      if (k === 'hangup' && from === call.peer) return finish('Call ended');
      if (k === 'hold' && from === call.peer) { call.remoteHeld = !!pl.on; draw(); return; }
    }

    async function answer() {
      if (!call || call.status !== 'incoming') return;
      stopTone(); call.status = 'connecting'; draw();
      try { call.local = await mic(); } catch (e) { send(call.peer, 'decline', { mic: true }); finish(e.message); return; }
      await refreshIce(); if (!call || call.status !== 'connecting') return;
      call.pc = newPc();
      call.local.getTracks().forEach((tr) => call.pc.addTrack(tr, call.local));
      send(call.peer, 'accept');
    }
    function decline() { if (!call) return; send(call.peer, 'decline'); finish('Declined'); }
    function hangup() {
      if (!call) return;
      if (call.status === 'calling') { clearTimeout(call.timeout); for (const to of call.targets) send(to, 'cancel'); return finish('Cancelled', true); }
      if (call.peer) send(call.peer, 'hangup');
      finish('Call ended');
    }
    function mute() { if (!call || !call.local) return; call.muted = !call.muted; tracks(); draw(); }
    async function camera() {
      if (!call || !call.pc) return;
      const tx = call.pc.getTransceivers().find((t) => (t.receiver.track && t.receiver.track.kind === 'video'));
      if (!tx) return;
      if (call.cam) { await tx.sender.replaceTrack(null); call.camTrack && call.camTrack.stop(); call.camTrack = null; call.cam = false; draw(); return; }
      try { const v = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } }); call.camTrack = v.getVideoTracks()[0];
        await tx.sender.replaceTrack(call.camTrack); call.cam = true; tracks(); draw(); }
      catch { tell('Riyeser Link Chat couldn\'t use your camera. Check it\'s plugged in and allowed.'); }
    }

    // ---- end: tidy up, and (caller only) leave a note in the direct message
    async function finish(note, missed) {
      if (!call) return;
      const c = call; call = null; stopTone(); clearTimeout(c.timeout);
      const result = c.startedAt ? 'answered' : c.dir === 'in' ? (note === 'Declined' ? 'declined' : note === 'Answered by someone else' ? 'elsewhere' : 'missed')
        : note === 'Cancelled' ? 'cancelled' : / declined the call$/.test(note) ? 'declined' : / isn't online$/.test(note) ? 'offline' : 'no answer';
      try { logCall({ id: c.id, dir: c.dir, peer: c.peer || null, branch: c.branch || null, group: c.group || null, label: c.peer ? null : c.label, via: c.via || null, at: c.at || new Date().toISOString(),
        dur: c.startedAt ? Math.round((Date.now() - c.startedAt) / 1000) : 0, result }); } catch { /* history is a nice-to-have */ }
      try { c.pc && c.pc.close(); } catch { /* closed */ }
      (c.local ? c.local.getTracks() : []).forEach((t) => t.stop()); c.camTrack && c.camTrack.stop();
      call = { ...c, status: 'ended', note, pc: null }; draw();
      setTimeout(() => { if (call && call.status === 'ended' && call.id === c.id) { call = null; draw(); } }, 2500);
      document.title = NAME; chatTitle();
      if (c.dir === 'out' && (c.peer || c.targets) && !DEMO) api.tidyCall(c.id).catch(() => {});
      if (c.dir === 'out' && c.peer) {
        const text = c.startedAt ? `📞 Call · ${fmtTime(Date.now() - c.startedAt)}` : `📞 Missed call${c.group ? ` to ${c.label}` : ''}`;
        try { const dm = await api.openDm(S.team.id, c.peer); const m = await api.send(S.team.id, dm, text);
          if (S.ch && S.ch.id === dm && m && !S.msgs.find((x) => x.id === m.id)) { S.msgs.push(m); renderMsgs(true); }
          if (!S.chans.find((x) => x.id === dm)) { await loadChans(); renderSide(); } } catch { /* chat note is a nice-to-have */ }
      } else if (c.dir === 'out' && missed && c.group) {
        const g = S.chans.find((x) => x.name === 'general'); if (g) api.send(S.team.id, g.id, `📞 Missed call to ${c.label}`).catch(() => {});
      }
    }

    function alertIncoming() {
      const who = nameOf(call.peer) + (extOf(call.peer) ? ` (ext. ${extOf(call.peer)})` : '');
      document.title = `📞 Incoming call from ${who}`;
      try { if ('Notification' in window && Notification.permission === 'granted') new Notification(NAME, { body: `Incoming call from ${who}${call.via ? ` (${call.via})` : ''}`, icon: 'icon-192.png' }); } catch { /* no notifications */ }
    }

    function listen() {
      if (listening === S.user.id) return; listening = S.user.id;
      api.onSignals(S.user.id, (sig) => onSignal(sig).catch((e) => console.warn('call', e)));
      try { if ('Notification' in window && Notification.permission === 'default') document.addEventListener('click', () => Notification.requestPermission().catch(() => {}), { once: true }); } catch { /* no notifications */ }
    }
    return { start, listen, hold, get current() { return call; } };
  })();

  // ------------------------------------------------------------------ start
  async function start() {
    try {
      const s = await api.session();
      if (!s) { const gone = S.signedOutNote; S.signedOutNote = false;
        if (AUTH.error) { const why = AUTH.errorText; AUTH.error = ''; clearAuthLink();
          return gate('in', `<div class="err">${/expired|invalid/i.test(why) || !why ? 'That link has expired or has already been used. Sign in, or press Forgot password? for a new link.' : esc(why)}</div>`); }
        if (params.has('contact')) return contactForm();
        return gate(params.has('signup') ? 'up' : 'in', gone ? '<div class="err">That sign-in has ended (the account may have been removed). Sign in again, or create a new account.</div>' : ''); }
      S.user = s.user; Theme.fromAccount(S.user);
      S.home = !CHAT_ON || ((!DEMO || params.has('help')) && !/Electron/.test(navigator.userAgent) && !params.has('chat'));
      const [still, lv, teams, tsReq] = await Promise.all([api.stillThere(), api.aal().catch(() => ({ currentLevel: 'aal1', nextLevel: 'aal1' })), api.teams(S.user.id).catch((e) => e),
        api.twoStepRequired().catch(() => true)]);
      if (!still) return start();
      S.aal = lv.currentLevel; S.tsOff = tsReq === false;
      if (!S.tsOff && lv.nextLevel === 'aal2' && lv.currentLevel !== 'aal2') {
        // easier two-step: this sign-in may already be unlocked (a reload), or this browser is trusted inside its window
        const st = await tsLoad();
        if (st && st.via) { S.grant = st.via; S.grantUntil = st.until; } else if (!(await TS.tryDevice())) return codeScreen();
      }
      if (params.get('next') === 'bookings' && !DEMO) { location.replace('bookings/'); return; }   // signed in from Riyeser Bookings: back there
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
      // S7: the link in "… asked to join" emails opens Join requests (two-step sign-in first)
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
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.ch && S.user) { api.markRead(S.ch.id, S.user.id); S.unread[S.ch.id] = 0; renderSide(); } });
  setInterval(async () => { if (S.team && isAdmin() && !document.hidden) { const n = await loadRequests().catch(() => S.requests); if (n.length !== S.requests.length) { S.requests = n; renderSide(); if (S.home && !S.view && $app.querySelector('.hmain')) drawHome(false); } } }, 60000);
  window.RiyeserTeam = { state: S, demo: DEMO, calls: Calls, companyInfo, peopleAccess, joinRequests, security, showHistory, getHelp, reportIssue, requestRefund, phonesPage, myPhonePage, settingsMenu,
    presence: Presence, theme: Theme, appearance, newChat, changePassword, setNav,
    // tests: the Management lock (tick moves its clock on, e.g. 16 minutes, to check it locks again)
    management: { get open() { return Mgmt.open(); }, lock: () => Mgmt.lock(), tick: (at) => Mgmt.tick(at), idle: Mgmt.idle } };
  api.onAuth((ev) => { if (ev === 'PASSWORD_RECOVERY') AUTH.recovery = true; });
  start();
})();
