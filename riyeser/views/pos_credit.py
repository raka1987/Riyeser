"""Riyeser POS 2.12.0: store credit, and returns without a receipt.

Store credit: a refund (or a return without a receipt) can be paid back as a store credit voucher instead of cash or
card. The voucher has a code and a barcode, prints on the receipt printer, and is spent at the till like cash: in
part or all at once, on any later sale. Until it's spent the shop owes it: the Store Credit Owed account (a liability)
always holds the total of every voucher's balance.

How it posts (every journal balances):
  refund to store credit       Dr income, GST (as any refund)      Cr Store Credit Owed
  spent at the till            the sale is paid like cash (so the invoice is paid and the payment is recorded),
                               then Dr Store Credit Owed  Cr the till's cash account, same day: cash nets to nothing,
                               and the till's expected cash (Z-report) leaves it out, as it isn't cash.

A return without a receipt has no sale to refund against: the manager checks the item and its price, and the return
is recorded in pos_returns. It reverses the income and GST like a refund, puts stock back on the shelf (at its
average cost) unless it's faulty, and pays back in cash or as store credit. A manager always approves it.
"""
import json
import secrets
from datetime import date

from flask import render_template, request, jsonify, g, abort, redirect, url_for

from ..biz_time import today_iso as _biz_today
from ..db import get_db, linked, round_cents, audit, write_txn
from ..ledger import post_entry, stock_in, tax_code, tax_word, PostingError
from .. import perms
from . import opt_int
from .pos import bp, self_approves, self_approval, use_approval, open_shift, _extras_account, pos_config, _tills, \
    approval_ctx, valid_till

CODE_CHARS = "ACDEFGHJKLMNPQRTUVWXY3479"     # no 0/O, 1/I/L, 2/Z, 5/S, 6/G, 8/B: easy to read out and type
RETURN_METHODS = {"cash": "Cash", "credit": "Store credit"}


def credit_account(db):
    return _extras_account(db, "pos_store_credit", "2-1650", "Store Credit Owed", "liability", "N-T")


def new_code(db):
    while True:
        code = "SC-" + "".join(secrets.choice(CODE_CHARS) for _ in range(8))
        if not db.execute("SELECT 1 FROM pos_vouchers WHERE code=?", (code,)).fetchone():
            return code


def clean_code(raw):
    c = "".join(str(raw or "").split()).upper()
    if c.startswith("SC") and not c.startswith("SC-"):
        c = "SC-" + c[2:]
    return c


def issue_voucher(db, amount, refund_id=None, return_id=None, contact_id=None, note=None):
    """A new store credit voucher for amount (the caller has already credited Store Credit Owed)."""
    if amount <= 0:
        raise PostingError("Store credit must be more than nothing.")
    code = new_code(db)
    vid = db.execute("INSERT INTO pos_vouchers (code, amount, balance, refund_id, return_id, contact_id, note,"
                     " created_by) VALUES (?,?,?,?,?,?,?,?)",
                     (code, amount, amount, refund_id, return_id, contact_id, note, g.user["id"])).lastrowid
    audit(db, "pos_store_credit_issued", f"{code} {amount / 100:.2f}")
    return dict(id=vid, code=code, amount=amount)


def find_voucher(db, code):
    return db.execute("SELECT * FROM pos_vouchers WHERE code=?", (clean_code(code),)).fetchone()


# ------------------------------------------------------------ spending store credit at the till
def credit_tenders(db, raw, total):
    """The store credit tenders in a sale's tenders, checked against each voucher's balance now. Returns
    (credits [{method: 'credit', voucher, amount}], the other tenders)."""
    credits, others, seen = [], [], set()
    for t in raw or []:
        if isinstance(t, dict) and t.get("method") == "credit":
            v = find_voucher(db, t.get("code"))
            if not v:
                raise PostingError(f"No store credit has the code {clean_code(t.get('code'))}.")
            if v["id"] in seen:
                raise PostingError(f"Store credit {v['code']} is on this sale twice.")
            seen.add(v["id"])
            amt = int(t.get("amount") or 0)
            if amt <= 0:
                raise PostingError("Choose how much store credit to use.")
            if amt > v["balance"]:
                raise PostingError(f"Store credit {v['code']} has only {v['balance'] / 100:,.2f} left.")
            credits.append(dict(method="credit", voucher=v, amount=amt, tendered=amt, change=0, txn_id=None))
        else:
            others.append(t)
    if sum(c["amount"] for c in credits) > total:
        raise PostingError("The store credit is more than the sale total: use less of it.")
    return credits, others


