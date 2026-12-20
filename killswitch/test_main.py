import base64
import json
from types import SimpleNamespace

import pytest

import main


def event(cost, budget):
    payload = base64.b64encode(json.dumps({"costAmount": cost, "budgetAmount": budget, "currencyCode": "USD"}).encode())
    return SimpleNamespace(data={"message": {"data": payload.decode()}})


class FakeClient:
    def __init__(self, enabled=True):
        self.enabled = enabled
        self.updates = []

    def get_project_billing_info(self, name):
        return SimpleNamespace(billing_enabled=self.enabled, name=name)

    def update_project_billing_info(self, name, project_billing_info):
        self.updates.append((name, project_billing_info))


@pytest.fixture
def client(monkeypatch):
    c = FakeClient()
    monkeypatch.setenv("PROJECT_ID", "fillup-gas")
    monkeypatch.setattr(main, "_client", lambda: c)
    return c


def test_over_budget_disables_billing(client):
    assert main.stop_billing(event(1.20, 1.00)) == "billing disabled"
    assert client.updates == [("projects/fillup-gas", {"billing_account_name": ""})]


def test_under_budget_does_nothing(client):
    assert main.stop_billing(event(0.40, 1.00)) == "under budget"
    assert client.updates == []


def test_already_disabled_is_noop(client):
    client.enabled = False
    assert main.stop_billing(event(2.0, 1.0)) == "already disabled"
    assert client.updates == []
