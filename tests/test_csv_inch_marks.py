"""CSV uploads with an inch mark (or any ") in a name. Excel and Riyeser's own downloads write Bolt 1/2", zinc as
"Bolt 1/2"", zinc"; reading it as anything else moves the columns after it along: a stocktake took the on hand figure
as the count, without a word. Synthetic data."""
import io

from riyeser import contact_tools, promo_csv, stock_csv
from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, q  # noqa: F401

NAME = 'Bolt 1/2", zinc'


def test_the_count_sheet_filled_in_and_uploaded_keeps_the_staffs_count(nz):
    a = nz["admin"]
    with nz["app"].app_context():
        db = get_db()
        db.execute("UPDATE items SET name=? WHERE id=?", (NAME, nz["w"]))
        db.commit()
    sheet = a.get("/inventory/count?format=csv").get_data(as_text=True)
    assert ',,120,,' in sheet                          # 120 on hand, nothing counted yet
    filled = sheet.replace(",,120,,", ",,120,118,")
    r = a.post("/inventory/count/upload", data={"file": (io.BytesIO(filled.encode("utf-8")), "count.csv")},
               content_type="multipart/form-data", follow_redirects=True)
    assert "1 count loaded from the file" in r.get_data(as_text=True)
    assert [r[0] for r in q(nz, "SELECT counted FROM stocktake_lines WHERE item_id=?", nz["w"])] == [118]


def test_low_stock_rows_with_an_inch_mark_keep_their_columns():
    text = stock_csv.write(stock_csv.LOW_HEAD, [["BOLT-12", NAME, "Fixings", 3, 5, 20, 0, 17, "Adelaide Hardware"]])
    row = stock_csv.read(text)[1][0][1]
    assert (row["name"], row["reorder level"], row["reorder up to"], row["supplier"]) == \
        (NAME, "5", "20", "Adelaide Hardware")


def test_an_inch_mark_far_down_a_long_list_of_customers_or_promotions():
    # the start of the file has quotes but no doubled ones, and that's all that's looked at to guess the separator
    many = "".join(f'Customer {i},"{i} King St, Adelaide",08 8000 {i:04d}\r\n' for i in range(150))
    text = "Name,Address,Phone\r\n" + many + '"The 12"", Pizza Place","1 High St, Adelaide",08 8111 2222\r\n'

    class NoMatches:
        def execute(self, *a):
            return []
    rows, _ = contact_tools.parse(text, "customer", NoMatches())
    assert (rows[-1]["name"], rows[-1]["address"], rows[-1]["phone"]) == \
        ('The 12", Pizza Place', "1 High St, Adelaide", "08 8111 2222")
    many = "".join(f'"Deal {i}, all day",percent,10\r\n' for i in range(250))
    _, row = promo_csv.read("Name,Kind,Value\r\n" + many + '"12"", thin pizzas",percent,15\r\n')[-1]
    assert (row["Name"], row["Kind"], row["Value"]) == ('12", thin pizzas', "percent", "15")


def test_semicolon_files_still_work():
    assert stock_csv.read('SKU;Counted;Reason\r\nB1;4;"a ""b""; c"\r\n')[1] == \
        [(2, {"sku": "B1", "counted": "4", "reason": 'a "b"; c'})]