def spend_credit(db, sid, t, today, number):
    """After the sale's payment is recorded (as cash): move that amount out of the till's cash and off what the
    shop owes, and take it off the voucher."""
    v = t["voucher"]
    eid = post_entry(db, today, f"Store credit {v['code']} used on {number}", "pos_credit",
                     [dict(account_id=credit_account(db), debit=t["amount"], memo=f"Store credit {v['code']}"),
                      dict(account_id=linked(db, "pos_cash"), credit=t["amount"], memo="Paid by store credit")],
                     reference=number)
    cur = db.execute("UPDATE pos_vouchers SET balance=balance-? WHERE id=? AND balance>=?",
                     (t["amount"], v["id"], t["amount"]))
    if cur.rowcount != 1:
        raise PostingError(f"Store credit {v['code']} has just been used. Check its balance and try again.")
    db.execute("INSERT INTO pos_voucher_uses (voucher_id, sale_id, amount, entry_id) VALUES (?,?,?,?)",
               (v["id"], sid, t["amount"], eid))
    return eid


@bp.route("/credit")
def credit_lookup():
    """A store credit voucher typed or scanned at the till: its balance."""
    db = get_db()
    v = find_voucher(db, request.args.get("code"))
    if not v:
        return jsonify(ok=False, error=f"No store credit has the code {clean_code(request.args.get('code'))}."), 404
    if v["balance"] <= 0:
        return jsonify(ok=False, error=f"Store credit {v['code']} has all been used."), 400
    return jsonify(ok=True, id=v["id"], code=v["code"], balance=v["balance"], amount=v["amount"])


@bp.route("/credit/<int:vid>")
def credit_slip(vid):
    """The store credit voucher on receipt paper (80 mm), with its barcode: the customer keeps it."""
    db = get_db()
    v = db.execute("SELECT v.*, u.full_name, u.username FROM pos_vouchers v LEFT JOIN users u ON u.id=v.created_by"
                   " WHERE v.id=?", (vid,)).fetchone() or abort(404)
    from .pos_hardware import receipt_ctx
    ctx = receipt_ctx(db, opt_int(request.args.get("till")), preview=bool(request.args.get("view")))
    return render_template("pos/credit_slip.html", v=v, back=request.args.get("back") or "", **ctx)


@bp.route("/credits")
def credits_list():
    """Every store credit voucher: what each is worth now, and the total the shop owes (managers)."""
    if not self_approves():
        return redirect(url_for("pos.register"))
    db = get_db()
    show = request.args.get("show") or "open"
    rows = db.execute("SELECT v.*, u.full_name, u.username, c.name cname,"
                      " (SELECT MAX(created_at) FROM pos_voucher_uses x WHERE x.voucher_id=v.id) last_used"
                      " FROM pos_vouchers v LEFT JOIN users u ON u.id=v.created_by"
                      " LEFT JOIN contacts c ON c.id=v.contact_id"
                      + (" WHERE v.balance>0" if show == "open" else "") + " ORDER BY v.id DESC LIMIT 500").fetchall()
    owed = db.execute("SELECT COALESCE(SUM(balance),0) FROM pos_vouchers").fetchone()[0]
    return render_template("pos/credits.html", rows=rows, owed=owed, show=show)


# ------------------------------------------------------------ returns without a receipt
def _return_lines(db, raw):
    """[{item_id, qty, each}] -> priced lines with income and tax worked out, each price no more than it sells for."""
    out = []
    for r in raw if isinstance(raw, list) else []:
        iid, qty = opt_int((r or {}).get("item_id")), float((r or {}).get("qty") or 0)
        if not iid or qty <= 0:
            continue
        if qty > 999:
            raise PostingError("That's a lot to return without a receipt. Check the quantity.")
        item = db.execute("SELECT * FROM items WHERE id=? AND is_sold=1", (iid,)).fetchone()
        if not item:
            raise PostingError("That product isn't sold here.")
        tc = tax_code(db, item["sale_tax_code_id"])
        rate = (tc["rate"] if tc else 0) or 0
        full = round_cents(item["sell_price"] * (1 + rate / 100.0))     # what it sells for now, including tax
        each = int((r or {}).get("each") if (r or {}).get("each") is not None else full)
        if each <= 0 or each > full:
            raise PostingError(f"{item['name']}: the price paid back can't be more than it sells for "
                               f"({full / 100:,.2f}).")
        gross = round_cents(each * qty)
        tax = round_cents(gross * rate / (100.0 + rate)) if rate else 0
        out.append(dict(item=item, item_id=iid, name=item["name"], qty=qty, each=each, gross=gross, net=gross - tax,
                        tax=tax, tax_code_id=item["sale_tax_code_id"], faulty=bool((r or {}).get("faulty"))))
    if not out:
        raise PostingError("Add what the customer is bringing back.")
    return out


