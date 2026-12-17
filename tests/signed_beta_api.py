#!/usr/bin/env python3
"""Opt-in signed-session beta regression against Money Reboot's existing beta.
Requires two dedicated, confirmed fictional QA accounts supplied interactively.
Never create accounts, send messages, use real data or invoke Stripe checkout.
Read-only paid fixtures: python tests/signed_beta_api.py --read-only-paid
Empty disposable fixtures: python tests/signed_beta_api.py --run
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
MEMBERSHIP = "/rest/v1/money_reboot_memberships"
BILLING = "/functions/v1/money-reboot-billing"
SESSION_GATE = "/rest/v1/rpc/money_reboot_has_current_session"
DOCUMENT = {"tx": [], "budget": {}, "goal": [], "debt": [], "sub": [], "assets": [],
            "bills": [], "billPaid": {}, "review": {}, "paycheckPlans": []}


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never forward QA passwords, bearer tokens or API keys to a redirect."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


OPENER = urllib.request.build_opener(NoRedirect())


def fictional_email(email):
    return bool(re.fullmatch(r"[A-Za-z0-9._+-]+@moneyreboot\.example\.invalid", email, re.IGNORECASE))


def request(method, path, token=None, body=None, returning=False):
    headers = {"apikey": KEY, "Content-Type": "application/json", "Origin": ORIGIN}
    if token:
        headers["Authorization"] = "Bearer " + token
    if returning:
        headers["Prefer"] = "return=representation"
    req = urllib.request.Request(URL + path, method=method, headers=headers,
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with OPENER.open(req, timeout=20) as res:
            return res.status, json.loads(res.read() or "null")
    except urllib.error.HTTPError as exc:
        # Never print response bodies, tokens, passwords, emails or documents.
        return exc.code, None


def sign_in(email, password):
    check(fictional_email(email), "Only dedicated fictional Money Reboot QA identities are permitted")
    status, data = request("POST", "/auth/v1/token?grant_type=password",
                           body={"email": email, "password": password})
    check(status == 200 and data and data.get("access_token"), "Dedicated test login failed")
    token = data["access_token"]
    try:
        status, user = request("GET", "/auth/v1/user", token)
        check(status == 200 and isinstance(user, dict) and user.get("id") and user.get("email_confirmed_at")
              and user.get("is_anonymous") is not True
              and str(user.get("email", "")).casefold() == email.casefold(), "Test identity not explicitly verified")
        return token, user["id"]
    except Exception:
        status, _ = request("POST", "/auth/v1/logout?scope=local", token)
        check(status in (200, 204), "Unverified QA session revocation not confirmed")
        raise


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



def membership_query(owner):
    return MEMBERSHIP + "?" + urllib.parse.urlencode(
        {"user_id": "eq." + owner, "select": "user_id,plan,status,billing_mode,current_period_end"})


def read_only_paid(a, b):
    """Verify existing, nonempty QA accounts without reading financial payloads or writing rows."""
    check(a[1] != b[1], "Two different confirmed accounts required")
    for identity, other, expect_family in ((a, b, True), (b, a, False)):
        token, owner = identity
        status, current = request("POST", SESSION_GATE, token, {})
        check(status == 200 and current is True, "Active session not verified")
        status, rows = request("GET", query(owner), token)
        check(status == 200 and isinstance(rows, list) and len(rows) == 1
              and rows[0].get("user_id") == owner and isinstance(rows[0].get("revision"), int)
              and rows[0]["revision"] > 0, "Own existing QA fixture not visible")
        status, rows = request("GET", query(other[1]), token)
        check(status == 200 and rows == [], "Cross-account document read permitted")
        status, rows = request("GET", membership_query(owner), token)
        check(status == 200 and isinstance(rows, list) and len(rows) == 1
              and rows[0].get("user_id") == owner and rows[0].get("plan") == "plus"
              and rows[0].get("status") == "active" and rows[0].get("billing_mode") == "test",
              "Own sandbox membership not visible")
        period = rows[0].get("current_period_end")
        status, rows = request("GET", membership_query(other[1]), token)
        check(status == 200 and rows == [], "Cross-account membership read permitted")
        # Deliberately send no customer, account, subscription or checkout identifier.
        status, state = request("POST", BILLING, token, {"action": "status"})
        check(status == 200 and isinstance(state, dict) and state.get("environment") == "test"
              and state.get("membership") == "plus" and state.get("billingState") == "active"
              and state.get("canStartCheckout") is False and state.get("canOpenPortal") is True
              and state.get("closurePending") is False
              and state.get("monthlyCents") == {"basic": 699, "plus": 1199}
              and state.get("familyMonthlyCents") == 299 and state.get("expiresAt") == period,
              "Authenticated billing state, duplicate-checkout guard or pricing mismatch")
        family = state.get("familyMembership")
        check(family is True if expect_family else family is None or family is False,
              "Family entitlement does not match the verified QA subscription")
    for path in (query(a[1]), membership_query(a[1])):
        status, rows = request("GET", path)
        check(status in (401, 403) or (status == 200 and rows == []), "Anonymous access permitted")
    status, _ = request("POST", BILLING, body={"action": "status"})
    check(status in (401, 403), "Unauthenticated billing status permitted")
    print("PASS: both signed accounts, owner-only document and membership reads, exact paid tier and Family entitlement, duplicate-checkout and anonymous guards")


def revoke_local_session(identity):
    token, owner = identity
    status, _ = request("POST", "/auth/v1/logout?scope=local", token)
    check(status in (200, 204), "Local sign-out not confirmed")
    status, value = request("POST", SESSION_GATE, token, {})
    check(status in (401, 403) or (status == 200 and value is False),
          "Revoked session remains current")
    status, rows = request("GET", query(owner), token)
    check(status in (401, 403) or (status == 200 and rows == []),
          "Revoked session retained document access")
    status, rows = request("GET", membership_query(owner), token)
    check(status in (401, 403) or (status == 200 and rows == []),
          "Revoked session retained membership access")
    status, _ = request("POST", BILLING, token, {"action": "status"})
    check(status in (401, 403), "Revoked session retained billing access")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--run", action="store_true", help="Explicitly enable synthetic writes to two dedicated empty beta accounts")
    mode.add_argument("--read-only-paid", action="store_true",
                      help="Check existing fictional Plus+Family (A) and Plus-only (B) accounts without writing records")
    args = parser.parse_args()
    if not args.run and not args.read_only_paid:
        parser.print_help()
        return
    check(sys.stdin.isatty() and sys.stderr.isatty(), "Run interactively in a private terminal; never pass credentials via logs or arguments")
    print("Use ONLY two approved, confirmed, dedicated test accounts. No payment will start.")
    identities = []
    try:
        for label in ("A", "B"):
            email = input(f"Dedicated beta account {label} email: ").strip()
            check(fictional_email(email),
                  "Both QA modes accept only fictional Money Reboot QA identities")
            password = getpass.getpass("Password (not echoed): ")
            identities.append(sign_in(email, password))
            del password
        if args.read_only_paid:
            read_only_paid(*identities)
        else:
            run(*identities)
    finally:
        cleanup_errors = []
        for identity in identities:
            try:
                revoke_local_session(identity)
            except Exception:
                cleanup_errors.append("Local session revocation not confirmed")
        check(not cleanup_errors, "One or more QA sessions need manual revocation")


if __name__ == "__main__":
    main()

