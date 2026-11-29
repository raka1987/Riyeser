"""Riyeser Bookings on Windows opens the new online Riyeser Bookings (riyeser.com/link/bookings) in its own window,
keeping its sign-in (not a private window); the other programs are unchanged. The owner, 30 Nov 2026."""
import types

from riyeser import desktop


def _fake():
    calls = {}
    m = types.SimpleNamespace(settings={}, create_window=lambda *a, **k: calls.setdefault("window", (a, k)),
                              start=lambda **k: calls.setdefault("start", k))
    return m, calls


def test_bookings_opens_the_online_calendar_and_stays_signed_in(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    m, calls = _fake()
    assert desktop.run_online_bookings("Riyeser Bookings", webview_mod=m) == 0
    (title, url), _ = calls["window"]
    assert title == "Riyeser Bookings" and url == "https://riyeser.com/link/bookings/"
    assert calls["start"]["private_mode"] is False and calls["start"]["storage_path"].startswith(str(tmp_path))
    assert (tmp_path / "Riyeser" / "Bookings" / "web").is_dir()
    assert m.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] is True


def test_main_sends_the_bookings_program_there(monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "bookings")
    seen = {}
    monkeypatch.setattr(desktop, "run_online_bookings", lambda name, webview_mod=None: seen.setdefault("name", name) and 0)
    assert desktop.main([]) == 0 and seen["name"] == "Riyeser Bookings"


def test_no_window_toolkit_uses_the_browser(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    opened = []
    monkeypatch.setattr(desktop.webbrowser, "open", lambda u, *a, **k: opened.append(u))
    broken = types.SimpleNamespace(settings={}, create_window=lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no GUI")), start=None)
    desktop.run_online_bookings("Riyeser Bookings", webview_mod=broken)
    assert opened == ["https://riyeser.com/link/bookings/"]
