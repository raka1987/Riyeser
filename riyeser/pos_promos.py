"""Riyeser POS promotions: a percentage or an amount off, or a fixed price, for a product, a category or the whole
sale, with optional dates, days and times, and an optional code the cashier types at the till. A promotion can also
need a quantity (owner, 7 Dec 2026, from the Aronium comparison):

  * "When they buy at least N": once N of them are on the sale, the promotion counts for all of them
    (3 or more coffees: $2.00 off each).
  * "Buy N, get M free" (or M at X% off): every N+M of them, the M cheapest are free or cheaper (buy 2 get 1 free,
    buy 1 get the 2nd half price). Mixed items of a category: the cheapest in each set comes off first.
  * Either can have a limit per sale (at most so many sets, or so many items).

The rules, kept simple (the till's script in templates/pos/front.html works them out the same way, and the server's
answer here is the one that counts):

  * Each item on the sale gets its one best promotion (the one that takes the most off). Promotions don't stack on
    an item, and a discount the cashier typed on the item is kept when it is bigger.
  * "Amount off" a product or a category comes off each one sold. "Amount off the whole sale" comes off the sale's
    total once (the biggest such promotion), after the items' own promotions, shared across the items.
  * A promotion with a code only counts when that code was typed at the till.
  * A quantity promotion takes the items it uses as a group. It wins over the items' own best promotions only when
    it takes more off them all together; items it doesn't use keep their own. Each quantity promotion counts once
    per sale, and two never share an item.

Money is whole cents throughout. A promotion is stored on the invoice as each line's discount, so stock, tax and
every report stay right; pos_sale_promos remembers which promotion took how much, for the receipt.
"""
import json
from datetime import datetime

from .db import round_cents

KINDS = {"percent": "Percentage off", "amount": "Amount off", "fixed": "Fixed price"}
QTY_MODES = {"": "Any quantity", "all": "When they buy at least", "next": "Buy some, get some"}
SCOPES = {"sale": "The whole sale", "category": "A category", "item": "One product",
          "list": "Chosen categories and products"}
# A promotion's targets (owner, 8 Dec 2026: "select a category then the items, and add more"): any number of
# categories ("category", its name: a main category covers its sub-categories) and products ("item", its id: a product
# with variants covers all of them), kept in pos_promo_targets. Promotions made before then have one target in their
# category or item_id column, which reads the same way.
DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def days_of(p):
    try:
        v = json.loads(p["days"]) if p["days"] else []
    except (ValueError, TypeError):
        v = []
    return sorted({int(x) for x in v if str(x).isdigit() and 0 <= int(x) <= 6})


def legacy_targets(p):
    """The one target of a promotion made before pos_promo_targets (its category or item_id column)."""
    if p["scope"] == "category" and p["category"]:
        return [dict(k="category", v=p["category"])]
    if p["scope"] == "item" and p["item_id"]:
        return [dict(k="item", v=p["item_id"])]
    return []


def targets_of(db, ids=None):
    """{promotion id: [{k: "category"|"item", v: name or item id}]} from pos_promo_targets."""
    out = {}
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pos_promo_targets'").fetchone():
        return out
    q, args = "SELECT promo_id, kind, value FROM pos_promo_targets", []
    if ids is not None:
        ids = list(ids)
        if not ids:
            return out
        q += " WHERE promo_id IN (%s)" % ",".join("?" * len(ids))
        args = ids
    for r in db.execute(q + " ORDER BY id", args):
        v = int(r["value"]) if r["kind"] == "item" and str(r["value"]).isdigit() else r["value"]
        out.setdefault(r["promo_id"], []).append(dict(k=r["kind"], v=v))
    return out


def save_targets(db, pid, targets):
    """Replace a promotion's targets. targets: [(kind, value)]."""
    db.execute("DELETE FROM pos_promo_targets WHERE promo_id=?", (pid,))
    db.executemany("INSERT INTO pos_promo_targets (promo_id, kind, value) VALUES (?,?,?)",
                   [(pid, k, str(v)) for k, v in targets])


def as_json(p, targets=None):
    """A promotion as the till's script needs it. targets: its rows in pos_promo_targets (None or empty: the one in
    its category or item_id column, as before)."""
    if p["scope"] == "sale":
        tg = []
    else:
        tg = targets or legacy_targets(p)
    return dict(id=p["id"], name=p["name"], kind=p["kind"], value=p["value"], scope=p["scope"], targets=tg,
                category=p["category"], item_id=p["item_id"], start=p["start_date"], end=p["end_date"],
                days=days_of(p), time_from=p["time_from"], time_to=p["time_to"],
                code=(p["code"] or "").strip().upper() or None,
                qty_mode=_col(p, "qty_mode") or None, qty_min=_col(p, "qty_min"), qty_buy=_col(p, "qty_buy"),
                qty_get=_col(p, "qty_get"), max_uses=_col(p, "max_uses"))


