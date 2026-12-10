"""Tell Riyeser online which program runs on this PC, so Riyeser HQ's "PCs & programs" is right (owner, 11 Dec 2026).

Riyeser Central used to send each PC's list of installed programs. Central isn't used any more (9 Dec 2026), so the
list HQ showed froze with programs that were deleted. Now each program reports itself when it signs in and each time it
refreshes its plan (at start-up and every 12 hours): Riyeser's report_program() keeps only Invoices and POS, and drops
what Central sent. Never throws and never holds up a sign-in: an older database or no connection is simply skipped.
"""
import logging
import os
import platform

from . import password_reset as pr

log = logging.getLogger(__name__)


def program_id():
    """'invoices' or 'pos' for a built program; None when run from source (nothing to report)."""
    try:
        from .edition import app_product
        prod = app_product()
    except Exception:  # noqa: BLE001 - the edition can't be read: don't report a guess
        return None
    return prod if prod in ("invoices", "pos") else None


def report(x, ws):
    """Report this program and its version for business ws. Returns True when Riyeser took it."""
    prog = program_id()
    if not prog or not ws or not x or not x.get("token"):
        return False
    try:
        from . import __version__
        from .account import device_id
        pr.call("/rest/v1/rpc/report_program", "POST", {
            "ws": ws, "device": device_id(), "program": prog, "version": str(__version__)[:40],
            "device_name": (platform.node() or "This PC")[:60], "platform": "win32" if os.name == "nt" else os.name,
        }, token=x["token"])
        return True
    except Exception as e:  # noqa: BLE001 - offline, refused, or a database without report_program yet
        log.info("Couldn't tell Riyeser which program runs on this PC just now (%s)", getattr(e, "status", type(e).__name__))
        return False
