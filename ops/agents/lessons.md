# Riyeser agents: lessons

Every problem an agent fixed: what it was, why it happened, the fix, and what to check first next time. Newest last.

## 2026-12-03 Link Chat: a link holding an invoice number broke
- Problem: a message with a link like https://…/pay?ref=INV-1047 showed a broken link going to the wrong address.
- Cause: `fmt()` in website/team/team.js made the `<a>` tag first, then wrapped INV-/Q-/PO- numbers in chip spans, inside the link too.
- Fix: split the message at links; chips and @names are marked only in the text between links. Test: team/test/message-links-test.js.
- Next time: when text is turned into HTML in several replace() steps, check that a later step can't rewrite HTML an earlier one made.
