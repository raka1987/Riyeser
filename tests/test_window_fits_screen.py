"""Windows open centred and fully on screen, on small or scaled screens (desktop.fit_size / new_window)."""
from riyeser import desktop


def test_big_screen_keeps_the_asked_for_size():
    assert desktop.fit_size(1360, 860, 2560, 1400, (1000, 650)) == (1360, 860, (1000, 650))


def test_laptop_at_150_percent_shrinks_to_fit():
    # 1920 x 1080 at 150% is 1280 x 693 above the taskbar
    w, h, ms = desktop.fit_size(1360, 860, 1280, 693, (1000, 650))
    assert w <= 1280 and h <= 693
    assert ms[0] <= w and ms[1] <= h


def test_new_window_fits_and_leaves_centring_to_pywebview(monkeypatch):
    seen = {}

    class WV:
        @staticmethod
        def create_window(title, url, **kw):
            seen.update(kw)
            return object()

    monkeypatch.setattr(desktop, "screen_work_area", lambda: (1280, 693))
    desktop.new_window(WV, "Riyeser POS", "http://127.0.0.1:1/", width=1360, height=860, min_size=(1000, 650))
    assert seen["width"] <= 1280 and seen["height"] <= 693
    assert "x" not in seen and "y" not in seen      # no position: pywebview centres it


def test_no_screen_information_changes_nothing(monkeypatch):
    seen = {}

    class WV:
        @staticmethod
        def create_window(title, url, **kw):
            seen.update(kw)

    monkeypatch.setattr(desktop, "screen_work_area", lambda: None)
    desktop.new_window(WV, "t", "u", width=1360, height=860)
    assert (seen["width"], seen["height"]) == (1360, 860)
