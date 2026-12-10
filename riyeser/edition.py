"""Which product this copy of the app is.

Two apps are built from this one code base (owner, 9 Dec 2026: the other programs were deleted). Both open the same
company files:
  * Riyeser Invoices -> APP_EDITION = "invoices"
  * Riyeser POS      -> APP_EDITION = "pos"
packaging/build_desktop.py --edition pos|invoices writes riyeser/_built_edition.py into the build. Run from source
(or `pip install`) there is no built edition, so APP_EDITION is None and every screen is there (each company picks
Basic or Plus under Setup). RIYESER_APP_EDITION=pos|invoices overrides it (handy for testing); basics|plus still
select the Accounting screens the code keeps. Switching app never changes any data.
"""
import os

# Releases are published in the public downloads repository (docs/GOING-PRIVATE.md): change its name here only.
DOWNLOADS_REPO = "raka1987/riyeser-downloads"
# Owner, 9 Dec 2026: only Riyeser POS and Riyeser Invoices are built and published; the other editions were deleted.
SETUP_FILES = {"pos": "RiyeserPOS-Setup.exe", "invoices": "RiyeserInvoices-Setup.exe"}
# The in-app "Download" buttons send people to riyeser.com's download hand-off page (the download counter), which
# redirects to the newest installer. Going through riyeser.com means the app never shows a github.com link, and the
# download is counted. The page ids match the website (website/build.mjs). The code repository can stay private.
SITE = "https://riyeser.com"
DOWNLOAD_PAGE = {"pos": "pos", "invoices": "invoices"}
POS_PAGE = f"{SITE}/programs/pos.html"


def _norm(v):
    v = (v or "").strip().lower()
    return {"basic": "basic", "basics": "basic", "plus": "enterprise", "enterprise": "enterprise",
            "pos": "pos", "invoices": "invoices", "invoice": "invoices"}.get(v)


def app_product():
    """'basic', 'enterprise', 'pos', 'invoices' or None (run from source)."""
    env = _norm(os.environ.get("RIYESER_APP_EDITION"))
    if env:
        return env
    try:
        from ._built_edition import APP_EDITION
        return _norm(APP_EDITION)
    except ImportError:
        return None


def app_edition():
    """The Accounting edition this app is: 'basic', 'enterprise', or None (run from source, or Riyeser POS)."""
    p = app_product()
    return p if p in ("basic", "enterprise") else None


def is_pos_app():
    return app_product() == "pos"


def is_invoices_app():
    """Riyeser Invoices: quotes, invoices, customers and getting paid."""
    return app_product() == "invoices"


def is_accounting_app():
    """A built Accounting Basics or Plus: the till lives in Riyeser POS, not here."""
    return app_edition() is not None


def download_url(edition):
    """The riyeser.com download hand-off page for a program (counts the download, then redirects to the newest
    installer). Going through riyeser.com keeps github.com out of the app's own buttons."""
    page = DOWNLOAD_PAGE.get(edition)
    return f"{SITE}/download/{page}.html" if page else f"{SITE}/"   # a deleted program: riyeser.com's home
