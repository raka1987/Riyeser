"""Discount limits and approval at the till (POS 2.13.0, Phase 5.1).

Limits
  * "Everyone" is the business-wide limit on the Manager approvals page (the one 2.12.0 already had: 10% unless
    changed), plus an optional dollar amount. It applies to staff who can't approve (Sales below Full).
  * Extra limits can be set for a role (the person's starting point: Cashier, Supervisor, Manager...), for one person
    and for one location (the till's stock location: in this release a branch is a location). Each is a percentage
    and, optionally, an amount.
  * Every limit that applies counts and the strictest wins (the lowest % and the lowest amount).
  * Administrators have no limit. People who can approve (Sales: Full) have no limit unless a role, person or location
    limit says otherwise.

What is measured (the cashier's own discounts only; promotions are set up by the business and never need approval)
  * Each line: its own % and its share of a whole-sale (basket) %, combined: 6% then 6% is 11.64%, not 6%.
  * The whole sale: the dollars the cashier took off, as a % of what the sale came to before the cashier's
    discounts (promotions included).
  * The amount limit: the dollars the cashier took off the whole sale.
  A basket % comes off after the promotions, shared across the lines in whole cents (the same way as an amount off
  the whole sale), so every cent is on a line and the two ways of adding up always agree.

Approval
  Over the limit, the sale needs a reason and the PIN (or card) of a manager whose own limit covers it. The approval is
  made for one exact cart: its fingerprint covers the items, quantities, each %, the basket %, the promotion codes, the
  total, the dollars off, the till and the cashier. It is used once, within 10 minutes, and any change to the cart
  needs a new one. The sale itself checks all of this when it is completed (not only the screen).
"""
import hashlib
import json

from .db import round_cents
from . import perms

ROLE_NAMES = {"cashier": "Cashier", "supervisor": "Supervisor / shift manager", "manager": "Manager",
              "stock_staff": "Stock & products", "readonly": "Read-only", "owner": "Owner / manager"}
SCOPES = {"role": "Role", "user": "Person", "location": "Location"}


