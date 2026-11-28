"""
Ejemplo: FastAPI + sas-connect (Python)

    pip install fastapi uvicorn ../../sdks/python
    uvicorn app:app --port 8000

Rutas:
    GET  /api/datos      → protegida: requiere cliente activo
    GET  /api/clientes   → lista clientes suscritos (vía agente)
    POST /webhooks/sas   → eventos firmados
"""

import os

from fastapi import FastAPI, Header, HTTPException, Request
from sas_connect import SasAgentClient, SasError, verify_webhook

app = FastAPI(title="SAS Connect + FastAPI example")

# Usamos el AGENTE local: la API key nunca está en este proceso.
agent = SasAgentClient(
    agent_url=os.environ.get("SAS_AGENT_URL", "http://localhost:4500"),
    agent_token=os.environ.get("SAS_AGENT_TOKEN"),
)
WEBHOOK_SECRET = os.environ.get("SAS_WEBHOOK_SECRET", "")


@app.get("/api/datos")
def datos(x_client_id: str = Header(..., alias="x-client-id")):
    try:
        access = agent.check_access(x_client_id)
    except SasError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    if not access.get("allowed"):
        raise HTTPException(status_code=402, detail=access)

    return {
        "ok": True,
        "client": access.get("clientName"),
        "plan": access.get("plan"),
        "status": access.get("status"),
    }


@app.get("/api/clientes")
def clientes():
    try:
        return agent.plans()
    except SasError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@app.post("/webhooks/sas")
async def webhook(request: Request):
    raw = await request.body()
    event = verify_webhook(raw, dict(request.headers), WEBHOOK_SECRET)
    if event is None:
        raise HTTPException(status_code=401, detail="invalid signature")
    print(f"[webhook] {event['event']}: {event['data']}")
    return {"ok": True}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
