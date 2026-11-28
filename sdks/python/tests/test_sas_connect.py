"""
Tests for sas-connect (stdlib only — no pytest required).

Run:
    python tests/run_tests.py
    # or, if pytest is installed:
    python -m pytest tests/ -q
"""

import hashlib
import hmac
import json
import os
import sys
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from sas_connect import SasClient, SasError, verify_webhook  # noqa: E402
from sas_connect.client import SasAgentClient  # noqa: E402

SECRET = "test_secret_abc"


def _sign(ts: int, body: str, secret: str = SECRET) -> str:
    return "sha256=" + hmac.new(
        secret.encode(), f"{ts}.{body}".encode(), hashlib.sha256
    ).hexdigest()


class TestWebhookVerification(unittest.TestCase):
    def setUp(self):
        self.ts = int(time.time())
        self.body = json.dumps({"event": "invoice.paid", "data": {"total": 89}})

    def test_valid_signature(self):
        headers = {"X-SAS-Timestamp": str(self.ts), "X-SAS-Signature": _sign(self.ts, self.body)}
        event = verify_webhook(self.body, headers, SECRET)
        self.assertIsNotNone(event)
        self.assertEqual(event["event"], "invoice.paid")
        self.assertEqual(event["data"]["total"], 89)

    def test_case_insensitive_headers(self):
        headers = {"x-sas-timestamp": str(self.ts), "x-sas-signature": _sign(self.ts, self.body)}
        self.assertIsNotNone(verify_webhook(self.body, headers, SECRET))

    def test_bad_signature_rejected(self):
        headers = {"X-SAS-Timestamp": str(self.ts), "X-SAS-Signature": "sha256=" + "0" * 64}
        self.assertIsNone(verify_webhook(self.body, headers, SECRET))

    def test_expired_timestamp_rejected(self):
        old = self.ts - 400
        headers = {"X-SAS-Timestamp": str(old), "X-SAS-Signature": _sign(old, self.body)}
        self.assertIsNone(verify_webhook(self.body, headers, SECRET))

    def test_future_timestamp_rejected(self):
        fut = self.ts + 400
        headers = {"X-SAS-Timestamp": str(fut), "X-SAS-Signature": _sign(fut, self.body)}
        self.assertIsNone(verify_webhook(self.body, headers, SECRET))

    def test_missing_secret_rejected(self):
        headers = {"X-SAS-Timestamp": str(self.ts), "X-SAS-Signature": _sign(self.ts, self.body)}
        self.assertIsNone(verify_webhook(self.body, headers, None))

    def test_missing_headers_rejected(self):
        self.assertIsNone(verify_webhook(self.body, {}, SECRET))

    def test_tampered_body_rejected(self):
        sig = _sign(self.ts, self.body)
        tampered = self.body.replace("89", "99")
        headers = {"X-SAS-Timestamp": str(self.ts), "X-SAS-Signature": sig}
        self.assertIsNone(verify_webhook(tampered, headers, SECRET))

    def test_bytes_body(self):
        headers = {"X-SAS-Timestamp": str(self.ts), "X-SAS-Signature": _sign(self.ts, self.body)}
        self.assertIsNotNone(verify_webhook(self.body.encode(), headers, SECRET))

    def test_tolerance_boundary(self):
        # exactly at the edge (300 s) → accepted; 301 s → rejected
        edge = self.ts - 300
        headers = {"X-SAS-Timestamp": str(edge), "X-SAS-Signature": _sign(edge, self.body)}
        self.assertIsNotNone(verify_webhook(self.body, headers, SECRET))
        beyond = self.ts - 301
        headers2 = {"X-SAS-Timestamp": str(beyond), "X-SAS-Signature": _sign(beyond, self.body)}
        self.assertIsNone(verify_webhook(self.body, headers2, SECRET))


class TestClientConstruction(unittest.TestCase):
    def test_requires_api_key(self):
        with self.assertRaises(ValueError):
            SasClient(api_key="")

    def test_base_url_trailing_slash_stripped(self):
        c = SasClient(api_key="k", base_url="http://x:4000/")
        self.assertEqual(c.base_url, "http://x:4000")

    def test_error_repr(self):
        err = SasError(401, "unauthorized", "Invalid API key")
        self.assertEqual(err.status, 401)
        self.assertEqual(err.code, "unauthorized")
        self.assertIn("Invalid API key", str(err))


class TestOfflineRequestBehaviour(unittest.TestCase):
    """Platform unreachable → SasError(503, platform_unreachable)."""

    def test_unreachable_platform(self):
        c = SasClient(api_key="k", base_url="http://127.0.0.1:1", timeout=1)
        with self.assertRaises(SasError) as ctx:
            c.check_access("1234567890")
        self.assertEqual(ctx.exception.code, "platform_unreachable")
        self.assertEqual(ctx.exception.status, 503)

    def test_agent_unreachable(self):
        a = SasAgentClient(agent_url="http://127.0.0.1:1", timeout=1)
        with self.assertRaises(SasError) as ctx:
            a.check_access("1234567890")
        self.assertEqual(ctx.exception.code, "agent_unreachable")


if __name__ == "__main__":
    unittest.main(verbosity=2)
