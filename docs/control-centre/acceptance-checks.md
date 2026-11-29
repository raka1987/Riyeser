# The ten acceptance checks, as tests

From `plan-v2.md` section 2. "Tested" means an automated test runs today and passes. "Pending" means the test is
written as a named `todo` in `desktop/test/control-centre.test.js`, so it shows in every test run until its phase
builds it. A pending test never counts as a pass.

| # | Check | Status | Where |
|---|---|---|---|
| 1 | A request for another business's data is refused | **Tested** for everything that exists | Database: `website/team/test/security-test.sql` (another business, and someone in no business, call every function with business A's ids and get nothing) and `rules-test.sql`. Central: `control-centre.test.js` "acceptance 1" and "changes: only the listed ones…" (the business id never comes from the window; ids that are not ids are never sent; another business's owner can't unlock this PC) |
| 2 | Turning a program off for a person refuses every action in it | Pending (phase 3) | `control-centre.test.js` "acceptance 2" |
| 3 | Branch scope is enforced | Pending (phase 3) | "acceptance 3" |
| 4 | An IT admin cannot give themselves payroll access; refused and logged | Pending (phase 3) | "acceptance 4". Today's part is tested in `rules-test.sql`: only the owner can make or unmake an admin |
| 5 | A grant past its end date stops working by itself | Pending (phase 3) | "acceptance 5". The same idea is tested today for support's phone access (`link_support_access` ends by itself) |
| 6 | An approval over the person's limit is refused on the server | Pending (phase 3) | "acceptance 6" |
| 7 | A sensitive grant with one approver does not take effect; nobody approves twice | Pending (phase 3) | "acceptance 7". The pattern is tested today for HQ refunds in `rules-test.sql` |
| 8 | Every change is in the audit log with old and new values; the log cannot be edited | **Partly tested** | Cannot be edited or deleted: `rules-test.sql` ("deleted history", "edited history" are refused) and `control-centre.test.js` "acceptance 8 (phase 1 part)" (shown as it is, no controls, Central never writes it). Old and new values on every change, refused attempts: pending (phase 2), "acceptance 8 (rest)" |
| 9 | After the phone move every extension, ring group and desk phone still works | Pending (phase 4) | The safety net is ready: `link-office-checklist.md`, 55 lines, each with a passing test |
| 10 | The same jobs work on a phone and on a PC | **Tested** for phase 1 | `control-centre.test.js` "acceptance 10 (phase 1 part)" (one set of pages; bottom bar Home, People, Link, More), `website/team/test/control-centre-test.js` (every section at 1366, 1280 and 390 wide: no sideways scroll, nothing cut off, keyboard) |

Run: `cd desktop && npm test` · the database: see `website/team/test/README.md` · the portal:
`node website/team/test/control-centre-test.js` with the site served on port 8090.