def _col(p, k):
    """A column that only company files from 7 Dec 2026 on have (a promotion row from before reads as None)."""
    try:
        return p[k]
    except (IndexError, KeyError):
        return None


def offer_text(p):
    """"$2.00 off when they buy 3 or more", "Buy 2, get 1 free", "$3.00 each" for the Promotions list. p: as_json."""
    from .countries import request_money as fmt_money     # the company's currency, as the |money filter
    v = p["value"] or 0
    each = f"{v:g}% off" if p["kind"] == "percent" else f"{fmt_money(int(v))} each" if p["kind"] == "fixed" \
        else f"{fmt_money(int(v))} off"
    mode = p.get("qty_mode")
    if mode == "next":
        free = (v or 0) >= 100
        got = f"{p['qty_get']} free" if free else f"{p['qty_get']} at {v:g}% off"
        return f"Buy {p['qty_buy']}, get {got}"
    if mode == "all":
        return f"{each} when they buy {p['qty_min']} or more"
    return each


def active_promotions(db):
    rows = db.execute("SELECT * FROM pos_promotions WHERE active=1 ORDER BY id").fetchall()
    tg = targets_of(db, [r["id"] for r in rows])
    return [as_json(p, tg.get(p["id"])) for p in rows]


def is_on(p, now=None, codes=()):
    """Is this promotion running right now (dates, days and times), and was its code typed (when it has one)?"""
    now = now or datetime.now()
    day, hm = now.strftime("%Y-%m-%d"), now.strftime("%H:%M")
    if p["start"] and day < p["start"]:
        return False
    if p["end"] and day > p["end"]:
        return False
    if p["days"] and now.weekday() not in p["days"]:
        return False
    f, t = p["time_from"] or "", p["time_to"] or ""
    if f and t and f > t:              # over midnight, e.g. 22:00 to 02:00
        if not (hm >= f or hm < t):
            return False
    else:
        if f and hm < f:
            return False
        if t and hm >= t:
            return False
    if p["code"] and p["code"] not in {str(c).strip().upper() for c in codes or ()}:
        return False
    return True


def when_text(p):
    """"Mon to Fri, 3 pm to 5 pm, until 31 Dec" for the Promotions list."""
    bits = []
    d = p["days"]
    if d and len(d) < 7:
        runs = d == list(range(d[0], d[-1] + 1)) and len(d) > 2
        bits.append(f"{DAY_NAMES[d[0]]} to {DAY_NAMES[d[-1]]}" if runs else ", ".join(DAY_NAMES[x] for x in d))

    def clock(hm):
        h, m = int(hm[:2]), hm[3:5]
        return f"{(h % 12) or 12}{'' if m == '00' else ':' + m} {'am' if h < 12 else 'pm'}"
    if p["time_from"] and p["time_to"]:
        bits.append(f"{clock(p['time_from'])} to {clock(p['time_to'])}")
    elif p["time_from"]:
        bits.append(f"from {clock(p['time_from'])}")
    elif p["time_to"]:
        bits.append(f"until {clock(p['time_to'])}")
    if p["start"] and p["end"]:
        bits.append(f"{p['start']} to {p['end']}")
    elif p["start"]:
        bits.append(f"from {p['start']}")
    elif p["end"]:
        bits.append(f"until {p['end']}")
    return ", ".join(bits) or "Always"


def _target_fits(t, line):
    if t["k"] == "item":
        return t["v"] in (line["item_id"], line.get("parent_id"))
    return bool(t["v"]) and str(t["v"]).lower() in ((line.get("category") or "").lower(),
                                                    (line.get("category_parent") or "").lower())


def _fits(p, line):
    if p["scope"] != "sale" and "targets" in p:
        return any(_target_fits(t, line) for t in p["targets"])
    if p["scope"] == "item":
        return p["item_id"] in (line["item_id"], line.get("parent_id"))
    if p["scope"] == "category":
        return bool(p["category"]) and p["category"] in ((line.get("category") or ""), line.get("category_parent"))
    return True


def _unit(p, each):
    """One item's price under a simple promotion (percent, amount or fixed), in cents (not rounded)."""
    v = p["value"] or 0
    if p["kind"] == "percent":
        return each * (1 - min(max(v, 0), 100) / 100.0)
    if p["kind"] == "fixed":
        return min(each, max(int(v), 0))
    return max(each - int(v), 0)


