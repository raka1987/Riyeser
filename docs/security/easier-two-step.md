# Easier two-step sign-in (5 Dec 2026)

The owner found two-step sign-in "quite a process sometimes". These are the options now built. Riyeser's server checks
every one of them (`website/team/team-chat.sql`, section "Easier two-step"); the screens only show them.

## What people see

| Option | Where | What it does |
|---|---|---|
| **Trust this PC/browser for 30 days** | Every place that asks for a code: signing in to Link Chat, unlocking Management, unlocking Riyeser Central's Control centre | On that PC or browser, no code is asked again until the business's *code window* has passed since the last code typed there. The trust itself ends after 30 days. Not offered when the business chose "Every time". |
| **Backup codes** | Shown once when two-step sign-in is turned on; *Make new codes* in Settings → Sign-in and security | 10 one-time codes (`xxxxx-xxxxx`), to print, download or copy. "Use a backup code" on any code screen. Says how many are left. |
| **Email me a code** | "Can't use your app? Email me a code" on any code screen | 6 numbers, sent straight away, for 10 minutes. Only shown once email sending is switched on (below) and the business allows it. |
| **Sign-in rules** (owner) | Link Chat → Management → Security → Sign-in rules; Riyeser Central → Control centre → Security → Sign-in rules | *Two-step sign-in for owners and admins*: Required (recommended) / Optional (with a plain warning). *How often a trusted PC or browser asks for a code*: every time / 8 hours (default) / 1 day / 7 days. *Allow email codes*: on (default) / off. Only the owner, only with a fresh code from their app, and every change needs a reason; it goes in the audit log with before and after. |
| **Sign-in and security** (everyone) | Link Chat → Settings → Sign-in and security | Methods (app, backup codes left, email code), how this sign-in was unlocked, trusted devices with **Remove** / **Remove all**, recent activity, *Turn off two-step sign-in* (only when no business needs it for the person's role), *Change password*, and plain help. |
| **Needs you** (owners and admins) | Control centre → Overview and Security | "Alex signed in with an emailed code · check it was them", with **Seen**. Also emailed to the other owners and admins, and written to the audit log. |

## What still needs a real code from the app

Riyeser HQ (staff), cancelling billing, refunds, giving someone owner level, and changing the sign-in rules. A trusted
device or an emailed code is never enough for these (`mfa_strict()`). A backup code also counts for *getting back in*:
turning two-step off and making new backup codes (`two_step_recovery_ok()`).

## What the owner must set up: email sending at once (optional)

Today email goes through the HQ jobs' outbox every 10 minutes (`.github/workflows/hq-jobs.yml` on `main`, through
`info@riyeser.com` over SMTP or Resend). That is too slow for a sign-in code, so the email option stays **hidden** until
these steps are done. Everything else above works without them.

1. **Update the database** (as usual): *Actions → Update the Riyeser Link database* with the branch that has this work.
2. **Merge the function** to `main`: branch `feat/easier-two-step-email-function` adds `supabase/functions/two-step-email`
   and the workflow *Deploy two-step email function*.
3. **A sender** (GitHub → Settings → Secrets and variables → Actions). The same secrets the HQ jobs use, so if those
   already send email, nothing new is needed:
   - Resend: `RESEND_API_KEY` and `EMAIL_FROM` (an address on riyeser.com that Resend has verified), **or**
   - the mailbox: `SMTP_USER` = `info@riyeser.com` and `SMTP_PASSWORD` = its (application) password; optional variables
     `SMTP_HOST` (default `mail.privateemail.com`) and `SMTP_PORT` (default `465`).
   - `SUPABASE_ACCESS_TOKEN` (already there for the other functions).
4. **Deploy**: *Actions → Deploy two-step email function → Run workflow* (leave "Switch email codes on" unticked). It
   tests the function, copies the sender's secrets to the function, deploys it and checks it answers.
5. **Try it**: sign in on a test account with two-step on, choose *Email me a code*, and check the email arrives within
   a minute (and not in junk).
6. **Switch it on**: run the workflow again with **Switch email codes on** ticked (needs the `TEAM_DB_URL` secret), or
   run this once in Supabase → SQL Editor:

   ```sql
   insert into public.hq_settings (key, value) values ('two_step.email', 'on')
     on conflict (key) do update set value = 'on';
   ```

   To switch it off again: the same with `'off'`. Businesses can also turn email codes off for themselves (Sign-in rules).

Supabase's own email one-time codes were looked at and not used: they sign in a **new** session as a first step (no
password needed), so with them the mailbox alone would get in; they come from Supabase's own mail service, which
allows only a few emails an hour unless custom SMTP is set up in Supabase's dashboard; and the "magic link" email
template would also need changing. The function above sends only after the password, from Riyeser's own address.

## Safety notes

- Trusted devices: the PC or browser keeps a random 256-bit key (Central encrypts it with Windows' own protection);
  Riyeser keeps only its SHA-256, the person, a label, 30 days and when a code was last typed there. It works only for
  that person, only after their password, and only inside the window. Remove (by the person) ends it at once, including
  any sign-in it unlocked. HQ's "Reset two-step sign-in" also clears trusted devices and backup codes.
- An unlock is tied to one sign-in (the session in Supabase's token) and ends at the window's end (trusted device) or
  after 12 hours (backup or emailed code). Turning two-step off ends every unlock.
- Backup codes are stored as bcrypt hashes; each works once. 5 wrong backup or emailed codes in 15 minutes and the
  person waits.
- Emailed codes: only after the password (a magic-link sign-in can't ask for one), only if every business the person is
  in allows them, never in the 7 days after a password reset or email change (so whoever controls the mailbox can't
  reset the password and then use an emailed code), one a minute and three an hour, 5 tries, 10 minutes, the same
  sign-in that asked. The other owners and admins are told every time.
- "Optional for admins": an admin without two-step manages with just their password. Once they turn it on, it is always
  needed for them. Billing and the rules still need the owner's app code.
- If someone removes their authenticator app through Supabase directly (not Riyeser), "Required" still holds: they lose
  their admin powers until they turn it on again.

## Passkeys (future option)

The supabase-js in this project (`website/team/vendor/supabase-2.119.2.js`) already has WebAuthn (passkey) factors:
`auth.mfa.webauthn.register()` / `.authenticate()` and `factorType: 'webauthn'`. They would also need WebAuthn MFA
switched on in the Supabase project's Auth settings (a newer Supabase feature; check it's out of beta first), the
`two_step_*` functions taught that a passkey counts like the app, and Riyeser Central (which signs in over plain REST,
not supabase-js) its own passkey step. Then Windows Hello, a phone or a security key could replace typing codes. Not built.

## Tests

- Database: `website/team/test/two-step-test.sql` (with every other `test/*.sql`, as the update workflow runs them).
- Function: `deno test supabase/functions/two-step-email` (branch `feat/easier-two-step-email-function`).
- Central: `desktop/test/two-step.test.js` (in `npm test`); the Control centre: `desktop/test/control-centre*.test.js`,
  `desktop/test/ui/control-centre-ui.js`.
- Website: `website/team/test/two-step-ui-test.js` (the demo and a pretend Supabase; screenshots), `mfa-test.js`,
  `control-centre-test.js`.
