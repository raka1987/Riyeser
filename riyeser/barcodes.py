"""Barcodes made on this PC, with no internet and no extra software: Code 128 (letters and numbers, e.g. a product
code or a gift card) and EAN-13 (the 13-number retail barcode). Each is a small SVG picture that prints sharply at
any size, for shelf labels, product labels and slips.

    svg("9300000000017")  -> EAN-13 when the text is a valid 13-number barcode, else Code 128
    new_ean13(7)          -> an in-store EAN-13 for item 7 (the 20-29 range is kept for a shop's own numbers)
"""

# Code 128: the bar and space widths of each symbol value (0-102), the three starts (103-105) and stop (106)
CODE128 = (
    "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222"
    " 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321"
    " 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121"
    " 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224"
    " 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111"
    " 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113"
    " 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112").split()
START_B, START_C, STOP = 104, 105, 106

EAN_L = ("0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011")
EAN_PARITY = ("LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL")


def ean_check_digit(first12):
    """The 13th number of an EAN-13, from its first 12."""
    total = sum(int(ch) * (3 if n % 2 else 1) for n, ch in enumerate(first12))
    return str((10 - total % 10) % 10)


def is_ean13(code):
    code = str(code or "")
    return len(code) == 13 and code.isdigit() and ean_check_digit(code[:12]) == code[12]


def as_ean13(code):
    """A 12-number UPC-A or a valid 13-number EAN as 13 numbers, else None."""
    code = "".join(ch for ch in str(code or "") if not ch.isspace())
    if len(code) == 12 and code.isdigit():        # UPC-A is an EAN-13 with a 0 in front
        code = "0" + code
    return code if is_ean13(code) else None


def new_ean13(item_id, taken=()):
    """An in-store EAN-13 for a product that has no barcode: 20 + the item's number + the check digit. The 20-29
    range is set aside worldwide for a shop's own use, so it never clashes with a supplier's barcode."""
    n = int(item_id)
    while True:
        first = f"20{n % 10 ** 10:010d}"
        code = first + ean_check_digit(first)
        if code not in taken:
            return code
        n += 7919


def ean13_modules(code):
    """The 95 bars and spaces of an EAN-13 as a string of 1 (bar) and 0 (space)."""
    if not is_ean13(code):
        raise ValueError("Not a valid EAN-13 barcode.")
    left = ""
    for ch, kind in zip(code[1:7], EAN_PARITY[int(code[0])]):
        l = EAN_L[int(ch)]
        left += l if kind == "L" else "".join("1" if b == "0" else "0" for b in l)[::-1]     # G = R read backwards
    right = "".join("".join("1" if b == "0" else "0" for b in EAN_L[int(ch)]) for ch in code[7:])
    return "101" + left + "01010" + right + "101"


def code128_values(text):
    """The symbol values for a text: set C (two numbers a symbol, half the width) when it is all numbers with an
    even count, set B (letters, numbers, symbols) otherwise; then the check symbol and the stop."""
    text = str(text)
    if not text or any(not 32 <= ord(ch) <= 126 for ch in text):
        raise ValueError("A Code 128 barcode takes letters, numbers and common symbols only.")
    if text.isdigit() and len(text) >= 4 and len(text) % 2 == 0:
        out = [START_C] + [int(text[k:k + 2]) for k in range(0, len(text), 2)]
    else:
        out = [START_B] + [ord(ch) - 32 for ch in text]
    check = (out[0] + sum(v * n for n, v in enumerate(out[1:], 1))) % 103
    return out + [check, STOP]


def code128_modules(text):
    bits = ""
    for v in code128_values(text):
        for n, w in enumerate(CODE128[v]):
            bits += ("1" if n % 2 == 0 else "0") * int(w)
    return bits


# Code 39: each character is 5 bars and 4 spaces, 3 of them wide (n narrow, w wide), bar first; * starts and stops
CODE39 = {
    "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw", "5": "wnnwwnnnn",
    "6": "nnwwwnnnn", "7": "nnnwnnwnw", "8": "wnnwnnwnn", "9": "nnwwnnwnn", "A": "wnnnnwnnw", "B": "nnwnnwnnw",
    "C": "wnwnnwnnn", "D": "nnnnwwnnw", "E": "wnnnwwnnn", "F": "nnwnwwnnn", "G": "nnnnnwwnw", "H": "wnnnnwwnn",
    "I": "nnwnnwwnn", "J": "nnnnwwwnn", "K": "wnnnnnnww", "L": "nnwnnnnww", "M": "wnwnnnnwn", "N": "nnnnwnnww",
    "O": "wnnnwnnwn", "P": "nnwnwnnwn", "Q": "nnnnnnwww", "R": "wnnnnnwwn", "S": "nnwnnnwwn", "T": "nnnnwnwwn",
    "U": "wwnnnnnnw", "V": "nwwnnnnnw", "W": "wwwnnnnnn", "X": "nwnnwnnnw", "Y": "wwnnwnnnn", "Z": "nwwnwnnnn",
    "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn", "$": "nwnwnwnnn", "/": "nwnwnnnwn", "+": "nwnnnwnwn",
    "%": "nnnwnwnwn", "*": "nwnnwnwnn"}
KINDS = (("auto", "Automatic (EAN-13 when the product has one, else Code 128)"), ("code128", "Code 128 (compact)"),
         ("code39", "Code 39 (older scanners and label machines)"), ("ean13", "EAN-13 / UPC (retail barcodes only)"))


def code39_modules(text, wide=3):
    text = str(text).strip().upper()
    if not text or any(ch not in CODE39 or ch == "*" for ch in text):
        raise ValueError("A Code 39 barcode takes capital letters, numbers, space and - . $ / + % only.")
    bits = []
    for ch in "*" + text + "*":
        for n, w in enumerate(CODE39[ch]):
            bits.append(("1" if n % 2 == 0 else "0") * (wide if w == "w" else 1))
        bits.append("0")   # the narrow gap between characters
    return "".join(bits)[:-1]


def modules(text, kind="auto"):
    """(kind, bars) for a code. auto: EAN-13 when it is one, else Code 128. A code the chosen kind can't hold
    falls back to Code 128, so a label always scans."""
    ean = as_ean13(text)
    if kind == "code39":
        try:
            return "code39", code39_modules(text)
        except ValueError:
            pass
    elif kind in ("auto", "ean13") and ean:
        return "ean13", ean13_modules(ean)
    return "code128", code128_modules(str(text).strip())


def svg(text, height=40, quiet=10, cls="bc", kind="auto"):
    """A barcode as an inline SVG (crisp at any size). The width follows the box it is put in."""
    try:
        _kind, bits = modules(text, kind)
    except ValueError:
        return ""
    width = len(bits) + 2 * quiet
    rects, x = [], 0
    while x < len(bits):
        if bits[x] == "1":
            n = 1
            while x + n < len(bits) and bits[x + n] == "1":
                n += 1
            rects.append(f'<rect x="{x + quiet}" y="0" width="{n}" height="{height}"/>')
            x += n
        else:
            x += 1
    return (f'<svg class="{cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
            f'preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Barcode {text}">'
            f'<rect width="{width}" height="{height}" fill="#fff"/><g fill="#000">{"".join(rects)}</g></svg>')
