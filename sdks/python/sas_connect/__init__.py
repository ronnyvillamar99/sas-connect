"""
sas-connect — SAS Platform SDK for Python.

Connect any Python application (Flask, FastAPI, Django, scripts…) to
SAS Platform: access checks, service cut/resume, heartbeat and signed
webhooks. Uses only the standard library (urllib), so there are zero
dependencies.

Quick start
-----------
    from sas_connect import SasClient

    sas = SasClient(api_key="sas_test_...")
    access = sas.check_access("1792145876001")
    if not access["allowed"]:
        abort(402, "Servicio suspendido")

Webhooks
--------
    from sas_connect import verify_webhook

    event = verify_webhook(raw_body, headers, secret)
    if event is None:
        return "invalid signature", 401
    print(event["event"], event["data"])
"""

from .client import SasAgentClient, SasClient, SasError, verify_webhook

__version__ = "1.0.0"
__all__ = ["SasClient", "SasAgentClient", "SasError", "verify_webhook", "__version__"]
