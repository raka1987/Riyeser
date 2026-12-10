"""Metric and imperial units. Everything is kept in SI (m, m², m³); these convert for screens, typing and quotes.

The same rules are in riyeser/static/measure/units.js (keep them in step; tests/test_measure_geometry.py checks both).
"""
import math

FT = 0.3048                 # metres in a foot (exact)
IN = 0.0254                 # metres in an inch (exact)
YD = 0.9144
SQFT = FT * FT              # 0.09290304 m²
SQUARE = 100 * SQFT         # a roofing "square": 100 sq ft = 9.290304 m²
SQYD = YD * YD
CUFT = FT ** 3
CUYD = YD ** 3              # 0.764554857984 m³
LITRE = 0.001
US_GALLON = 0.003785411784

SYSTEMS = ("metric", "imperial")

# unit code -> (dimension, SI per unit, short label)
UNITS = {
    "m": ("length", 1.0, "m"), "mm": ("length", 0.001, "mm"), "cm": ("length", 0.01, "cm"),
    "ft": ("length", FT, "ft"), "in": ("length", IN, "in"), "yd": ("length", YD, "yd"),
    "lm": ("length", 1.0, "lm"), "lft": ("length", FT, "lin ft"),
    "m2": ("area", 1.0, "m²"), "ft2": ("area", SQFT, "sq ft"), "yd2": ("area", SQYD, "sq yd"),
    "square": ("area", SQUARE, "squares"),
    "m3": ("volume", 1.0, "m³"), "ft3": ("volume", CUFT, "cu ft"), "yd3": ("volume", CUYD, "cu yd"),
    "L": ("volume", LITRE, "L"), "gal": ("volume", US_GALLON, "gal"),
    "each": ("count", 1.0, "each"), "hour": ("hours", 1.0, "hrs"), "item": ("fixed", 1.0, "item"),
}

# what each dimension shows in, per system
DISPLAY = {
    "metric": {"length": "m", "area": "m2", "volume": "m3", "count": "each", "hours": "hour", "fixed": "item"},
    "imperial": {"length": "ft", "area": "ft2", "volume": "yd3", "count": "each", "hours": "hour", "fixed": "item"},
}


def system(v):
    return v if v in SYSTEMS else "metric"


def to_si(value, unit):
    """A value in `unit` -> SI."""
    return float(value) * UNITS[unit][1]


def from_si(value, unit):
    """An SI value -> `unit`."""
    return float(value) / UNITS[unit][1]


def label(unit):
    return UNITS[unit][2] if unit in UNITS else unit


def display_unit(dim, sys_):
    return DISPLAY[system(sys_)].get(dim, "each")


def fmt(value_si, dim, sys_, places=2):
    """'12.50 m²' / '134.55 sq ft' for an SI amount of this dimension."""
    u = display_unit(dim, sys_)
    v = from_si(value_si, u) if dim in ("length", "area", "volume") else float(value_si)
    s = f"{v:,.{places}f}".rstrip("0").rstrip(".") if places else f"{v:,.0f}"
    return f"{s} {label(u)}"


def round_up(x, eps=1e-9):
    """Whole packs: 3.0000000001 -> 3, 3.01 -> 4."""
    return int(math.ceil(x - eps)) if x > 0 else 0
