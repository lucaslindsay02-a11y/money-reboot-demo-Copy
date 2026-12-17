"""Local-only mocks for the opt-in read-only paid QA workflow."""
import contextlib
import io
import unittest
import urllib.error
import urllib.request
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from . import signed_beta_api as qa


class SignedPaidQA(unittest.TestCase):
    A = ("token-A", "owner-A")
    B = ("token-B", "owner-B")

    def setUp(self):
        self.revoked = set()
        self.calls = []
        self.cross_leak = None
        self.family_override = None
        self.duplicate_checkout = False
        self.signout_failure = False
        self.period = "2027-01-01T00:00:00+00:00"

    def api(self, method, path, token=None, body=None, returning=False):
        self.calls.append((method, path, token, body))
        if path.startswith("/auth/v1/logout"):
            if self.signout_failure:
                return 500, None
            self.revoked.add(token)
            return 204, None
        active = token in ("token-A", "token-B") and token not in self.revoked
        owner = dict([self.A, self.B]).get(token)
        if path == qa.SESSION_GATE:
            return 200, active
        if path == qa.BILLING:
            if not active:
                return 401, None
            assert body == {"action": "status"}
            family = token == self.A[0]
            if self.family_override is not None:
                family = self.family_override
            return 200, {"environment": "test", "membership": "plus", "billingState": "active",
                         "canStartCheckout": self.duplicate_checkout, "canOpenPortal": True,
                         "closurePending": False, "monthlyCents": {"basic": 699, "plus": 1199},
                         "familyMonthlyCents": 299, "familyMembership": family,
                         "expiresAt": self.period}
        assert method == "GET" and body is None
        parsed = urlsplit(path)
        args = parse_qs(parsed.query)
        assert "payload" not in args["select"][0]
        requested = args["user_id"][0][3:]
        if not active:
            return 401, None
        if requested != owner and self.cross_leak != parsed.path:
            return 200, []
        if parsed.path == qa.TABLE:
            return 200, [{"user_id": requested, "revision": 2, "created_at": "synthetic"}]
        if parsed.path == qa.MEMBERSHIP:
            return 200, [{"user_id": requested, "plan": "plus", "status": "active",
                          "billing_mode": "test", "current_period_end": self.period}]
        raise AssertionError("Unexpected operation")

    def run_readonly(self):
        with patch.object(qa, "request", side_effect=self.api), contextlib.redirect_stdout(io.StringIO()):
            qa.read_only_paid(self.A, self.B)

    def test_checks_both_existing_accounts_without_writes(self):
        self.run_readonly()
        self.assertTrue(all(m == "GET" or p in (qa.BILLING, qa.SESSION_GATE) for m, p, _, _ in self.calls))
        for token, _ in (self.A, self.B):
            self.assertIn(("POST", qa.BILLING, token, {"action": "status"}), self.calls)

    def test_detects_both_kinds_of_cross_account_leak(self):
        for table in (qa.TABLE, qa.MEMBERSHIP):
            self.cross_leak = table
            with self.assertRaisesRegex(RuntimeError, "Cross-account"):
                self.run_readonly()

    def test_requires_expected_family_and_duplicate_checkout_guard(self):
        self.family_override = False
        with self.assertRaisesRegex(RuntimeError, "Family entitlement"):
            self.run_readonly()
        self.family_override = None
        self.duplicate_checkout = True
        with self.assertRaisesRegex(RuntimeError, "duplicate-checkout"):
            self.run_readonly()

    def test_requires_different_verified_identities(self):
        with patch.object(qa, "request", side_effect=self.api):
            with self.assertRaisesRegex(RuntimeError, "Two different"):
                qa.read_only_paid(self.A, self.A)
        self.assertEqual([], self.calls)

    def test_session_revocation_checks_gate_documents_billing(self):
        with patch.object(qa, "request", side_effect=self.api):
            qa.revoke_local_session(self.A)
        self.assertEqual({self.A[0]}, self.revoked)
        self.assertIn(("POST", qa.BILLING, self.A[0], {"action": "status"}), self.calls)
        self.assertIn(("POST", qa.SESSION_GATE, self.A[0], {}), self.calls)
        self.assertIn(("GET", qa.membership_query(self.A[1]), self.A[0], None), self.calls)

    def test_failed_logout_cannot_report_success(self):
        self.signout_failure = True
        with patch.object(qa, "request", side_effect=self.api), self.assertRaisesRegex(RuntimeError, "not confirmed"):
            qa.revoke_local_session(self.A)

    def test_session_still_current_after_logout_is_rejected(self):
        def broken(method, path, token=None, body=None, returning=False):
            if path.startswith("/auth/v1/logout"):
                return 204, None
            return self.api(method, path, token, body, returning)
        with patch.object(qa, "request", side_effect=broken), self.assertRaisesRegex(RuntimeError, "remains current"):
            qa.revoke_local_session(self.A)


    def test_nonfictional_identity_denied_before_network(self):
        for email in ("person@example.com", "test@moneyreboot.example.invalid.evil",
                      "test@moneyreboot.example.invalid\n", "@moneyreboot.example.invalid"):
            with patch.object(qa, "request") as request:
                with self.assertRaisesRegex(RuntimeError, "fictional"):
                    qa.sign_in(email, "synthetic-password")
                request.assert_not_called()
        self.assertTrue(qa.fictional_email("QA+test@moneyreboot.example.invalid"))

    def test_transport_refuses_redirects_without_forwarding_credentials(self):
        handler = qa.NoRedirect()
        original = urllib.request.Request(qa.URL + "/auth/v1/user",
                                          headers={"Authorization": "Bearer synthetic"})
        for code in (301, 302, 303, 307, 308):
            self.assertIsNone(handler.redirect_request(
                original, None, code, "redirect", {}, "https://other.example/"))
        self.assertTrue(any(isinstance(h, qa.NoRedirect) for h in qa.OPENER.handlers))
        with patch.object(qa.OPENER, "open", side_effect=urllib.error.HTTPError(
                original.full_url, 302, "redirect", {}, None)) as open_request:
            self.assertEqual((302, None), qa.request("GET", "/auth/v1/user", "synthetic"))
            self.assertEqual(1, open_request.call_count)

    def test_revoked_membership_leak_is_rejected(self):
        def broken(method, path, token=None, body=None, returning=False):
            if path == qa.membership_query(self.A[1]) and token in self.revoked:
                return 200, [{"user_id": self.A[1]}]
            return self.api(method, path, token, body, returning)
        with patch.object(qa, "request", side_effect=broken):
            with self.assertRaisesRegex(RuntimeError, "retained membership"):
                qa.revoke_local_session(self.A)


if __name__ == "__main__":
    unittest.main()
