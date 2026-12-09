# Riyeser roadmap

Riyeser is the business. This code base ships two Windows programs, **Riyeser Invoices** and **Riyeser POS**. Each
signs in to riyeser.com by itself.

| Phase | Module | Status |
|---|---|---|
| 1 | **Riyeser Invoices** (its own app): invoices, quotes, customers, payments | Done |
| 2 | **Riyeser POS**: full-screen Retail and Restaurant modes, categories, parked sales, tables, kitchen dockets, cash or card, receipts, end-of-day totals, back office | Done |
| Final | **Riyeser AI Assistant**: in-app help and first-line support | Planned (see below) |

## Final phase: Riyeser AI Assistant

**Goal:** fewer support calls. Users ask questions in plain English inside any Riyeser module and get an answer or have the task done for them. Only problems it can't solve go to a person.

**What it should do**
- **How do I…?** Explain any screen or feature from the Riyeser help guides. Examples: "How do I void an invoice?" and "Why is my bank reconciliation out?"
- **Look at my data.** With the user's permission, read their company file to answer questions such as "Who owes me money?", "What's low in stock?" or "Why doesn't my BAS match?"
- **Do it for me.** Prepare a draft invoice, stock adjustment or report, then ask the user to confirm before anything is posted.
- **Troubleshoot.** Check for common problems: an unbalanced period, a missing tax code, a locked period, or stock going negative.
- **Hand over to a person.** When it can't help, create a support ticket with a summary of the problem, the steps already tried, the version and diagnostics. Nobody has to explain it twice.

**How it would be built**
- One shared "Ask Riyeser" panel in every module. It uses the Claude API through a small Riyeser service, so the API key is never stored on customers' computers.
- The help guides, these READMEs and the error messages form its knowledge base.
- Tools it can call: read-only reports and queries first. Any action that changes records always needs the user to confirm, and is written to the audit trail.
- Privacy: customer data is sent only when the user switches on "let the assistant see my data". Each company can turn this off.
- It needs the internet. Every module keeps working offline without it.

**Groundwork (done in Accounting v1.1.0):**
- A Help page with a section for every area, linked from each screen.
- Unexpected errors are recorded and shown as a friendly page.
- Support Diagnostics gives a downloadable health check: books balance, stock vs ledger, recent errors, and no personal data.

Other modules should follow the same pattern.
