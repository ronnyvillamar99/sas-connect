"""
HTTP client for SAS Platform's integrations API (stdlib only).

Every call authenticates with the ``X-API-Key`` header. The API key never
leaves your process; if you prefer to keep it out of the app entirely, run
the SAS Agent sidecar and use :class:`SasAgentClient` instead.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional

DEFAULT_BASE_URL = "http://localhost:4000"
DEFAULT_TIMEOUT = 10.0


class SasError(Exception):
    """Raised when the platform responds with an error or is unreachable."""

    def __init__(self, status: int, code: str, message: str, details: Any = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.details = details

    def __repr__(self) -> str:  # pragma: no cover
        return f"SasError(status={self.status}, code={self.code!r}, message={str(self)!r})"


class SasClient:
    """Client for SAS Platform.

    Parameters
    ----------
    api_key:
        API key of your application (``sas_…``), shown once when the app is
        registered in the SAS Platform panel.
    base_url:
        Platform base URL. Defaults to ``http://localhost:4000``.
    timeout:
        Per-request timeout in seconds (default 10).
    """

    def __init__(
        self,
        api_key: str,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = DEFAULT_TIMEOUT,
    ):
        if not api_key:
            raise ValueError("api_key is required")
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    # ── low level ────────────────────────────────────────────────────────
    def _request(
        self,
        method: str,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        query: Optional[Dict[str, Optional[str]]] = None,
    ) -> Any:
        url = f"{self.base_url}/api/v1/integrations{path}"
        if query:
            q = {k: v for k, v in query.items() if v}
            if q:
                url += ("&" if "?" in url else "?") + urllib.parse.urlencode(q)

        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("X-API-Key", self.api_key)
        req.add_header("Content-Type", "application/json")
        req.add_header("User-Agent", "sas-connect-python/1.0.0")

        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as res:
                raw = res.read().decode("utf-8")
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as exc:  # 4xx / 5xx
            raw = exc.read().decode("utf-8", errors="replace")
            try:
                payload = json.loads(raw)
                err = payload.get("error", {})
            except (json.JSONDecodeError, AttributeError):
                err = {}
            raise SasError(
                exc.code,
                err.get("code", "http_error"),
                err.get("message", f"HTTP {exc.code}"),
                err.get("details"),
            ) from None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise SasError(
                503,
                "platform_unreachable",
                f"Cannot reach SAS Platform at {self.base_url}: {exc}",
            ) from None

    # ── public API ───────────────────────────────────────────────────────
    def me(self) -> Dict[str, Any]:
        """App info + health (use as a connectivity test)."""
        return self._request("GET", "/me")

    def plans(self) -> Dict[str, Any]:
        """Plans published by your application."""
        return self._request("GET", "/plans")

    def clients(self, search: Optional[str] = None) -> Dict[str, Any]:
        """All clients subscribed to your application."""
        return self._request("GET", "/clients", query={"search": search})

    def businesses(
        self, search: Optional[str] = None, status: Optional[str] = None
    ) -> Dict[str, Any]:
        """List YOUR businesses (negocios) with their IDs.

        One row per business subscribed to this application:
        ``businessId`` (your code, e.g. ``NEG-1042``), ``subscriptionId``
        (target for suspend/resume), plan, status and access decision.
        """
        return self._request("GET", "/businesses", query={"search": search, "status": status})

    def business(self, identifier: str) -> Dict[str, Any]:
        """Full profile of ONE business by your code, RUC, email or SAS id:
        identity + plan + subscription status + recent invoices."""
        return self._request("GET", f"/businesses/{urllib.parse.quote(identifier)}")

    def sync_businesses(
        self, businesses: List[Dict[str, Any]], prune: bool = False
    ) -> Dict[str, Any]:
        """Bulk-push YOUR business list (upsert keyed by ``externalId``).

        Each row needs at least ``externalId`` (your UUID/ULID/code, ≤128
        chars), ``businessName`` and ``rucOrCedula``. Rows are validated
        individually — check ``errors[]`` in the response (partial success).
        ``prune=True`` marks synced-but-absent businesses as inactive.
        Max 1000 rows per call; chunk larger lists.
        """
        return self._request(
            "POST", "/businesses/sync", {"businesses": businesses, "prune": prune}
        )

    def suspend_business(
        self, identifier: str, reason: Optional[str] = None
    ) -> Dict[str, Any]:
        """Cut service using YOUR business code (``NEG-1042``), RUC or email."""
        return self._request(
            "POST",
            f"/businesses/{urllib.parse.quote(identifier)}/suspend",
            {"reason": reason or "Requested by application"},
        )

    def resume_business(self, identifier: str) -> Dict[str, Any]:
        """Restore service using YOUR business code."""
        return self._request(
            "POST", f"/businesses/{urllib.parse.quote(identifier)}/resume"
        )

    def client(self, identifier: str) -> Dict[str, Any]:
        """One client by id, RUC/CÉDULA or email."""
        return self._request("GET", f"/clients/{urllib.parse.quote(identifier)}")

    def check_access(self, identifier: str, plan_code: Optional[str] = None) -> Dict[str, Any]:
        """The core call: should this client have access right now?

        ``identifier`` accepts your own business code (``externalId``,
        e.g. ``NEG-1042``), client id, RUC/CÉDULA or email.
        Returns a dict with ``allowed``, ``status``, ``reason``,
        ``daysUntilSuspension``, ``nextInvoiceDate``, etc.
        """
        body: Dict[str, Any] = {"identifier": identifier}
        if plan_code:
            body["planCode"] = plan_code
        return self._request("POST", "/access", body)

    def has_access(self, identifier: str, plan_code: Optional[str] = None) -> bool:
        """Convenience wrapper returning just a boolean."""
        return bool(self.check_access(identifier, plan_code).get("allowed"))

    def suspend(self, subscription_id: str, reason: Optional[str] = None) -> Dict[str, Any]:
        """Cut service for a subscription."""
        return self._request(
            "POST",
            f"/subscriptions/{subscription_id}/suspend",
            {"reason": reason or "Requested by application"},
        )

    def resume(self, subscription_id: str) -> Dict[str, Any]:
        """Restore a suspended subscription."""
        return self._request("POST", f"/subscriptions/{subscription_id}/resume")

    def heartbeat(self, metrics: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """Report your app's version/metrics to the monitoring dashboard."""
        return self._request("POST", "/heartbeat", {"metrics": metrics})

    def send_event(
        self,
        event_type: str,
        client_id: Optional[str] = None,
        message: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Push a custom event to the platform activity feed."""
        return self._request(
            "POST",
            "/events",
            {
                "type": event_type,
                "clientId": client_id,
                "message": message,
                "metadata": metadata,
            },
        )


class SasAgentClient:
    """Client for the local SAS Agent sidecar (port 4500 by default).

    Use this when the API key must stay out of your application process —
    the agent holds it and your app talks plain HTTP to localhost.
    """

    def __init__(
        self,
        agent_url: str = "http://localhost:4500",
        agent_token: Optional[str] = None,
        timeout: float = DEFAULT_TIMEOUT,
    ):
        self.agent_url = agent_url.rstrip("/")
        self.agent_token = agent_token
        self.timeout = timeout

    def _request(
        self, method: str, path: str, body: Optional[Dict[str, Any]] = None
    ) -> Any:
        url = f"{self.agent_url}{path}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Content-Type", "application/json")
        if self.agent_token:
            req.add_header("X-Agent-Token", self.agent_token)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as res:
                raw = res.read().decode("utf-8")
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", errors="replace")
            try:
                err = json.loads(raw).get("error", {})
            except json.JSONDecodeError:
                err = {}
            raise SasError(exc.code, err.get("code", "agent_error"), err.get("message", raw)) from None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise SasError(503, "agent_unreachable", f"Cannot reach SAS Agent: {exc}") from None

    def health(self) -> Dict[str, Any]:
        return self._request("GET", "/health")

    def businesses(
        self, search: Optional[str] = None, status: Optional[str] = None
    ) -> Dict[str, Any]:
        path = "/v1/businesses"
        params = []
        if search:
            params.append(f"search={urllib.parse.quote(search)}")
        if status:
            params.append(f"status={urllib.parse.quote(status)}")
        if params:
            path += "?" + "&".join(params)
        return self._request("GET", path)

    def business(self, identifier: str) -> Dict[str, Any]:
        return self._request("GET", f"/v1/businesses/{urllib.parse.quote(identifier)}")

    def sync_businesses(
        self, businesses: List[Dict[str, Any]], prune: bool = False
    ) -> Dict[str, Any]:
        """Bulk-push YOUR business list through the local agent."""
        return self._request(
            "POST", "/v1/businesses/sync", {"businesses": businesses, "prune": prune}
        )

    def suspend_business(
        self, identifier: str, reason: Optional[str] = None
    ) -> Dict[str, Any]:
        return self._request(
            "POST",
            f"/v1/businesses/{urllib.parse.quote(identifier)}/suspend",
            {"reason": reason or "Requested by application"},
        )

    def resume_business(self, identifier: str) -> Dict[str, Any]:
        return self._request(
            "POST", f"/v1/businesses/{urllib.parse.quote(identifier)}/resume"
        )

    def check_access(self, identifier: str, plan_code: Optional[str] = None) -> Dict[str, Any]:
        body: Dict[str, Any] = {"identifier": identifier}
        if plan_code:
            body["planCode"] = plan_code
        return self._request("POST", "/v1/access", body)

    def has_access(self, identifier: str, plan_code: Optional[str] = None) -> bool:
        return bool(self.check_access(identifier, plan_code).get("allowed"))

    def client(self, identifier: str) -> Dict[str, Any]:
        return self._request("GET", f"/v1/clients/{urllib.parse.quote(identifier)}")

    def plans(self) -> Dict[str, Any]:
        return self._request("GET", "/v1/plans")

    def suspend(self, subscription_id: str, reason: Optional[str] = None) -> Dict[str, Any]:
        return self._request(
            "POST",
            f"/v1/subscriptions/{subscription_id}/suspend",
            {"reason": reason or "Requested by application"},
        )

    def resume(self, subscription_id: str) -> Dict[str, Any]:
        return self._request("POST", f"/v1/subscriptions/{subscription_id}/resume")

    def send_event(self, event_type: str, **kwargs: Any) -> Dict[str, Any]:
        return self._request("POST", "/v1/events", {"type": event_type, **kwargs})


# ── webhook verification ──────────────────────────────────────────────────
def verify_webhook(
    raw_body: bytes | str,
    headers: Dict[str, Any],
    secret: Optional[str],
    tolerance_seconds: int = 300,
) -> Optional[Dict[str, Any]]:
    """Verify an inbound SAS Platform webhook.

    Parameters
    ----------
    raw_body:
        The **raw** request body (bytes or str) — not a parsed dict.
    headers:
        Request headers (case-insensitive lookup is handled).
    secret:
        Your application's webhook secret (``webhookSecret`` from the panel).
    tolerance_seconds:
        Maximum accepted clock skew (default 300 s) to prevent replay.

    Returns
    -------
    dict with ``event``, ``timestamp`` and ``data`` — or ``None`` if the
    signature is invalid/expired.
    """
    if not secret:
        return None

    def _get(name: str) -> str:
        lowered = {str(k).lower(): v for k, v in headers.items()}
        v = lowered.get(name.lower(), "")
        if isinstance(v, (list, tuple)):
            v = v[0] if v else ""
        return str(v)

    ts_raw = _get("x-sas-timestamp")
    signature = _get("x-sas-signature")
    if not ts_raw or not signature:
        return None

    try:
        ts = int(float(ts_raw))
    except ValueError:
        return None

    if abs(int(time.time()) - ts) > tolerance_seconds:
        return None

    raw = raw_body.decode("utf-8") if isinstance(raw_body, bytes) else raw_body
    expected = "sha256=" + hmac.new(
        secret.encode("utf-8"), f"{ts}.{raw}".encode("utf-8"), hashlib.sha256
    ).hexdigest()

    if not hmac.compare_digest(expected, signature):
        return None

    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return None

    return {
        "event": parsed.get("event") or _get("x-sas-event"),
        "timestamp": datetime_iso(ts),
        "data": parsed.get("data", {}),
    }


def datetime_iso(ts: int) -> str:
    from datetime import datetime, timezone

    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
