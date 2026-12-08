"""A template for every CSV file Riyeser can read (owner, 8 Dec 2026: "any CSV file that can be uploaded: give the
customer the option to download a template, it makes entry easier"). Each is the exact headings the upload reads and
one or two example rows (Australian examples), and each uploads cleanly as it is. Every upload page links to its own:
the page's address with ?template=1, so it has the same permissions as the page."""
import csv
import io

from flask import Response

# key: (file name, headings, example rows)
TEMPLATES = {
    "products": ("riyeser-products-template.csv",
                 ["SKU", "Name", "Category", "Barcodes", "Price ex tax", "Cost ex tax", "Tax", "On hand", "Reorder level",
                  "Description", "Active", "Sold", "Bought", "Count stock"],
                 [["HAM-16", "Claw hammer 16 oz", "Tools", "9312345678901|9312345678918", "22.73", "12.00", "GST", "20",
                   "5", "Steel claw hammer, rubber grip", "yes", "yes", "yes", "yes"],
                  ["SVC-HR", "Labour (per hour)", "Services", "", "80.00", "", "GST", "", "", "On-site labour", "yes",
                   "yes", "no", "no"]]),
    "variants": ("riyeser-variants-template.csv",
                 ["product_sku", "product", "option1", "value1", "option2", "value2", "option3", "value3", "sku",
                  "barcodes", "sell_price_ex_tax", "buy_price", "reorder_level", "on_hand", "active"],
                 [["TEE-01", "Logo tee", "Size", "M", "Colour", "Navy", "", "", "TEE-01-M-NV", "9300000000017", "27.27",
                   "9.50", "3", "10", "yes"],
                  ["TEE-01", "Logo tee", "Size", "L", "Colour", "Navy", "", "", "TEE-01-L-NV", "9300000000024", "27.27",
                   "9.50", "3", "8", "yes"]]),
    "customers": ("riyeser-customers-template.csv",
                  ["Name", "Contact person", "Email", "Phone", "Address", "Tax number", "Notes", "Lead source", "Tags"],
                  [["Harbour Cafe Pty Ltd", "Mia Nguyen", "accounts@harbourcafe.example", "08 8123 4567",
                    "12 Jetty Rd, Glenelg SA 5045", "51 824 753 556", "Pays on the 15th", "Website", "Cafe"]]),
    "suppliers": ("riyeser-suppliers-template.csv",
                  ["Name", "Contact person", "Email", "Phone", "Address", "Tax number", "Notes", "Lead source", "Tags"],
                  [["Adelaide Hardware Supplies", "Tom Baker", "orders@adlhardware.example", "08 8234 5678",
                    "45 Port Rd, Hindmarsh SA 5007", "33 102 417 032", "Account 4471, 30 days", "", "Hardware"]]),
    "bank": ("riyeser-bank-statement-template.csv",
             ["Date", "Description", "Amount"],
             [["05/12/2026", "EFTPOS SALE HARBOUR CAFE", "45.50"],
              ["06/12/2026", "ORIGIN ENERGY DIRECT DEBIT", "-182.40"]]),
    "price_list": ("riyeser-price-list-template.csv",
                   ["Code", "Name", "Price"],
                   [["PVC-90", "90 mm PVC pipe (6 m)", "38.50"],
                    ["TPS-25", "2.5 mm TPS cable (100 m)", "129.00"]]),
    "promotions": ("riyeser-promotions-template.csv",
                   ["ID", "Name", "Kind", "Value", "Applies to", "Buy at least", "Buy", "Get", "Most per sale",
                    "Starts", "Ends", "Days", "From", "Until", "Code", "Active"],
                   [["", "Weekend 10% off", "percent", "10", "Everything", "", "", "", "", "", "", "Sat,Sun", "", "",
                     "", "yes"],
                    ["", "Welcome $5 off", "amount", "5.00", "Everything", "", "", "", "", "", "", "", "", "",
                     "WELCOME5", "yes"]]),
}


def text(key):
    """The template as CSV text (with a byte order mark, so Excel reads the $ and accents right)."""
    name, head, rows = TEMPLATES[key]
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\r\n")
    w.writerow(head)
    w.writerows(rows)
    return "﻿" + out.getvalue()


def response(key):
    name = TEMPLATES[key][0]
    return Response(text(key), mimetype="text/csv",
                    headers={"Content-Disposition": f"attachment; filename={name}"})
