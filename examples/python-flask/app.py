"""
Ejemplo: Flask + sas-connect (Python)

    pip install flask ../../sdks/python
    python app.py

Rutas:
    GET  /api/informe     → protegida: requiere cliente activo (header x-client-id)
    POST /webhooks/sas    → recibe eventos firmados de la plataforma
"""

import os

from flask import Flask, jsonify, request
from sas_connect import SasClient, SasError, verify_webhook

app = Flask(__name__)

sas = SasClient(
    api_key=os.environ.get("SAS_API_KEY", "sas_test_..."),
    base_url=os.environ.get("SAS_PLATFORM_URL", "http://localhost:4000"),
)
WEBHOOK_SECRET = os.environ.get("SAS_WEBHOOK_SECRET", "")


@app.get("/api/informe")
def informe():
    """Protegido: 402 si el cliente no tiene servicio activo."""
    identifier = request.headers.get("X-Client-Id", "")
    if not identifier:
        return jsonify(error="Falta el header x-client-id"), 400

    try:
        access = sas.check_access(identifier)
    except SasError as exc:
        return jsonify(error=str(exc), code=exc.code), 503

    if not access["allowed"]:
        return jsonify(error="Servicio suspendido", access=access), 402

    if access["status"] == "grace":
        print(f"[aviso] {access['clientName']} en gracia, {access['daysUntilSuspension']} días")

    return jsonify(ok=True, client=access.get("clientName"), plan=access.get("plan"))


@app.get("/api/planes")
def planes():
    try:
        return jsonify(sas.plans())
    except SasError as exc:
        return jsonify(error=str(exc)), 503


@app.post("/webhooks/sas")
def webhook():
    """Verificación HMAC-SHA256 con ventana anti-replay de 300 s."""
    event = verify_webhook(request.get_data(), request.headers, WEBHOOK_SECRET)
    if event is None:
        return "invalid signature", 401
    print(f"[webhook] {event['event']}: {event['data']}")
    return "", 200


if __name__ == "__main__":
    print("Flask example → http://localhost:5000")
    print("  GET  /api/informe  (header x-client-id: <ruc>)")
    print("  POST /webhooks/sas")
    app.run(port=5000, debug=True)
