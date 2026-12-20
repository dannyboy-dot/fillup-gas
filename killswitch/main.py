"""Billing kill switch for Fill Up's Google Cloud project.

A Cloud Billing budget ($1) publishes to the Pub/Sub topic "fillup-budget". This function runs on each
message and, once spend is over the budget, unlinks billing from the project so nothing more can be charged.
Turn billing back on by hand in the Cloud Console after checking what happened.
"""
import base64
import json
import os


def _client():
    from google.cloud import billing_v1  # imported here so tests don't need the library
    return billing_v1.CloudBillingClient()


def stop_billing(cloud_event):
    data = json.loads(base64.b64decode(cloud_event.data["message"]["data"]))
    if float(data["costAmount"]) <= float(data["budgetAmount"]):
        return "under budget"
    name = f"projects/{os.environ['PROJECT_ID']}"
    client = _client()
    if not client.get_project_billing_info(name=name).billing_enabled:
        return "already disabled"
    client.update_project_billing_info(name=name, project_billing_info={"billing_account_name": ""})
    print(f"Billing disabled for {name}: cost {data['costAmount']} over budget {data['budgetAmount']}")
    return "billing disabled"
