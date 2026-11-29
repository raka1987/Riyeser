"""Laybys (items put aside with a deposit and paid off over time) and sales charged to a customer's account.
Shared by every program: the money held is "Customer Deposits" in the books, and a completed layby or an account
sale is an ordinary invoice.

In the books:
  * A deposit or a later payment: the money comes in (till cash / card) and Customer Deposits (a liability) goes
    up. No sale and no tax yet: the goods haven't been handed over.
  * Completing: the sale is made now (income, tax, stock, cost) as an invoice, paid by the deposits held
    (Customer Deposits comes down) and whatever is paid on the day.
  * Cancelling: the deposits are paid back, less a cancellation fee if the business keeps one (income, with tax).

The prices are fixed when the layby is made (promotions on that day included). Stock stays on hand until the
layby is completed: the goods are put aside on the shelf, not sold yet.
"""
import json
from datetime import date, timedelta

from .db import audit, linked, round_cents, write_txn
from . import retail

DEFAULTS = dict(min_deposit_pct=20, weeks=8, cancel_fee_pct=0, cancel_fee_min=0)
PAY_METHODS = {"cash": "Cash", "card": "Card / EFTPOS"}


class LaybyError(ValueError):
    pass


def conf(db):
    c = retail.settings(db, "layby", DEFAULTS)
    for k, low, high in (("min_deposit_pct", 0, 100), ("weeks", 1, 104), ("cancel_fee_pct", 0, 100),
                         ("cancel_fee_min", 0, 10 ** 9)):
        try:
            c[k] = min(max(int(c[k]), low), high)
        except (TypeError, ValueError):
            c[k] = DEFAULTS[k]
    return c


def deposits_account(db):
    return retail.special_account(db, "layby_deposits", "2-1500", "Customer Deposits", "liability")


def fee_account(db):
    return retail.special_account(db, "layby_fees", "4-4200", "Layby Cancellation Fees", "income", taxed=True)


def line_total(l):
    return round_cents(float(l["qty"]) * l["unit_price"] * (1 - (l.get("discount_pct") or 0) / 100.0))


def lines_of(lb):
    try:
        return json.loads(lb["lines"]) or []
    except (ValueError, TypeError):
        return []


def balance(lb):
    return lb["total"] - lb["paid"]


