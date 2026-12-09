"""Help → Updates in Riyeser Accounting Basics, Accounting Plus, POS, Invoices, Bookings and Estimate.

Owner, 9 Dec 2026: the programs run on their own, without Riyeser Central. The page shows the version installed and a
"Download the latest" button for this program's own installer (the newest release in the public downloads repository,
riyeser/edition.py DOWNLOADS_REPO and SETUP_FILES). Installing it over the top keeps every record: the company files
live in their own folder, not with the program. The program never installs anything by itself.
"""
from .edition import DOWNLOADS_REPO, SETUP_FILES

RELEASES = f"https://github.com/{DOWNLOADS_REPO}/releases/latest/download"
KEEP = "Your records stay: install over the top."


def installer_url(product):
    """The newest installer of this program: …/releases/latest/download/RiyeserPOS-Setup.exe and so on."""
    return f"{RELEASES}/{SETUP_FILES.get(product) or SETUP_FILES['enterprise']}"


def view_for(name, version, product):
    """What Help → Updates shows."""
    return dict(name=name, version=version, title=f"{name} {version}", line=f"Version {version}",
                download=installer_url(product), file=SETUP_FILES.get(product) or SETUP_FILES["enterprise"], keep=KEEP)