def _group(p, idx, lines):
    """What a quantity promotion does to the lines idx (they fit it): {line index: total in cents} for the lines it
    uses, or None when it doesn't apply. Units are whole items (a weighed 1.5 kg counts as 1)."""
    units = []                                    # (price each, line index), dearest first, then in sale order
    for i in idx:
        units += [(lines[i]["price"], i)] * int(float(lines[i]["qty"]) + 1e-9)
    units.sort(key=lambda u: (-u[0], u[1]))
    off = {}                                      # line index -> cents off (not rounded)
    used = set()
    limit = p.get("max_uses") or 0
    if p.get("qty_mode") == "all":
        if len(units) < max(int(p.get("qty_min") or 0), 1):
            return None
        for n, (each, i) in enumerate(units):
            if limit and n >= limit:
                break
            off[i] = off.get(i, 0) + each - _unit(p, each)
            used.add(i)
    else:                                         # "next": buy N, get M at value% off (100 = free)
        buy, get = max(int(p.get("qty_buy") or 0), 1), max(int(p.get("qty_get") or 0), 1)
        size, sets = buy + get, len(units) // (buy + get)
        if limit:
            sets = min(sets, limit)
        if not sets:
            return None
        pct = min(max(p["value"] or 0, 0), 100) / 100.0
        for k in range(sets):
            chunk = units[k * size:(k + 1) * size]
            for each, i in chunk:
                used.add(i)
            for each, i in chunk[buy:]:           # the cheapest of the set
                off[i] = off.get(i, 0) + each * pct
    return {i: round_cents(float(lines[i]["qty"]) * lines[i]["price"] - off.get(i, 0)) for i in used}


def price(promos, lines, now=None, codes=()):
    """Work out a sale. lines: [{item_id, parent_id, category, qty, price (each, in cents, tax included),
    manual_pct}]. Returns (priced lines, the whole-sale promotion or None): each priced line has base (before any
    discount), total (what the customer pays for it), promo ({id, name, saved, pct} or None) and sale_share (its part of
    an amount off the whole sale)."""
    live = [p for p in promos if is_on(p, now, codes)]
    out = []
    for l in lines:
        qty, each = float(l["qty"]), l["price"]
        base = round_cents(qty * each)
        total = round_cents(qty * each * (1 - (l.get("manual_pct") or 0) / 100.0))
        best = None
        for p in live:
            if (p["kind"] == "amount" and p["scope"] == "sale") or p.get("qty_mode") or not _fits(p, l):
                continue
            t = round_cents(qty * _unit(p, each))
            if best is None or t < best[0]:
                best = (t, p)
        promo = None
        if best and best[0] < total:
            total, promo = best[0], dict(id=best[1]["id"], name=best[1]["name"], saved=base - best[0],
                                         pct=best[1]["value"] if best[1]["kind"] == "percent" else None)
        out.append(dict(l, base=base, total=total, promo=promo, sale_share=0, manual=round_cents(
            qty * each * (1 - (l.get("manual_pct") or 0) / 100.0))))
    # quantity promotions: each one takes the lines it uses as a group, when that beats what they have on their own
    groups = [p for p in live if p.get("qty_mode") in ("all", "next")]
    taken = set()
    while groups:
        best = None
        for p in groups:
            idx = [i for i, l in enumerate(lines) if i not in taken and _fits(p, l)]
            res = _group(p, idx, lines) if idx else None
            if not res:
                continue
            gain = sum(out[i]["total"] - min(t, out[i]["manual"]) for i, t in res.items())
            if gain > 0 and (best is None or gain > best[0] or (gain == best[0] and p["id"] < best[1]["id"])):
                best = (gain, p, res)
        if not best:
            break
        _, p, res = best
        for i, t in res.items():
            x = out[i]
            taken.add(i)
            if t < x["manual"]:
                x["total"], x["promo"] = t, dict(id=p["id"], name=p["name"], saved=x["base"] - t, pct=None)
            else:                                 # the cashier's own discount on it is bigger: that's kept
                x["total"], x["promo"] = x["manual"], None
        groups.remove(p)
    for x in out:
        x.pop("manual", None)
    whole = None
    offers = [p for p in live if p["kind"] == "amount" and p["scope"] == "sale" and p["value"] > 0
              and not p.get("qty_mode")]
    total = sum(x["total"] for x in out)
    if offers and total > 0:
        p = max(offers, key=lambda x: (x["value"], -x["id"]))
        off = min(int(p["value"]), total)
        cum = given = 0
        for x in out:                       # shared across the items in whole cents, nothing lost to rounding
            cum += x["total"]
            share = (off * cum) // total - given
            given += share
            x["sale_share"] = share
            x["total"] -= share
        whole = dict(id=p["id"], name=p["name"], saved=off)
    return out, whole


