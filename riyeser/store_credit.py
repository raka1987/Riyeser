"""Gift cards and store credit (shared by Riyeser POS, Invoices and Accounting).

A gift card is money the business owes until it is spent, so it is a liability, not a sale:

  * Selling or topping up a card: the money comes in (cash, card...) and "Gift Cards & Store Credit" goes up.
    No income, and by default no tax: the tax is charged when the card is spent on something.
  * Paying with a card: the liability comes down against the invoice (a payment like any other).
  * A refund to store credit: the sale is reversed and the liability goes up instead of money going out.

Tax varies by country. The setting "tax" is "redeem" (the default: no tax when the card is sold, tax on what is
bought with it) or "sale" (tax is charged when the card is sold, as some countries ask for vouchers; paying with
the card then takes that tax back off, so it is never charged twice).

Money is whole cents. A card's balance only changes through _move(), which keeps every change in gift_card_txns.
"""
import secrets
from datetime import date

from .db import audit, write_txn
from . import retail

DEFAULTS = dict(tax="redeem", expiry_months=0, print_code=True)
KINDS = {"gift": "Gift card", "credit": "Store credit"}


class CardError(ValueError):
    pass


def conf(db):
    c = retail.settings(db, "gift", DEFAULTS)
    if c["tax"] not in ("redeem", "sale"):
        c["tax"] = "redeem"
    try:
        c["expiry_months"] = min(max(int(c["expiry_months"] or 0), 0), 120)
    except (TypeError, ValueError):
        c["expiry_months"] = 0
    c["print_code"] = bool(c["print_code"])
    return c


def account(db):
    return retail.special_account(db, "gift_cards", "2-1650", "Gift Cards & Store Credit", "liability")


def clean(code):
    return "".join(ch for ch in str(code or "").upper() if ch.isalnum())[:32]


def pretty(code):
    """1234 5678 90: easier to read out and to type."""
    return " ".join(code[i:i + 4] for i in range(0, len(code), 4))


def mask(code):
    return "•••• " + code[-4:] if len(code) > 4 else code


def new_code(db):
    while True:
        code = "".join(secrets.choice("0123456789") for _ in range(12))
        if code[0] != "0" and not db.execute("SELECT 1 FROM gift_cards WHERE code=?", (code,)).fetchone():
            return code


def find(db, code):
    code = clean(code)
    return db.execute("SELECT * FROM gift_cards WHERE code=?", (code,)).fetchone() if code else None


def expired(card, today=None):
    return bool(card["expires"]) and card["expires"] < (today or date.today().isoformat())


def state(card):
    if not card["active"]:
        return "off"
    if expired(card):
        return "expired"
    return "empty" if card["balance"] <= 0 else "ok"


STATE_WORDS = {"ok": "Ready to use", "empty": "Nothing left", "expired": "Expired", "off": "Turned off"}


def as_json(db, card):
    who = db.execute("SELECT name FROM contacts WHERE id=?", (card["contact_id"],)).fetchone() \
        if card["contact_id"] else None
    return dict(id=card["id"], code=card["code"], pretty=pretty(card["code"]), mask=mask(card["code"]),
                kind=card["kind"], kind_name=KINDS.get(card["kind"], "Gift card"), balance=card["balance"],
                expires=card["expires"], state=state(card), state_text=STATE_WORDS[state(card)],
                customer=who["name"] if who else None)


def usable(card):
    """Raises with a plain message when this card can't be spent."""
    if not card:
        raise CardError("No gift card or store credit has that code. Check it and try again.")
    st = state(card)
    if st == "off":
        raise CardError("That card has been turned off. Ask a manager.")
    if st == "expired":
        raise CardError(f"That card expired on {card['expires']}.")
    if st == "empty":
        raise CardError("That card has nothing left on it.")
    return card


def _move(db, card, kind, amount, **refs):
    """Change a card's balance by amount (cents, + or -) and keep the change. Never below zero."""
    write_txn(db)
    card = db.execute("SELECT * FROM gift_cards WHERE id=?", (card["id"],)).fetchone()
    new = card["balance"] + amount
    if new < 0:
        raise CardError(f"Card {mask(card['code'])} only has {card['balance'] / 100:.2f} left.")
    db.execute("UPDATE gift_cards SET balance=? WHERE id=?", (new, card["id"]))
    from flask import g
    user = g.get("user") if g else None
    db.execute("INSERT INTO gift_card_txns (card_id, kind, amount, balance_after, document_id, line_id, payment_id,"
               " entry_id, user_id, note) VALUES (?,?,?,?,?,?,?,?,?,?)",
               (card["id"], kind, amount, new, refs.get("document_id"), refs.get("line_id"), refs.get("payment_id"),
                refs.get("entry_id"), user["id"] if user else None, refs.get("note")))
    return new