def min_deposit(c, total):
    return -(-total * c["min_deposit_pct"] // 100)        # rounded up to the cent


def cancel_fee(c, lb):
    """What the settings say to keep when a layby is cancelled (never more than was paid)."""
    fee = max(round_cents(lb["total"] * c["cancel_fee_pct"] / 100.0), c["cancel_fee_min"] if c["cancel_fee_pct"] or
              c["cancel_fee_min"] else 0)
    return min(fee, lb["paid"])


def _next_number(db):
    write_txn(db)
    n = (db.execute("SELECT COALESCE(MAX(id),0) FROM laybys").fetchone()[0] or 0) + 1
    while db.execute("SELECT 1 FROM laybys WHERE number=?", (f"LB{n:05d}",)).fetchone():
        n += 1
    return f"LB{n:05d}"


def _money_in(db, lb, kind, method, amount, on, user_id, till_id, shift_id):
    """Take money for a layby: into the till's cash or card account, owed back as Customer Deposits."""
    from .ledger import post_entry
    if method not in PAY_METHODS:
        raise LaybyError("Choose cash or card.")
    if amount <= 0:
        raise LaybyError("Enter the amount paid.")
    eid = post_entry(db, on, f"Layby {lb['number']} {'deposit' if kind == 'deposit' else 'payment'}", "layby",
                     [dict(account_id=linked(db, "pos_" + method), debit=amount, memo=PAY_METHODS[method]),
                      dict(account_id=deposits_account(db), credit=amount, memo=lb["number"])],
                     source_id=lb["id"], reference=lb["number"], contact_id=lb["contact_id"])
    db.execute("INSERT INTO layby_payments (layby_id, kind, method, amount, entry_id, till_id, shift_id, user_id)"
               " VALUES (?,?,?,?,?,?,?,?)", (lb["id"], kind, method, amount, eid, till_id, shift_id, user_id))
    db.execute("UPDATE laybys SET paid=paid+? WHERE id=?", (amount, lb["id"]))
    return eid


def create(db, contact_id, lines, deposit, method, due, user_id, till_id=None, shift_id=None, location_id=None,
           note=None, allow_small=False):
    """lines: priced sale lines (views/pos.build_sale_lines, promotions applied). Returns the layby id."""
    write_txn(db)
    c = conf(db)
    who = db.execute("SELECT * FROM contacts WHERE id=? AND kind='customer'", (contact_id or 0,)).fetchone()
    if not who:
        raise LaybyError("Choose the customer first: a layby is kept under their name.")
    if not lines:
        raise LaybyError("Add at least one item.")
    if any(l.get("gift") for l in lines):
        raise LaybyError("A gift card can't go on layby. Sell it on its own.")
    keep = [dict(item_id=l["item_id"], qty=l["qty"], unit_price=l["unit_price"], discount_pct=l.get("discount_pct") or 0,
                 tax_code_id=l.get("tax_code_id"), description=l["description"], options=l.get("options"))
            for l in lines]
    total = sum(line_total(l) for l in keep)
    if total <= 0:
        raise LaybyError("A layby needs a total above zero.")
    low = min_deposit(c, total)
    if deposit < low and not allow_small:
        raise LaybyError(f"The deposit must be at least {c['min_deposit_pct']}% ({low / 100:.2f}).")
    if deposit >= total:
        raise LaybyError("That pays for everything: sell it as a normal sale instead.")
    today = date.today().isoformat()
    due = due or (date.today() + timedelta(weeks=c["weeks"])).isoformat()
    date.fromisoformat(due)
    lid = db.execute("INSERT INTO laybys (number, contact_id, lines, total, due_date, note, location_id, till_id,"
                     " user_id) VALUES (?,?,?,?,?,?,?,?,?)",
                     (_next_number(db), contact_id, json.dumps(keep), total, due, (note or "")[:200] or None,
                      location_id, till_id, user_id)).lastrowid
    lb = db.execute("SELECT * FROM laybys WHERE id=?", (lid,)).fetchone()
    if deposit > 0:
        _money_in(db, lb, "deposit", method, deposit, today, user_id, till_id, shift_id)
    audit(db, "layby_new", f"{lb['number']} {who['name']} {total / 100:.2f}, deposit {deposit / 100:.2f}")
    return lid


def pay(db, lid, amount, method, user_id, till_id=None, shift_id=None):
    write_txn(db)
    lb = db.execute("SELECT * FROM laybys WHERE id=?", (lid,)).fetchone()
    if not lb or lb["status"] != "open":
        raise LaybyError("That layby isn't open.")
    if amount >= balance(lb):
        raise LaybyError(f"Only {balance(lb) / 100:.2f} is left: use “Pay the rest and hand over” to finish it.")
    _money_in(db, lb, "payment", method, amount, date.today().isoformat(), user_id, till_id, shift_id)
    audit(db, "layby_payment", f"{lb['number']} {amount / 100:.2f} {method}")
    return db.execute("SELECT * FROM laybys WHERE id=?", (lid,)).fetchone()


def cancel(db, lid, fee, refund_method, user_id, reason=None, till_id=None, shift_id=None):
    """Cancel an open layby: pay back what was paid less the fee kept. Returns (refund amount, store credit card
    or None)."""
    from .ledger import post_entry, tax_code, tax_word
    write_txn(db)
    lb = db.execute("SELECT * FROM laybys WHERE id=?", (lid,)).fetchone()
    if not lb or lb["status"] != "open":
        raise LaybyError("That layby isn't open.")
    paid = lb["paid"]
    if fee < 0 or fee > paid:
        raise LaybyError(f"The fee kept can't be more than what was paid ({paid / 100:.2f}).")
    refund = paid - fee
    today = date.today().isoformat()
    card = None
    if paid:
        jl = [dict(account_id=deposits_account(db), debit=paid, memo=f"Layby {lb['number']} cancelled")]
        if fee:
            acct = fee_account(db)
            tc = db.execute("SELECT * FROM tax_codes WHERE id=(SELECT tax_code_id FROM accounts WHERE id=?)",
                            (acct,)).fetchone()
            registered = db.execute("SELECT gst_registered FROM company WHERE id=1").fetchone()[0]
            rate = (tc["rate"] or 0) if tc and registered else 0
            tax = round_cents(fee * rate / (100.0 + rate)) if rate else 0
            jl.append(dict(account_id=acct, credit=fee - tax, tax_code_id=tc["id"] if tc else None,
                           memo="Layby cancellation fee"))
            if tax:
                jl.append(dict(account_id=(tax_code(db, tc["id"])["collected_account_id"] if tc else None)
                               or linked(db, "gst_collected"), credit=tax, memo=f"{tax_word(db)} on the fee"))
        if refund:
            if refund_method == "credit":
                from . import store_credit as SC
                if not retail.on(db, "gift_cards"):
                    raise LaybyError("Store credit is turned off in POS setup.")
                jl.append(dict(account_id=SC.account(db), credit=refund, memo="Refund to store credit"))
            elif refund_method in PAY_METHODS:
                jl.append(dict(account_id=linked(db, "pos_" + refund_method), credit=refund,
                               memo=f"Refund by {PAY_METHODS[refund_method].lower()}"))
            else:
                raise LaybyError("Choose how the money is paid back.")
        eid = post_entry(db, today, f"Layby {lb['number']} cancelled", "layby", jl, source_id=lid,
                         reference=lb["number"], contact_id=lb["contact_id"])
        if refund and refund_method == "credit":
            card = SC.give_credit(db, lb["contact_id"], refund, f"Layby {lb['number']} cancelled", eid)
        if fee:
            db.execute("INSERT INTO layby_payments (layby_id, kind, method, amount, entry_id, till_id, shift_id,"
                       " user_id) VALUES (?,?,?,?,?,?,?,?)", (lid, "fee", "fee", fee, eid, till_id, shift_id, user_id))
        if refund:
            db.execute("INSERT INTO layby_payments (layby_id, kind, method, amount, entry_id, till_id, shift_id,"
                       " user_id) VALUES (?,?,?,?,?,?,?,?)",
                       (lid, "refund", refund_method, refund, eid, till_id, shift_id, user_id))
    db.execute("UPDATE laybys SET status='cancelled', cancel_fee=?, closed_at=datetime('now','localtime'), note=TRIM("
               "COALESCE(note,'') || ?) WHERE id=?", (fee, f" Cancelled: {reason}" if reason else "", lid))
    audit(db, "layby_cancelled", f"{lb['number']} refunded {refund / 100:.2f}, kept {fee / 100:.2f}")
    return refund, card


def mark_completed(db, lid, sale_id, doc_id):
    paid = db.execute("SELECT paid FROM laybys WHERE id=?", (lid,)).fetchone()["paid"]
    if paid:
        db.execute("INSERT INTO layby_payments (layby_id, kind, method, amount) VALUES (?,?,?,?)",
                   (lid, "applied", "deposit", paid))
    db.execute("UPDATE laybys SET status='completed', sale_id=?, document_id=?, closed_at=datetime('now','localtime')"
               " WHERE id=?", (sale_id, doc_id, lid))


def shift_money(db, shift_id):
    """Layby money through one till shift: dict(cash=net cash into the drawer, card=net by card, taken, refunded)."""
    out = dict(cash=0, card=0, taken=0, refunded=0, fees=0)
    for r in db.execute("SELECT kind, method, COALESCE(SUM(amount),0) a FROM layby_payments WHERE shift_id=?"
                        " GROUP BY kind, method", (shift_id,)):
        if r["kind"] in ("deposit", "payment"):
            out["taken"] += r["a"]
            if r["method"] in out:
                out[r["method"]] += r["a"]
        elif r["kind"] == "refund":
            out["refunded"] += r["a"]
            if r["method"] in ("cash", "card"):
                out[r["method"]] -= r["a"]
        elif r["kind"] == "fee":
            out["fees"] += r["a"]
    return out


def summary(db):
    """Open laybys and what is held: dict(open=[rows], held, owing, ledger, overdue)."""
    from .ledger import account_balance
    today = date.today().isoformat()
    rows = db.execute("SELECT l.*, c.name customer, c.phone FROM laybys l JOIN contacts c ON c.id=l.contact_id"
                      " WHERE l.status='open' ORDER BY l.due_date, l.id").fetchall()
    acct = db.execute("SELECT account_id FROM linked_accounts WHERE key='layby_deposits'").fetchone()
    return dict(open=rows, held=sum(r["paid"] for r in rows), owing=sum(balance(r) for r in rows),
                ledger=-account_balance(db, acct[0]) if acct else 0,
                overdue=sum(1 for r in rows if r["due_date"] and r["due_date"] < today), today=today)


# ------------------------------------------------------------ sales charged to a customer's account
def account_info(db, contact_id):
    """An account customer's position: dict(ok, owing, limit, room, terms) (room None = no limit)."""
    who = db.execute("SELECT * FROM contacts WHERE id=? AND kind='customer'", (contact_id or 0,)).fetchone()
    if not who:
        return None
    owing = db.execute("SELECT COALESCE(SUM(total-amount_paid),0) FROM documents WHERE contact_id=? AND side='sale'"
                       " AND status='open' AND entry_id IS NOT NULL OR (contact_id=? AND side='sale' AND"
                       " kind='payment_credit' AND status='open')", (contact_id, contact_id)).fetchone()[0]
    limit = who["credit_limit"] or 0
    return dict(id=who["id"], name=who["name"], ok=bool(who["account_customer"]), owing=owing, limit=limit,
                room=(limit - owing) if limit else None, terms=who["terms_days"] if who["terms_days"] is not None else 30)


def charge(db, contact_id, amount, doc_id):
    """Leave amount (cents) of an invoice on the customer's account: nothing is paid now, and it falls due on
    their terms. Raises when they aren't an account customer or it would pass their credit limit."""
    info = account_info(db, contact_id)
    if not info or not info["ok"]:
        raise LaybyError("Only an account customer can charge to their account. Set that under Account customers.")
    doc = db.execute("SELECT total, amount_paid FROM documents WHERE id=?", (doc_id,)).fetchone()
    owing_before = info["owing"] - (doc["total"] - doc["amount_paid"])   # what they owed before this invoice
    if info["limit"] and owing_before + amount > info["limit"]:
        raise LaybyError(f"That would take {info['name']} over their credit limit of {info['limit'] / 100:,.2f} "
                         f"(they owe {owing_before / 100:,.2f}).")
    due = (date.today() + timedelta(days=info["terms"] or 0)).isoformat()
    db.execute("UPDATE documents SET due_date=? WHERE id=?", (due, doc_id))
    audit(db, "account_sale", f"{info['name']} {amount / 100:.2f} due {due}")
    return due


def take_account_payment(db, contact_id, amount, method, user_id, till_id=None, shift_id=None):
    """An account customer pays some of what they owe at the till: the oldest invoices are paid first. Returns
    (payment id, [(invoice number, cents)])."""
    from .ledger import record_payment
    if method not in PAY_METHODS:
        raise LaybyError("Choose cash or card.")
    if amount <= 0:
        raise LaybyError("Enter the amount paid.")
    write_txn(db)
    docs = db.execute("SELECT * FROM documents WHERE contact_id=? AND side='sale' AND status='open' AND"
                      " COALESCE(kind,'invoice')='invoice' AND entry_id IS NOT NULL ORDER BY due_date, date, id",
                      (contact_id,)).fetchall()
    left, allocs = amount, []
    for d in docs:
        take = min(left, d["total"] - d["amount_paid"])
        if take > 0:
            allocs.append((d["id"], take, d["number"]))
            left -= take
    if left:
        raise LaybyError(f"That is more than their open invoices ({(amount - left) / 100:,.2f}). Enter that or less.")
    pid = record_payment(db, "in", contact_id, linked(db, "pos_" + method), date.today().isoformat(),
                         [(i, a) for i, a, _n in allocs], reference="POS account payment",
                         memo=f"Paid on account ({PAY_METHODS[method]})")
    db.execute("INSERT INTO pos_till_moves (till_id, shift_id, kind, method, amount, payment_id, contact_id, user_id)"
               " VALUES (?,?,?,?,?,?,?,?)", (till_id, shift_id, "account_payment", method, amount, pid, contact_id,
                                             user_id))
    return pid, [(n, a) for _i, a, n in allocs]


def till_moves(db, shift_id):
    """Money through one till shift that wasn't a sale: dict(cash, card, rows) (+ in, - out)."""
    rows = db.execute("SELECT m.*, c.name contact FROM pos_till_moves m LEFT JOIN contacts c ON c.id=m.contact_id"
                      " WHERE m.shift_id=? ORDER BY m.id", (shift_id,)).fetchall()
    return dict(cash=sum(r["amount"] for r in rows if r["method"] == "cash"),
                card=sum(r["amount"] for r in rows if r["method"] == "card"), rows=rows)
