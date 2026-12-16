#!/usr/bin/env python3
"""Opt-in signed-session beta regression against Money Reboot's existing beta.
Requires two dedicated, confirmed, empty test accounts supplied interactively.
Never create accounts, send messages, use real data or invoke Stripe checkout.
Run: python tests/signed_beta_api.py --run
"""
import argparse
import getpass
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AUTH = (ROOT / "auth.js").read_text()
URL = re.search(r'const URL = "([^"]+)"', AUTH).group(1)
KEY = re.search(r'const KEY = "([^"]+)"', AUTH).group(1)
ORIGIN = "https://money-reboot-demo.onrender.com"
TABLE = "/rest/v1/money_reboot_documents"
DOCUMENT = {"tx": [], "budget": {}, "goal": [], "debt": [], "sub": [], "assets": [],
            "bills": [], "billPaid": {}, "review": {}, "paycheckPlans": []}


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def request(method, path, token=None, body=None, returning=False):
    headers = {"apikey": KEY, "Content-Type": "application/json", "Origin": ORIGIN}
    if token:
        headers["Authorization"] = "Bearer " + token
    if returning:
        headers["Prefer"] = "return=representation"
    req = urllib.request.Request(URL + path, method=method, headers=headers,
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            return res.status, json.loads(res.read() or "null")
    except urllib.error.HTTPError as exc:
        # Never print response bodies, tokens, passwords, emails or documents.
        return exc.code, None


def sign_in(email, password):
    status, data = request("POST", "/auth/v1/token?grant_type=password",
                           body={"email": email, "password": password})
    check(status == 200 and data and data.get("access_token"), "Dedicated test login failed")
    token = data["access_token"]
    status, user = request("GET", "/auth/v1/user", token)
    check(status == 200 and user.get("id") and user.get("email_confirmed_at")
          and user.get("is_anonymous") is not True, "Test identity not explicitly verified")
    return token, user["id"]


def query(owner, revision=None):
    fields = {"user_id": "eq." + owner, "select": "user_id,revision,created_at"}
    if revision is not None:
        fields["revision"] = "eq." + str(revision)
    return TABLE + "?" + urllib.parse.urlencode(fields)


def run(a, b):
    ta, ua = a
    tb, ub = b
    check(ua != ub, "Two different confirmed accounts required")
    for token, owner in (a, b):
        status, data = request("GET", query(owner), token)
        check(status == 200 and data == [], "Refusing to write: test account is not empty")
    created = None
    try:
        status, rows = request("POST", TABLE, ta, {"user_id": ua, "payload": DOCUMENT}, True)
        check(status == 201 and isinstance(rows, list) and len(rows) == 1, "Owner insert failed")
        created = rows[0]
        check(created.get("user_id") == ua and created.get("revision") == 1, "Unexpected owner or revision")
        status, rows = request("GET", query(ua), tb)
        check(status == 200 and rows == [], "Cross-account read permitted")
        status, rows = request("PATCH", query(ua), tb, {"payload": DOCUMENT}, True)
        check(status == 200 and rows == [], "Cross-account update permitted")
        status, rows = request("DELETE", query(ua), tb, returning=True)
        check(status == 200 and rows == [], "Cross-account deletion permitted")
        status, _ = request("POST", TABLE, tb, {"user_id": ua, "payload": DOCUMENT}, True)
        check(status in (401, 403), "Forged owner insert was not denied")
        status, rows = request("GET", query(ua), ta)
        check(status == 200 and len(rows) == 1 and rows[0]["revision"] == 1, "Owner row changed")
        status, rows = request("PATCH", query(ua, 1), ta, {"payload": DOCUMENT}, True)
        check(status == 200 and len(rows) == 1 and rows[0]["revision"] == 2, "Owner revision update failed")
        created = rows[0]
        status, rows = request("PATCH", query(ua, 1), ta, {"payload": DOCUMENT}, True)
        check(status == 200 and rows == [], "Stale revision update permitted")
        status, _ = request("GET", query(ua))
        check(status in (401, 403), "Anonymous document access not denied")
        for token, _ in (a, b):
            status, data = request("POST", "/functions/v1/money-reboot-billing", token, {"action": "status"})
            check(status == 200 and data.get("environment") == "test" and
                  data.get("monthlyCents") == {"basic": 699, "plus": 1199},
                  "Authenticated billing status or test pricing mismatch")
        print("PASS: signed account isolation, owner revisions and authenticated sandbox billing status")
    finally:
        if created is not None:
            # Only delete the exact synthetic document version created by this run.
            path = query(ua, created["revision"]) + "&created_at=eq." + urllib.parse.quote(created["created_at"], safe="")
            status, rows = request("DELETE", path, ta, returning=True)
            check(status == 200 and isinstance(rows, list) and len(rows) == 1,
                  "Synthetic cleanup not confirmed; inspect the dedicated account manually")
            print("Synthetic fixture removed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", action="store_true", help="Explicitly enable synthetic writes to two dedicated empty beta accounts")
    args = parser.parse_args()
    if not args.run:
        parser.print_help()
        return
    check(sys.stdin.isatty() and sys.stderr.isatty(), "Run interactively in a private terminal; never pass credentials via logs or arguments")
    print("Use ONLY two approved, confirmed, dedicated test accounts. No payment will start.")
    identities = []
    try:
        for label in ("A", "B"):
            email = input(f"Dedicated beta account {label} email: ").strip()
            password = getpass.getpass("Password (not echoed): ")
            identities.append(sign_in(email, password))
            del password
        run(*identities)
    finally:
        for token, _ in identities:
            request("POST", "/auth/v1/logout?scope=local", token)


if __name__ == "__main__":
    main()