def _expiry(db):
    months = conf(db)["expiry_months"]
    if not months:
        return None
    t = date.today()
    y, m = divmod(t.month - 1 + months, 12)
    y, m = t.year + y, m + 1
    last = [31, 29 if y % 4 == 0 and (y % 100 or y % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    return date(y, m, min(t.day, last)).isoformat()


# ------------------------------------------------------------ selling and topping up (a line on a sale)
def sale_line(db, spec):
    """The invoice line that sells or tops up a gift card. spec: {amount (cents), code (typed or scanned; empty =
    make one)}. The card itself is made by after_sale(), once the invoice is saved."""
    try:
        amount = int(spec.get("amount") or 0)
    except (TypeError, ValueError, AttributeError):
        raise CardError("Enter the gift card's amount.")
    if amount <= 0:
        raise CardError("Enter the gift card's amount.")
    if amount > 1000000_00:
        raise CardError("That is too much for one gift card.")
    code = clean(spec.get("code"))
    if code and len(code) < 4:
        raise CardError("A gift card code needs at least 4 letters or numbers.")
    card = find(db, code) if code else None
    if card and card["kind"] != "gift":
        raise CardError("That code is a store credit, not a gift card. Use a new code.")
    if card and not card["active"]:
        raise CardError("That card has been turned off. Ask a manager.")
    c = conf(db)
    tax_code = None
    if card:
        tax_code = card["tax_code_id"]
    elif c["tax"] == "sale":
        from .countries import tax_code_id
        tax_code = tax_code_id(db, "standard")
    code = code or new_code(db)
    return dict(item_id=None, qty=1, unit_price=amount, discount_pct=0, tax_code_id=tax_code, account_id=account(db),
                description=f"Gift card {mask(code)}" + (" top-up" if card else ""), no_promo=True,
                gift=dict(code=code, amount=amount, card_id=card["id"] if card else None))


def after_sale(db, doc_id, lines, contact_id=None):
    """Make (or top up) the cards sold on this invoice. lines: what was given to save_document, in order."""
    ids = [r["id"] for r in db.execute("SELECT id FROM document_lines WHERE document_id=? ORDER BY id", (doc_id,))]
    out = []
    for n, l in enumerate(lines):
        gift = l.get("gift")
        if not gift:
            continue
        card = db.execute("SELECT * FROM gift_cards WHERE id=?", (gift["card_id"],)).fetchone() \
            if gift.get("card_id") else find(db, gift["code"])
        kind = "topup"
        if not card:
            from flask import g
            user = g.get("user") if g else None
            rate = 0
            if l.get("tax_code_id"):
                rate = db.execute("SELECT rate FROM tax_codes WHERE id=?", (l["tax_code_id"],)).fetchone()["rate"] or 0
            cid = db.execute("INSERT INTO gift_cards (code, kind, contact_id, tax_rate, tax_code_id, expires,"
                             " created_by) VALUES (?,?,?,?,?,?,?)",
                             (gift["code"], "gift", contact_id, rate, l.get("tax_code_id"), _expiry(db),
                              user["id"] if user else None)).lastrowid
            card = db.execute("SELECT * FROM gift_cards WHERE id=?", (cid,)).fetchone()
            kind = "issue"
        _move(db, card, kind, gift["amount"], document_id=doc_id, line_id=ids[n] if n < len(ids) else None)
        audit(db, "gift_card_" + kind, f"{mask(card['code'])} {gift['amount'] / 100:.2f}")
        out.append(card["id"])
    return out


def undo_sale(db, doc_id):
    """The sale that sold (or topped up) these cards was voided: the money comes back off the cards."""
    for t in db.execute("SELECT * FROM gift_card_txns WHERE document_id=? AND kind IN ('issue','topup')",
                        (doc_id,)).fetchall():
        card = db.execute("SELECT * FROM gift_cards WHERE id=?", (t["card_id"],)).fetchone()
        if card["balance"] < t["amount"]:
            raise CardError(f"Gift card {mask(card['code'])} from this sale has already been used, so the sale can't "
                            "be voided.")
        _move(db, card, "unissue", -t["amount"], document_id=doc_id, note="Sale voided")


def line_sold(db, line_id):
    """The card change a sale line made (when that line sold or topped up a gift card), else None."""
    return db.execute("SELECT * FROM gift_card_txns WHERE line_id=? AND kind IN ('issue','topup')",
                      (line_id,)).fetchone()


def refund_line(db, line_id, amount):
    """A gift card line is refunded: that much comes off the card (it must still be on it)."""
    t = line_sold(db, line_id)
    if not t:
        return
    card = db.execute("SELECT * FROM gift_cards WHERE id=?", (t["card_id"],)).fetchone()
    if card["balance"] < amount:
        raise CardError(f"Gift card {mask(card['code'])} has already been used, so it can't be refunded in full.")
    _move(db, card, "unissue", -amount, line_id=line_id, note="Refunded")


# ------------------------------------------------------------ paying with a card
def redeem(db, code, amount, doc_id, contact_id, on, reference="Gift card"):
    """Pay amount (cents) of an invoice from a card. Returns (payment id, card)."""
    from .ledger import record_payment, PostingError
    card = usable(find(db, code))
    if amount <= 0:
        raise CardError("Enter how much to take from the card.")
    if amount > card["balance"]:
        raise CardError(f"Card {mask(card['code'])} has {card['balance'] / 100:.2f} left: take that much or less.")
    acct = account(db)
    debits = [dict(account_id=acct, debit=amount, memo=f"{KINDS.get(card['kind'])} {mask(card['code'])}")]
    rate = card["tax_rate"] or 0
    if rate:   # "tax at sale": the tax charged when the card was sold comes back off, so it isn't charged twice
        tax = round(amount * rate / (100.0 + rate))
        tc = db.execute("SELECT * FROM tax_codes WHERE id=?", (card["tax_code_id"],)).fetchone()
        from .db import linked
        from .ledger import tax_word
        debits = [dict(account_id=acct, debit=amount - tax, tax_code_id=card["tax_code_id"],
                       memo=f"{KINDS.get(card['kind'])} {mask(card['code'])}"),
                  dict(account_id=(tc["collected_account_id"] if tc else None) or linked(db, "gst_collected"),
                       debit=tax, memo=f"{tax_word(db)} already charged on the gift card")]
    try:
        pid = record_payment(db, "in", contact_id, acct, on, [(doc_id, amount)], reference=reference,
                             memo=f"Paid by {KINDS.get(card['kind']).lower()} {mask(card['code'])}", debits=debits)
    except PostingError as e:
        raise CardError(str(e))
    _move(db, card, "redeem", -amount, document_id=doc_id, payment_id=pid)
    audit(db, "gift_card_redeem", f"{mask(card['code'])} {amount / 100:.2f}")
    return pid, db.execute("SELECT * FROM gift_cards WHERE id=?", (card["id"],)).fetchone()


def undo_payment(db, payment_id):
    """A payment made with a card was voided: the money goes back on the card."""
    for t in db.execute("SELECT * FROM gift_card_txns WHERE payment_id=? AND kind='redeem'", (payment_id,)).fetchall():
        if db.execute("SELECT 1 FROM gift_card_txns WHERE payment_id=? AND kind='unredeem'", (payment_id,)).fetchone():
            continue
        card = db.execute("SELECT * FROM gift_cards WHERE id=?", (t["card_id"],)).fetchone()
        _move(db, card, "unredeem", -t["amount"], payment_id=payment_id, note="Payment voided")


def paid_with(db, payment_id):
    return db.execute("SELECT 1 FROM gift_card_txns WHERE payment_id=? AND kind='redeem'", (payment_id,)).fetchone() \
        is not None


# ------------------------------------------------------------ store credit (a refund kept for next time)
def give_credit(db, contact_id, amount, note=None, entry_id=None):
    """Store credit for a refund. A known customer keeps one store credit that grows; anyone else gets a new code
    to bring back. The ledger line (the liability going up) is posted by whoever calls this."""
    if amount <= 0:
        raise CardError("Enter the store credit amount.")
    card = None
    if contact_id:
        card = db.execute("SELECT * FROM gift_cards WHERE kind='credit' AND contact_id=? AND active=1 AND"
                          " (expires IS NULL OR expires>=?) ORDER BY id LIMIT 1",
                          (contact_id, date.today().isoformat())).fetchone()
    if not card:
        from flask import g
        user = g.get("user") if g else None
        cid = db.execute("INSERT INTO gift_cards (code, kind, contact_id, expires, created_by) VALUES (?,?,?,?,?)",
                         (new_code(db), "credit", contact_id, _expiry(db), user["id"] if user else None)).lastrowid
        card = db.execute("SELECT * FROM gift_cards WHERE id=?", (cid,)).fetchone()
    _move(db, card, "refund", amount, entry_id=entry_id, note=note)
    audit(db, "store_credit", f"{mask(card['code'])} {amount / 100:.2f}")
    return db.execute("SELECT * FROM gift_cards WHERE id=?", (card["id"],)).fetchone()


def write_off(db, card_id, on):
    """An expired or turned-off card's balance stops being owed: it becomes other income ("breakage")."""
    from .ledger import post_entry
    card = db.execute("SELECT * FROM gift_cards WHERE id=?", (card_id,)).fetchone()
    if not card or card["balance"] <= 0:
        raise CardError("That card has nothing left to write off.")
    if state(card) not in ("expired", "off"):
        raise CardError("Only an expired or turned-off card can be written off.")
    amount = card["balance"]
    rate = card["tax_rate"] or 0
    tax = round(amount * rate / (100.0 + rate)) if rate else 0   # "tax at sale": the liability holds the net
    income = retail.special_account(db, "gift_breakage", "4-4100", "Gift Cards Not Used", "income")
    eid = post_entry(db, on, f"Gift card {mask(card['code'])} written off", "gift_writeoff",
                     [dict(account_id=account(db), debit=amount - tax), dict(account_id=income, credit=amount - tax)])
    db.execute("UPDATE journal_entries SET source_id=? WHERE id=?", (card_id, eid))
    _move(db, card, "writeoff", -amount, entry_id=eid, note="Written off")
    audit(db, "gift_card_writeoff", f"{mask(card['code'])} {amount / 100:.2f}")
    return amount


# ------------------------------------------------------------ what is outstanding (the report)
def outstanding(db):
    """dict(cards=[rows], total=face value still owed, ledger=what the liability account says, tax_inside=the tax
    held inside "tax at sale" cards). total - tax_inside == ledger when the books are right."""
    from .ledger import account_balance
    cards = db.execute("SELECT c.*, k.name customer, (SELECT MAX(created_at) FROM gift_card_txns t WHERE"
                       " t.card_id=c.id) last_used FROM gift_cards c LEFT JOIN contacts k ON k.id=c.contact_id"
                       " ORDER BY c.balance=0, c.id DESC").fetchall()
    total = sum(c["balance"] for c in cards)
    tax_inside = sum(round(c["balance"] * c["tax_rate"] / (100.0 + c["tax_rate"])) for c in cards if c["tax_rate"])
    row = db.execute("SELECT account_id FROM linked_accounts WHERE key='gift_cards'").fetchone()
    ledger = -account_balance(db, row[0]) if row else 0
    return dict(cards=cards, total=total, ledger=ledger, tax_inside=tax_inside,
                count=sum(1 for c in cards if c["balance"] > 0))


def receipt_notes(db, doc_id):
    """Lines for the receipt: a card sold (its code, when codes are printed) or used (what is left on it)."""
    out = []
    show = conf(db)["print_code"]
    for t in db.execute("SELECT t.*, c.code, c.kind ckind, c.expires FROM gift_card_txns t JOIN gift_cards c ON"
                        " c.id=t.card_id WHERE t.document_id=? AND t.kind IN ('issue','topup','redeem') ORDER BY t.id",
                        (doc_id,)):
        name = KINDS.get(t["ckind"], "Gift card")
        if t["kind"] == "redeem":
            out.append((f"{name} {mask(t['code'])} balance left", t["balance_after"]))
        else:
            out.append((f"{name} code: {pretty(t['code']) if show else mask(t['code'])}", None))
            out.append((f"{name} balance" + (f" (use by {t['expires']})" if t["expires"] else ""), t["balance_after"]))
    return out
