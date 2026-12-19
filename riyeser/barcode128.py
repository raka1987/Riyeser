"""Code 128 barcodes for the receipt number (POS 2.12.0), so a receipt can be scanned to find the sale for a refund
or an exchange. Every USB barcode scanner reads Code 128. Code set B (letters and digits), no dependencies.

    modules("INV00012") -> [2, 1, 1, 2, 1, 4, ...]   bar, space, bar, ... widths in modules
    svg("INV00012")     -> an <svg> for the printed (HTML) receipt
Printers that take ESC/POS draw the barcode themselves (riyeser/drawer.py, GS k).
"""
from html import escape

# The 107 Code 128 symbols as bar/space widths (b s b s b s), value 0..106; 106 is the stop (with its final bar).
_PATTERNS = (
    "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
    "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
    "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
    "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
    "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
    "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
    "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
    "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
    "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
    "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
    "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
)
START_B, STOP = 104, 106
QUIET = 10   # modules of white each side, so the scanner sees where the code starts


def values(text):
    """The symbol values for text in code set B: start, data, checksum, stop."""
    text = str(text)
    if not text or any(not (32 <= ord(c) <= 126) for c in text):
        raise ValueError("Code 128 set B takes printable ASCII only.")
    data = [ord(c) - 32 for c in text]
    check = (START_B + sum(v * i for i, v in enumerate(data, 1))) % 103
    return [START_B] + data + [check, STOP]


def modules(text):
    """Bar and space widths, starting with a bar."""
    return [int(w) for v in values(text) for w in _PATTERNS[v]]


def svg(text, height=40, module=1.0, colour="#000"):
    """An SVG of the barcode (no text under it: the receipt prints the number itself)."""
    x, bars = QUIET * module, []
    for i, w in enumerate(modules(text)):
        if i % 2 == 0:
            bars.append(f'<rect x="{x:g}" y="0" width="{w * module:g}" height="{height}"/>')
        x += w * module
    width = x + QUIET * module
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:g} {height}" width="{width:g}" '
            f'height="{height}" role="img" aria-label="Barcode {escape(str(text))}" fill="{colour}" '
            f'shape-rendering="crispEdges">{"".join(bars)}</svg>')
