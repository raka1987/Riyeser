// Riyeser Link Office: what an admin can do in it today, one line per action, each with the test that proves it.
// This is the safety net for moving phone administration into the Control centre's Communications (phase 4): every
// line must still pass after each step of the move. docs/control-centre/link-office-checklist.md is written from this
// list (node desktop/test/link-office-checklist.js > docs/control-centre/link-office-checklist.md), and
// link-office-checklist.test.js checks that every test named here really exists.
//   area, action (what the admin does), where (Link Office: its IPC name; website: the link_command kind), file, test
const L = 'link-office-checklist.test.js';   // tests added with this checklist
const CHECKLIST = [
  ['Extensions', 'People in Riyeser Link become extensions; branches become ring groups', 'link:sync', 'link-setup.test.js', 'Riyeser Link members become extensions and branches become ring groups'],
  ['Extensions', 'Sync now, then keep working from the saved copy with no internet', 'link:sync', 'link-setup.test.js', 'sync from Riyeser Link, then keep working from the saved copy with no internet'],
  ['Extensions', 'Add a person by hand: next free extension, never an emergency number, a strong password', 'link:addPerson', 'link-setup.test.js', 'people added by hand get the next free extension, never an emergency number, and a strong password'],
  ['Extensions', 'Remove a person added by hand (people from Riyeser Link are changed there)', 'link:removePerson', L, 'Link Office: a person added by hand can be removed; a person from Riyeser Link cannot'],
  ['Extensions', 'No two extensions the same (by hand, from Riyeser Link, ring groups, emergency numbers)', 'link:addPerson, link:sync', 'qa-link-office.test.js', 'QA-LO-02 extension duplicates: by hand, from Riyeser Link (people and ring groups), emergency numbers'],
  ['Extensions', 'Make a new password for an extension', 'link:resetPassword · website new_password', 'link-cloud.test.js', 'changes from the website: give a phone, add one by MAC, take it off, new password, Do not disturb'],
  ['Extensions', 'Passwords are sealed on the PC and never in the log', '(always)', 'qa-link-office.test.js', 'QA-LO-01 SIP passwords: sealed at rest, never in the log'],
  ['Extensions', 'Set up a phone by hand: Show the password, encrypted to the browser that asked', 'link:manual · website reveal_password', 'link-cloud.test.js', 'Show password: encrypted to the browser'],
  ['Extensions', 'Do not disturb: *78 / *79 on the phone', '(the phone)', 'link-sip.test.js', 'Do not disturb: *78 turns it on (callers hear busy), *79 turns it off'],
  ['Extensions', 'Do not disturb set by an admin', 'link:dnd · website set_dnd', 'link-cloud.test.js', 'changes from the website: give a phone, add one by MAC, take it off, new password, Do not disturb'],
  ['Desk phones', 'Zero-touch set-up for Yealink, Grandstream, Snom and Polycom; a phone nobody was given is refused', 'link:assign', 'link-setup.test.js', 'provisioning: an unassigned phone is refused (and shows as found); an assigned one gets its Yealink, Grandstre'],
  ['Desk phones', 'Phone settings only go to the office network', '(always)', 'link-setup.test.js', 'provisioning refuses addresses outside the office network'],
  ['Desk phones', 'Plug-and-play: a new phone finds its settings address by itself', '(the phone)', 'link-sip.test.js', 'desk-phone plug-and-play: SUBSCRIBE ua-profile gets 200 and a NOTIFY with the settings address'],
  ['Desk phones', 'Give a phone to someone, take it back, add one by MAC', 'link:assign, link:unassign · website assign_phone, unassign_phone, add_phone', 'link-cloud.test.js', 'changes from the website: give a phone, add one by MAC, take it off, new password, Do not disturb'],
  ['Desk phones', 'Name a phone, set its location and note; Replace a phone', 'link:label, link:replace · website name_phone', 'link-cloud.test.js', 'Desk phones list: name_phone (name, location, note), provisioned_at and calls_made in the heartbeat, and Repla'],
  ['Desk phones', 'Add several phones at once (pasted list or CSV), with a preview', 'link:bulkPreview, link:bulkAdd', 'link-bulk.test.js', 'Add several phones: given to people, new shared extensions, waiting under New; duplicates and bad rows skipped'],
  ['Desk phones', 'Give to…, Add as shared, Ignore / Bring back, Take back, Move location, Remove (one or many)', 'link:bulk, link:addShared, link:ignore, link:movePhone', 'link-bulk.test.js', 'Give to…, Add as shared, Ignore / Bring back, Take back, Move location, Remove: each with a summary and in t'],
  ['Desk phones', 'Restart a phone; Re-send its settings', 'link:restartPhone · website phone_action', 'link-bulk.test.js', 'Restart and Re-send settings ask each phone in its maker'],
  ['Desk phones', 'Find this phone (it rings for a few seconds)', 'link:findPhone · website phone_action', 'link-bulk.test.js', 'Find this phone: it rings for a few seconds as "Find this phone", then stops (or hangs up if someone answers)'],
  ['Desk phones', 'Many phones at once from the website', 'website bulk_phones', 'link-bulk.test.js', 'from the website: many phones at once, each phone'],
  ['Desk phones', 'A phone that keeps getting the password wrong is blocked', '(always)', 'link-sip.test.js', 'an address that keeps getting the password wrong is blocked'],
  ['Routing', 'Ring groups from Riyeser Link: only the chosen people and shared phones, how they ring, the fallback', 'link:openRingGroups (set on the website)', 'link-ringgroups.test.js', 'Riyeser Link ring groups: only the chosen people and shared phones, with how they ring and the fallback'],
  ['Routing', 'Ring everyone: the first to answer gets the call', '(calls)', 'link-sip.test.js', 'ring group: every phone rings, the first to answer gets the call, the others are cancelled'],
  ['Routing', 'Ring in order', '(calls)', 'link-ringgroups.test.js', 'ring in order: the first chosen rings, then the next after its seconds are up; Do not disturb is skipped'],
  ['Routing', 'Rotate', '(calls)', 'link-ringgroups.test.js', 'rotate: each call starts with the next person'],
  ['Routing', 'If nobody answers: on to another group or one person', '(calls)', 'link-ringgroups.test.js', 'if nobody answers: on to another group, or to one person; nobody chosen is a missed call'],
  ['Routing', 'A group rings only its members', '(calls)', 'qa-link-office.test.js', 'QA-LO-03 a ring group rings only its members (not other people, not the caller)'],
  ['Calls', 'A calls B: rings, answered, hang up, and it is in Recent calls', 'Recent calls', 'link-sip.test.js', 'A calls B: rings (180), answered (200), ACK reaches B, hang up (BYE), and it is in recent calls'],
  ['Calls', 'Busy, not connected and unknown numbers are told apart', '(calls)', 'link-sip.test.js', 'B busy gives 486; B not connected gives 480; an unknown number gives 404'],
  ['Calls', 'Hold and transfer pass through between phones', '(the phones)', 'link-sip.test.js', 'hold (re-INVITE) and transfer (REFER) pass through to the other phone'],
  ['Calls', 'Recent calls are kept for 90 days on the office PC, then dropped', 'Recent calls', L, 'Link Office: recent calls are kept for 90 days, newest first, then dropped'],
  ['Calls', 'A phone outside the office network cannot register (unless "Allow phones outside the office" is on)', 'link:allowPublic', 'link-sip.test.js', 'a REGISTER from outside the office network (a public address) is refused'],
  ['Sites and relay', 'A phone at one site calls a phone at another through the Riyeser relay', 'link:relay-host, link:relay-run', 'link-relay.test.js', 'a desk phone in Suva calls one in Nadi through the relay: rings, answers, sound both ways, hangs up'],
  ['Sites and relay', 'Relay down: calls inside the office still work', '(calls)', 'link-relay.test.js', 'relay down: calls in the office still work; other sites get a clear'],
  ['Sites and relay', 'Backup relay takes over and hands back', '(calls)', 'link-relay.test.js', 'failover: main relay stops'],
  ['Sites and relay', 'One business never reaches another through the relay; a removed site is cut off', 'website link_relay_revoke', 'link-relay.test.js', 'business isolation and revoking, end to end'],
  ['Sites and relay', 'Stop using this PC as the relay', 'link:relay-stop', 'link-relay-remove.test.js', 'Stop using this PC as the relay: the uninstall script Link Office runs, and what -Uninstall removes (in order)'],
  ['Sites and relay', 'Move the relay to a new PC', 'link:relay-host', 'link-relay-remove.test.js', 'moving the relay to a new PC: the new one starts with its own key and gets the cluster keys from Riyeser onlin'],
  ['Sites and relay', 'Relay checks and fixes, and the checks from the website; Advanced checks lock after 15 minutes', 'link:relay-checks, link:relay-fix, link:relay-admin-unlock · website relay_check', 'link-relay-remove.test.js', 'remote checks from the website, the one notification, and Advanced checks lock after 15 minutes'],
  ['Sites and relay', 'The relay test call', 'link:relay-run', 'link-relay-remove.test.js', 'the test call: a second of 1 kHz tone through the relay'],
  ['Server health', 'The right network adapter is picked, and the owner can choose another', 'link:adapter', 'link-setup.test.js', 'the right network adapter is picked, and the owner can choose another'],
  ['Server health', 'This PC gets a new address: phones stay registered and are asked to restart', '(by itself)', 'link-address.test.js', 'a new address while running: phones stay registered, SIP and settings use it, desk phones are asked to restart'],
  ['Server health', 'Windows firewall check and fix; fixed address check', 'link:firewall, link:fixedAddress, link:undoFixed', 'link-address.test.js', 'Windows: adapter details are read, the firewall rule opens 5353 for the name, and the fixed address checks the'],
  ['Server health', 'Sleep settings are read, never changed', 'link:recheck', 'link-setup.test.js', 'Windows: sleep settings are read (never changed) and the firewall rule is for this program only, office addres'],
  ['Server health', 'Self-test call: two test phones register, ring, answer and hang up; a phone gets its settings', '--self-test', L, 'Link Office: the self-test call passes (register, ring, answer, hang up, phone settings)'],
  ['Server health', 'Start with Windows; open the logs', 'link:startWithWindows, link:openLogs', L, 'Link Office: Start with Windows and Open logs are wired to Windows, and only to that'],
  ['Server health', 'The screen says what is wrong and recovers', 'link:status', 'link-ui-init.test.js', 'a backend that fails: the problem is said at the top with Try again, it keeps trying, and recovers'],
  ['Licence', 'Without Riyeser Link the phone system does not start, and says why', '(by itself)', 'link-setup.test.js', 'without Riyeser Link the phone system does not start, and says why'],
  ['Licence', 'The licence lapses mid-call: the call carries on', '(by itself)', 'link-setup.test.js', 'the licence lapses mid-call: the call carries on, new calls and phones are refused, then it pauses (nothing de'],
  ['Backup and move', 'Export and import the whole set-up (move to a new PC)', 'link:export, link:import', 'link-setup.test.js', 'settings export and import (to move to a new PC, or to Riyeser Link Cloud later) keep extensions, groups, phon'],
  ['Backup and move', 'Back up now and restore: Link Office\'s settings, phones and extensions are in its backup and in Central\'s', 'backup:now, backup:restore, backup:folder', L, 'Link Office: its settings, phones and extensions are in its own backup and in Central'],
  ['Website', 'The heartbeat: address, licence, counts, phones and extensions; never call details or passwords', '(by itself)', 'link-cloud.test.js', 'the heartbeat: address, licence, counts, phones and extensions, and never call details or passwords'],
  ['Website', 'No internet: the phones carry on and the change waits', '(by itself)', 'link-cloud.test.js', 'heartbeat and changes through Riyeser Link online; no internet: the phones carry on and it waits'],
  ['Website', 'Refused by Riyeser online (not the owner or admin, or not the PC that reports) says so plainly', '(by itself)', 'link-cloud.test.js', 'SEC-004: refused by Riyeser online (not the owner/admin, or not the PC that reports) says so plainly'],
  ['Website', 'Support access: an admin lets Riyeser help for an hour; it ends by itself; support never sees a password', 'website link_support_allow / link_support_end', '../../website/team/test/rules-test.sql', 'link_support_allow'],
];
module.exports = { CHECKLIST };
if (require.main === module) {
  const areas = [...new Set(CHECKLIST.map((x) => x[0]))];
  const esc = (s) => String(s).replace(/\|/g, '\\|');
  console.log(`# Riyeser Link Office: capability checklist\n\nWritten from \`desktop/test/link-office-checklist.js\` (do not edit by hand: change that file and run it again).\nOne line per admin action that exists in Riyeser Link Office today, with the automated test that proves it. ${CHECKLIST.length} lines.\n\nThis is the safety net for phase 4 (Communications takes over Link Office): after each step of the move, every test\nhere must still pass, and each action must be marked "also in Communications" before the Link Office window is retired.\nTests marked **new** were added with this checklist; the others already existed.\n\nRun them: \`cd desktop && npm test\` (the database line: \`website/team/test/README.md\`).\n\nNot in Link Office today, so not on the list: outside lines and phone numbers, voicemail, queues with waiting,\nan automatic menu, business hours, call recording, reports beyond Recent calls, a standby server.\n`);
  for (const a of areas) { console.log(`## ${a}\n\n| What the admin does | Where today | Test file | Test |\n|---|---|---|---|`);
    for (const [, what, where, file, t] of CHECKLIST.filter((x) => x[0] === a)) console.log(`| ${esc(what)} | ${esc(where)} | \`${file.replace('../../', '')}\`${file === L ? ' **new**' : ''} | ${esc(t)}${t.length >= 100 ? '…' : ''} |`);
    console.log(''); }
}