def discount_pct(qty, each, total):
    """The line discount (%) that makes an invoice line of qty at each come to exactly total cents."""
    gross = float(qty) * each
    if gross <= 0 or total >= round_cents(gross):
        return 0.0
    pct = (1 - total / gross) * 100.0
    for nudge in (0, 1e-9, -1e-9, 1e-7, -1e-7):
        if round_cents(gross * (1 - (pct + nudge) / 100.0)) == total:
            return pct + nudge
    return pct


def apply(db, lines, codes=(), now=None):
    """Put the promotions running now onto a sale's invoice lines (from views/pos.build_sale_lines), in place.
    Returns what to remember for the receipt: [(line index, promotion id, name, cents, whole)], whole = True for
    the line's share of an amount off the whole sale."""
    promos = active_promotions(db)
    if not promos:
        return []
    info = {r["id"]: r for r in db.execute("SELECT id, parent_id, category FROM items WHERE id IN (%s)" % ",".join(
        "?" * len(lines)), [l["item_id"] for l in lines])} if lines else {}
    cart = [dict(item_id=l["item_id"], parent_id=info[l["item_id"]]["parent_id"] if l["item_id"] in info else None,
                 category=_category(db, info.get(l["item_id"])), qty=l["qty"], price=l["unit_price"],
                 manual_pct=l["discount_pct"]) for l in lines]
    from .categories import parent_of   # a promotion on a main category covers its sub-categories too
    for c in cart:
        c["category_parent"] = parent_of(db, c["category"]) if c["category"] else None
    from .biz_time import now as biz_now   # happy hours and dates go by the business's clock, not this PC's
    priced, whole = price(promos, cart, now or biz_now(db), codes)
    used = []
    for n, (l, x) in enumerate(zip(lines, priced)):
        if x["promo"] or x["sale_share"]:
            # a percentage promotion is stored as that percentage (10% reads as 10%); anything else as the
            # discount that brings the line to its exact cents
            plain = x["promo"] and x["promo"]["pct"] is not None and not x["sale_share"]
            l["discount_pct"] = min(max(float(x["promo"]["pct"]), 0), 100) if plain else \
                discount_pct(l["qty"], l["unit_price"], x["total"])
            l["promo_applied"] = True
            if x["promo"] and "manual_pct" in l:
                l["manual_pct"] = 0          # the promotion took more off, so the cashier's own discount isn't used
        l["promo_off"] = (x["promo"]["saved"] if x["promo"] else 0) + x["sale_share"]   # cents the promotions took
        if x["promo"]:
            used.append((n, x["promo"]["id"], x["promo"]["name"], x["promo"]["saved"], False))
        if x["sale_share"]:
            used.append((n, whole["id"], whole["name"], x["sale_share"], True))
    return used


def _category(db, row):
    """An item's category; a variant uses its product's."""
    if row is None:
        return None
    if row["category"] or not row["parent_id"]:
        return row["category"]
    par = db.execute("SELECT category FROM items WHERE id=?", (row["parent_id"],)).fetchone()
    return par["category"] if par else None


def remember(db, doc_id, used):
    """Save which promotions took how much on this invoice (for the receipt)."""
    if not used:
        return
    ids = [r["id"] for r in db.execute("SELECT id FROM document_lines WHERE document_id=? ORDER BY id", (doc_id,))]
    for n, pid, name, amount, whole in used:
        db.execute("INSERT INTO pos_sale_promos (document_id, line_id, promo_id, name, amount, whole) VALUES"
                   " (?,?,?,?,?,?)", (doc_id, ids[n] if n < len(ids) else None, pid, name, amount, 1 if whole else 0))


def on_document(db, doc_id):
    """For a receipt: dict(lines={line id: [(name, cents)]} (each item's own promotion), whole=[(name, cents)] (off
    the whole sale), back={line id: cents} (what to add back to a line to show it at its full price), saved=cents).
    The receipt shows each item at its full price, then what each promotion took off, so it adds up to the total."""
    lines, whole, back, saved = {}, {}, {}, 0
    for r in db.execute("SELECT * FROM pos_sale_promos WHERE document_id=? ORDER BY id", (doc_id,)):
        if r["whole"]:
            whole[r["name"]] = whole.get(r["name"], 0) + r["amount"]
        else:
            lines.setdefault(r["line_id"], []).append((r["name"], r["amount"]))
        back[r["line_id"]] = back.get(r["line_id"], 0) + r["amount"]
        saved += r["amount"]
    return dict(lines=lines, whole=list(whole.items()), back=back, saved=saved)
