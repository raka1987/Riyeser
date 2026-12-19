"""A product code with a quote (an inch mark, 12") or an & must not break the barcode SVG on labels and receipts:
the code goes into the SVG's aria-label, and the labels page prints the SVG as it is (|safe)."""
from html.parser import HTMLParser
from xml.etree import ElementTree

from riyeser import barcode128, barcodes


def svg_attrs(svg):
    found = []

    class P(HTMLParser):
        def handle_starttag(self, tag, attrs):
            if tag == "svg":
                found.append(dict(attrs))

    P().feed(svg)
    return found[0]


CODES = ['PIPE-1/2"', 'A1" onload="alert(1)', "R&D-7", "<b>X</b>"]


def test_label_barcode_keeps_the_code_inside_its_label():
    for code in CODES:
        svg = barcodes.svg(code)
        assert svg, code
        attrs = svg_attrs(svg)
        assert attrs["aria-label"] == f"Barcode {code}"
        assert "onload" not in attrs
        ElementTree.fromstring(svg)   # still a well-formed SVG picture


def test_receipt_barcode_keeps_the_number_inside_its_label():
    for code in CODES:
        svg = barcode128.svg(code)
        attrs = svg_attrs(svg)
        assert attrs["aria-label"] == f"Barcode {code}"
        assert "onload" not in attrs
        ElementTree.fromstring(svg)


def test_plain_codes_unchanged():
    assert 'aria-label="Barcode 9300000000017"' in barcodes.svg("9300000000017")
    assert 'aria-label="Barcode INV00012"' in barcode128.svg("INV00012")
