# The server functions the Control centre calls (phase 1)

Nothing new on the server in phase 1: `website/team/team-chat.sql` is unchanged. Every function below exists today.
"Who" is who the database lets through; it checks every call again, whatever the screen shows
(`is_member`, `is_admin` = owner or admin **with two-step sign-in**, `is_owner`, `billing_is_owner`).

Central calls them from `desktop/src/central/admin.js` (`business()` to read, `act()` to change) with the unlocked
person's own session; the workspace id always comes from this PC's `company.json`, never from the window. The web
portal calls the same functions through `team.js` (`api.*`).

## Reads

| Shown in | Function or table | Who | Central | Web |
|---|---|---|---|---|
| Settings → Organisation, menu heading | `workspaces` (name, company_code, legal_name, tax_number, address, phone, email, country, require_approval) | members | yes | yes (`api.teams`) |
| People | `members` (user_id, display_name, role, job_role, extension, joined_at) | members | yes | yes (`api.people`) |
| People → Join requests | `join_requests` (pending) | owner/admin | yes | yes (`api.pendingRequests`) |
| People, Settings → Branches | `branches` + `branch_members` | members | yes | yes (`api.branches`) |
| Devices → PCs; Applications "On N PCs" | `devices` (id, user_id, device_name, platform, app_version, linked_at, last_seen, programs, programs_at, retired_at) | owner/admin (or your own PC) | yes | yes (`api.devicesFull`, new in `team.js`; same table) |
| Applications → Your plan | `company_licence(ws)` | members | yes | yes (`api.licence`) |
| Communications | `link_status(ws)` (office PCs, extensions, desk phones, counts) | members | yes | yes (`api.linkStatus`) |
| Communications → Ring groups | `ring_groups_list(ws)` | members | yes | yes (`api.ringGroups`) |
| Communications, Settings → Branches & relay | `link_relay_status(ws)` | members | yes | yes (`api.linkRelayStatus`) |
| Security → Audit log, Overview → Recent activity | `audit_log` (newest 200) | owner/admin, read only; nobody can write, edit or delete | yes | yes (`api.history`) |
| Monitoring → Your requests | `my_tickets()` | the person; owner/admin for the business's | yes | yes (`api.myTickets`) |
| Billing | `my_billing(ws)` | the owner only | yes (asked only when the unlocked person is the owner) | yes (`api.myBilling`) |
| Billing | Edge Function `paypal/status` | signed in | yes (owner only) | yes |
| Security → Sign-in rules; Needs you | `two_step_policy_get(ws)`, `two_step_alerts(ws)` (easier two-step, 5 Dec 2026) | members / owner-admin | yes | yes |

## Changes

| Action | Function | Who | Central (`admin:act`) | Web |
|---|---|---|---|---|
| Job role, admin tick, branches | `set_access(ws, person, job_role, make_admin, branch_ids)` | owner/admin; only the owner makes or unmakes an admin; the owner can't be demoted | `setAccess` | `api.setAccess` |
| Remove a person | `delete from members` (row rule) | owner/admin | `removePerson` | `api.removePerson` |
| Approve or decline a join request | `decide_join(request, approve, job_role, make_admin, branch_ids)` | owner/admin | `decideJoin` | `api.decideJoin` |
| Remove a PC | `delete from devices` (row rule `dv_unlink`) | owner/admin, or your own PC | `removePc` | `api.unlinkDevice` |
| Price of a plan | `billing_quote(ws, mods, people, billing_period, users, tills, buy_now)` | the owner | `billingQuote` | `api.billingQuote` |
| Pay with PayPal (also Buy now) | Edge Function `paypal/subscribe` → PayPal's approval page | the owner | `paypalSubscribe` (opens only a `https://www.paypal.com/` or sandbox address) | `api.paypalSubscribe` |
| Cancel the subscription | Edge Function `paypal/cancel` | the owner | `paypalCancel` | `api.paypalCancel` |
| Sign-in rules (Security → Sign-in rules) | `two_step_policy_set(ws, admins_required, code_window_hours, email_codes, why)` | the owner, with a real app code (aal2), a reason; written to `audit_log` | `twoStepPolicySave` | `api.tsPolicySet` |
| "Seen" on an emailed-code sign-in | `two_step_alert_seen(ws, alert)` | owner/admin | `twoStepSeen` | `api.tsAlertSeen` |
| Report an issue | `support_report(ws, payload)` (scrubbed on the PC and again in the database) | members | existing `support:prepare` / `support:send` | `api.reportIssue` |

Reused on the web through the existing tools (unchanged): `update_company`, `create_branch`, `new_branch_code`,
`set_extension`, `ring_group_save`, `ring_group_delete`, `ring_groups_confirm`, `link_command`, `link_support_allow`,
`link_support_end`, `link_relay_*`, `billing_start` (bank transfer), `billing_cancel_invoice`, `request_refund`,
the Connections functions, and Supabase's own two-step sign-in.

## Wanted by the design but not available without a database change (not built; reported)

| Wanted | Why it can't be done today | Smallest change (phase 2) |
|---|---|---|
| Who has two-step sign-in on, person by person (staff) | Owners and admins without it are listed now (`two_step_policy_get` → `without`); staff aren't | Extend `without` to every member if the owner wants "Everyone must use it" |
| Call history for the whole business, calls chart | Recent calls stay on the office PC (`phone-calls.json`, 90 days); the heartbeat deliberately carries no call details | Decide retention first (plan question), then a table the office PC reports to |
| Backup status and updates waiting for every PC | Each PC only reports its programs and versions (`report_programs`) | Add them to the daily check-in |
| Install, update, back up, lock a PC from here; bulk actions | No command queue for PCs | A queue like `link_office_commands` |
| Organisation rules, groups, departments, privileges, access requests, limits, end dates | No tables | Phases 2 and 3 |
| Refused attempts and old/new values on every audit entry; export | `audit_log` holds actor, action, details, time | Phase 2 |
