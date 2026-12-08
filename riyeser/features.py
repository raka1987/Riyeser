"""Features a business can switch off, and ones Riyeser has switched off for now (owner, 8 Dec 2026).

- Bookings: on or off for the business, in Settings → General settings (company.bookings_on, on by default). Off hides
  every Bookings link, tile and card, and its screens say how to turn it back on. Nothing is deleted. Riyeser Bookings
  (the Bookings program itself) always has it.
- Show today's bookings on the till: the till's From Bookings tab lists today's bookings on the till itself, with
  Check in and Start sale (company.till_bookings_on, on by default). Needs Bookings on.
- Bookings in POS, Invoices and Accounting: removed (owner, 9 Dec 2026: "remove bookings completely … like we are
  starting a whole new build"). BOOKINGS_IN_OTHER_PROGRAMS = False hides every Bookings menu, tile, card, till tab,
  report and setting in those programs, and their Bookings addresses say "Bookings are in Riyeser Bookings". Riyeser
  Bookings itself is unchanged, and no booking is deleted. Setting it to True brings back the per-business switch above.
- Online orders & bookings (what a website sent): off for everyone until it's redesigned. ONLINE_ORDERS_ON = True
  brings it all back. Online connections (sync, branches, Link to a shop) are not part of this and stay.
"""
from flask import g

ONLINE_ORDERS_ON = False
BOOKINGS_IN_OTHER_PROGRAMS = False
ONLINE_ORDERS_ENDPOINTS = {"online.index", "online.view", "online.convert", "online.seen"}

# Bookings' screens: the calendar and lists, the Bookings window, and making a sale from a booking ("From Bookings")
BOOKINGS_PREFIXES = ("bookings.", "bk2.", "handoff.")
BOOKINGS_EXACT = {"core.bookings_app"}


def _flag(name):
    c = g.get("company")
    try:
        return bool(c[name]) if c is not None and name in c.keys() else True
    except (KeyError, TypeError, AttributeError, IndexError):
        return True


def bookings_on():
    """True unless this business turned Bookings off (Riyeser Bookings itself always has it)."""
    from .edition import is_bookings_app
    if is_bookings_app():
        return True
    from .edition import is_estimate_app
    if not BOOKINGS_IN_OTHER_PROGRAMS and not is_estimate_app():   # Riyeser Estimate keeps its own rules
        return False
    return _flag("bookings_on")


def till_bookings_on():
    """Today's bookings listed on the till (From Bookings), with Check in and Start sale. Needs Bookings on."""
    return bookings_on() and _flag("till_bookings_on")


def is_bookings_endpoint(endpoint):
    return bool(endpoint) and (endpoint in BOOKINGS_EXACT or endpoint.startswith(BOOKINGS_PREFIXES))


def off(endpoint):
    """Why this screen isn't available right now ('bookings' or 'online_orders'), or None."""
    if not endpoint:
        return None
    if not ONLINE_ORDERS_ON and endpoint in ONLINE_ORDERS_ENDPOINTS:
        return "online_orders"
    if is_bookings_endpoint(endpoint) and not bookings_on():
        return "bookings" if BOOKINGS_IN_OTHER_PROGRAMS else "bookings_elsewhere"
    return None


def bookings_switch_shown():
    """Settings → General settings shows the Bookings switches only while Bookings can be in this program."""
    from .edition import is_bookings_app
    return BOOKINGS_IN_OTHER_PROGRAMS and not is_bookings_app()