def ensure_schema(db):
    db.execute("""CREATE TABLE IF NOT EXISTS pos_discount_policies (
        id INTEGER PRIMARY KEY, scope TEXT NOT NULL,                  -- role, user, location
        role TEXT, user_id INTEGER REFERENCES users(id), location_id INTEGER REFERENCES stock_locations(id),
        max_pct REAL NOT NULL, max_amount INTEGER,                     -- amount: cents, NULL = no amount limit
        active INTEGER NOT NULL DEFAULT 1, created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    have = {r["name"] for r in db.execute("PRAGMA table_info(pos_approvals)")}
    for col, ddl in (("cart_hash", "TEXT"), ("policy", "TEXT"), ("pct", "REAL"), ("original_total", "INTEGER"),
                     ("final_total", "INTEGER"), ("location_id", "INTEGER")):
        if col not in have:
            db.execute(f"ALTER TABLE pos_approvals ADD COLUMN {col} {ddl}")


# ------------------------------------------------------------ who has which limit
def role_of(user):
    """The person's role for limits: their POS starting point (exact or closest), 'admin', or None."""
    if not user:
        return None
    if user["role"] == "admin":
        return "admin"
    key, _custom = perms.closest_preset(user, perms.presets_for_app("pos"))
    return key


def _rules(db):
    from .views.pos import approval_rules
    return approval_rules(db)


def policies(db, active_only=True):
    return db.execute("SELECT p.*, COALESCE(u.full_name, u.username) person, l.name location FROM"
                      " pos_discount_policies p LEFT JOIN users u ON u.id=p.user_id LEFT JOIN stock_locations l ON"
                      " l.id=p.location_id" + (" WHERE p.active=1" if active_only else "") +
                      " ORDER BY p.scope, p.id").fetchall()


def policy_label(p):
    if p["scope"] == "role":
        return f"Role: {ROLE_NAMES.get(p['role'], p['role'] or '?')}"
    if p["scope"] == "user":
        return f"Person: {p['person'] or '?'}"
    return f"Location: {p['location'] or '?'}"


def limits_for(db, user, location_id):
    """[(label, pct, amount or None)] of every limit that applies to this person at this location."""
    if not user or user["role"] == "admin":
        return []
    rules = _rules(db)
    out = []
    if rules["discount"] and perms.level("sales", user) < perms.FULL:
        amt = rules.get("discount_amount")
        out.append(("Everyone", float(rules["discount_limit"]), int(amt) if amt else None))
    role = role_of(user)
    for p in policies(db):
        if (p["scope"] == "role" and p["role"] == role) or (p["scope"] == "user" and p["user_id"] == user["id"]) \
                or (p["scope"] == "location" and location_id and p["location_id"] == location_id):
            out.append((policy_label(p), float(p["max_pct"]), p["max_amount"]))
    return out


def strictest(limits):
    """dict(pct, amount, label) from the limits that apply: the lowest % and the lowest amount (None = no limit)."""
    if not limits:
        return dict(pct=None, amount=None, label="No limit")
    pct = min(x[1] for x in limits)
    amounts = [x[2] for x in limits if x[2] is not None]
    amount = min(amounts) if amounts else None
    names = [x[0] for x in limits if x[1] == pct or (amount is not None and x[2] == amount)]
    return dict(pct=pct, amount=amount, label=", ".join(dict.fromkeys(names)))


# ------------------------------------------------------------ the basket discount and what it all comes to
def clean_pct(v):
    try:
        return min(max(float(v or 0), 0.0), 100.0)
    except (TypeError, ValueError):
        return 0.0


def apply_basket(lines, basket_pct):
    """Take basket_pct off the sale (after promotions), in place, shared across the lines in whole cents. Each line
    gets base (qty x price), before (what it came to before the basket %) and share (its part of the basket %)."""
    from .pos_promos import discount_pct
    totals = []
    for l in lines:
        base = round_cents(float(l["qty"]) * l["unit_price"])
        t = round_cents(float(l["qty"]) * l["unit_price"] * (1 - (l.get("discount_pct") or 0) / 100.0))
        l["_base"], l["_before"], l["_share"] = base, t, 0
        totals.append(t)
    whole = sum(totals)
    off = round_cents(whole * basket_pct / 100.0) if basket_pct and whole > 0 else 0
    if off:
        cum = given = 0
        for l in lines:
            cum += l["_before"]
            share = (off * cum) // whole - given
            given += share
            l["_share"] = share
            if share:
                l["discount_pct"] = discount_pct(l["qty"], l["unit_price"], l["_before"] - share)
    return off


def evaluate(lines):
    """The cashier's own discount on a priced sale (after apply_basket): per line and for the whole sale.
    Returns dict(cents, line_pct (the biggest line), basket_pct, original (before the cashier's discounts), final)."""
    cents = original = final = 0
    top = 0.0
    for l in lines:
        pre = l["_base"] - (l.get("promo_off") or 0)      # the line before the cashier's own discounts
        after = l["_before"] - l["_share"]
        off = max(pre - after, 0)
        cents += off
        original += pre
        final += after
        eff = (off / pre * 100.0) if pre > 0 else 0.0
        l["manual_pct"] = round(eff, 6)
        top = max(top, eff)
    basket = (cents / original * 100.0) if original > 0 else 0.0
    return dict(cents=cents, line_pct=round(top, 4), basket_pct=round(basket, 4), original=original, final=final)


def over(ev, limit):
    """Why this goes over the limit (a plain sentence), or None."""
    if limit["pct"] is not None and max(ev["line_pct"], ev["basket_pct"]) > limit["pct"] + 1e-6:
        return f"over the {limit['pct']:g}% limit ({limit['label']})"
    if limit["amount"] is not None and ev["cents"] > limit["amount"]:
        return f"over the {limit['amount'] / 100:,.2f} limit ({limit['label']})"
    return None


def fingerprint(raw_lines, basket_pct, codes, till_id, user_id, ev):
    """The cart revision an approval is made for: any change to any of these needs a new approval."""
    body = dict(lines=[[int(l["item_id"]), round(float(l.get("qty") or 0), 6), round(clean_pct(l.get("discount_pct")), 6)]
                       for l in raw_lines or []],
                basket=round(clean_pct(basket_pct), 6), codes=sorted(str(c).strip().upper() for c in codes or ()),
                till=till_id, user=user_id, cents=ev["cents"], final=ev["final"])
    return hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()[:32]


def can_approve(db, approver, ev, location_id):
    """Whether this person's own limit covers the discount (administrators always)."""
    if approver["role"] == "admin":
        return True
    if perms.level("sales", approver) < perms.FULL:
        return False
    return over(ev, strictest(limits_for(db, approver, location_id))) is None