@bp.route("/return", methods=["POST"])
def return_no_receipt():
    """A return without a receipt: always a manager's decision. Pays back in cash or as store credit."""
    db = get_db()
    d = request.get_json(silent=True) or {}
    method = d.get("method") if d.get("method") in RETURN_METHODS else None
    try:
        write_txn(db)
        if not method:
            raise PostingError("Choose cash or store credit.")
        lines = _return_lines(db, d.get("lines"))
        total, tax = sum(l["gross"] for l in lines), sum(l["tax"] for l in lines)
        if d.get("preview"):
            return jsonify(ok=True, amount=total)
        till = valid_till(db, d.get("till_id"))
        reason = str(d.get("reason") or "").strip()[:120]
        if self_approves():
            from .pos import clean_reason
            reason = clean_reason(reason, "the return")
            appr = self_approval(db, "return", "noreceipt", total, reason)
        else:
            a = use_approval(db, d.get("approval_id"), "return", "noreceipt", min_amount=total)
            appr, reason = a["id"], a["reason"]
        today = _biz_today(db)
        jl = []
        for l in lines:
            item = l["item"]
            jl.append(dict(account_id=item["income_account_id"] or linked(db, "default_income"), debit=l["net"],
                           tax_code_id=l["tax_code_id"], memo=f"Return (no receipt) {l['name']}"))
            if l["tax"]:
                tc = tax_code(db, l["tax_code_id"])
                jl.append(dict(account_id=(tc["collected_account_id"] if tc else None) or linked(db, "gst_collected"),
                               debit=l["tax"], memo=f"{tax_word(db)} refund"))
        pay_to = linked(db, "pos_cash") if method == "cash" else credit_account(db)
        jl.append(dict(account_id=pay_to, credit=total,
                       memo="Return without a receipt" + (" (store credit)" if method == "credit" else "")))
        eid = post_entry(db, today, "POS return without a receipt", "pos_return", jl, reference="No receipt")
        from ..locations import till_location
        loc = till_location(db, till)
        for l in lines:
            item = l["item"]
            if not item["is_inventoried"] or l["faulty"]:
                continue   # faulty: never back on the shelf (with no sale, there's no cost of it to take back)
            cost = item["avg_cost"] or item["buy_price"] or 0
            stock_in(db, item["id"], l["qty"], cost, today, "pos_return", eid, "Return without a receipt",
                     location_id=loc)
            amt = round_cents(cost * l["qty"])
            if amt:
                for acct, dr, cr in ((item["asset_account_id"] or linked(db, "inventory"), amt, 0),
                                     (item["expense_account_id"] or linked(db, "cogs"), 0, amt)):
                    db.execute("INSERT INTO journal_lines (entry_id, account_id, debit, credit, memo) VALUES"
                               " (?,?,?,?,?)", (eid, acct, dr, cr, f"Returned to stock {item['sku']}"))
        shift = open_shift(db, till) if till else None
        stored = [dict(item_id=l["item_id"], name=l["name"], qty=l["qty"], each=l["each"], gross=l["gross"],
                       net=l["net"], tax=l["tax"], faulty=l["faulty"]) for l in lines]
        rid = db.execute("INSERT INTO pos_returns (entry_id, method, amount, tax, lines, reason, user_id, approval_id,"
                         " till_id, shift_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
                         (eid, method, total, tax, json.dumps(stored), reason, g.user["id"], appr, till,
                          shift["id"] if shift else None)).lastrowid
        from ..biz_time import restamp
        restamp(db, "pos_returns", rid)
        voucher = None
        if method == "credit":
            voucher = issue_voucher(db, total, return_id=rid, note="Return without a receipt")
            db.execute("UPDATE pos_returns SET voucher_id=? WHERE id=?", (voucher["id"], rid))
        audit(db, "pos_return_no_receipt", f"{total / 100:.2f} {method}: {reason}")
        from .. import multishop
        multishop.on_refund(db, rid, "return")
        db.commit()
    except (PostingError, ValueError, TypeError) as e:
        db.rollback()
        return jsonify(ok=False, error=str(e)), 400
    drawer = None
    if method == "cash":
        from .pos_drawer import open_drawer
        drawer = open_drawer(db, till, "refund", f"return {rid}")
    return jsonify(ok=True, return_id=rid, amount=total, voucher=voucher,
                   voucher_url=url_for("pos.credit_slip", vid=voucher["id"]) if voucher else None,
                   drawer_opened=bool(drawer and drawer["opened"]), drawer_error=drawer["error"] if drawer else None)


@bp.route("/return/items")
def return_items():
    """What can be returned without a receipt: the products sold here, with today's price (for the till's list)."""
    db = get_db()
    out = []
    for i in db.execute("SELECT i.id, i.name, i.sku, i.barcodes, i.sell_price, i.is_inventoried, t.rate FROM items i"
                        " LEFT JOIN tax_codes t ON t.id=i.sale_tax_code_id WHERE i.is_sold=1 AND i.active=1"
                        " AND COALESCE(i.has_variants,0)=0 ORDER BY i.name"):
        out.append(dict(id=i["id"], name=i["name"], sku=i["sku"] or "", stocked=bool(i["is_inventoried"]),
                        barcodes=[b.strip().lower() for b in (i["barcodes"] or "").split(",")
                                  if b.strip()],
                        price=round_cents(i["sell_price"] * (1 + (i["rate"] or 0) / 100.0))))
    return jsonify(items=out)


# ------------------------------------------------------------ what the till's end-of-day figures need
def returns_for(db, where, args):
    """Returns without a receipt matching a WHERE on pos_returns r."""
    return db.execute(f"SELECT r.* FROM pos_returns r WHERE {where} ORDER BY r.id", args).fetchall()
