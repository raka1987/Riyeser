"""Each program tells Riyeser online that it runs on this PC (owner, 11 Dec 2026), for Riyeser HQ's "PCs & programs",
now that Riyeser Central doesn't send the list any more. It never throws and never reports from source."""
from riyeser import pc_report
from riyeser import password_reset as pr


def test_reports_the_built_program_and_its_version(monkeypatch, tmp_path):
    calls = []
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    monkeypatch.setattr("riyeser.account.device_id", lambda: "dev-1")
    monkeypatch.setattr(pr, "call", lambda path, method, body, token=None: calls.append((path, body, token)))
    assert pc_report.report({"token": "t"}, "ws-1") is True
    path, body, token = calls[0]
    assert path == "/rest/v1/rpc/report_program" and token == "t"
    assert body["ws"] == "ws-1" and body["device"] == "dev-1" and body["program"] == "pos" and body["version"]


def test_invoices_reports_as_invoices(monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "invoices")
    assert pc_report.program_id() == "invoices"


def test_nothing_from_source_or_without_a_log_in(monkeypatch):
    called = []
    monkeypatch.setattr(pr, "call", lambda *a, **k: called.append(a))
    monkeypatch.delenv("RIYESER_APP_EDITION", raising=False)
    monkeypatch.setattr("riyeser.edition.app_product", lambda: None)
    assert pc_report.report({"token": "t"}, "ws-1") is False
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    assert pc_report.report({}, "ws-1") is False and pc_report.report({"token": "t"}, "") is False
    assert not called


def test_an_older_database_or_no_connection_is_skipped(monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    monkeypatch.setattr("riyeser.account.device_id", lambda: "dev-1")

    def refuse(*a, **k):
        raise pr.ResetError(404, "Could not find the function public.report_program")
    monkeypatch.setattr(pr, "call", refuse)
    assert pc_report.report({"token": "t"}, "ws-1") is False
