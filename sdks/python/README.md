# sas-connect (Python)

SDK oficial para conectar aplicaciones **Python** a [SAS Platform](../../../sas-platform).
Solo usa la biblioteca estándar — **cero dependencias**.

Soporta Flask, FastAPI, Django, scripts, cron jobs, etc.

## Instalación

```bash
pip install ./sdks/python          # desde el repo
# o publicado:  pip install sas-connect
```

## Uso directo (tu app conoce la API key)

```python
from sas_connect import SasClient, SasError

sas = SasClient(api_key="sas_test_...", base_url="http://localhost:4000")

# ¿Este cliente (RUC/cédula, id o email) tiene servicio activo?
access = sas.check_access("1792145876001")
if not access["allowed"]:
    if access["status"] == "grace":
        print(f"En gracia — quedan {access['daysUntilSuspension']} días")
    else:
        print("Servicio suspendido")
```

### Ejemplo con Flask

```python
from flask import Flask, request, jsonify, abort
from sas_connect import SasClient, verify_webhook

app = Flask(__name__)
sas = SasClient(api_key=os.environ["SAS_API_KEY"])

@app.get("/api/informe")
def informe():
    ruc = request.headers.get("X-Client-Id", "")
    access = sas.check_access(ruc)
    if not access["allowed"]:
        return jsonify(error="Servicio suspendido", access=access), 402
    return jsonify(ok=True, cliente=access.get("clientName"))

@app.post("/webhooks/sas")
def webhook():
    event = verify_webhook(request.get_data(), request.headers, os.environ["SAS_WEBHOOK_SECRET"])
    if event is None:
        return "invalid signature", 401
    print("Evento:", event["event"], event["data"])
    return "", 200
```

### Ejemplo con FastAPI

```python
from fastapi import FastAPI, Header, HTTPException
from sas_connect import SasClient

app = FastAPI()
sas = SasClient(api_key=os.environ["SAS_API_KEY"])

@app.get("/api/datos")
async def datos(x_client_id: str = Header(...)):
    access = sas.check_access(x_client_id)
    if not access["allowed"]:
        raise HTTPException(status_code=402, detail=access)
    return {"ok": True, "client": access["clientName"]}
```

## Uso con el SAS Agent (la API key queda fuera de tu código)

```python
from sas_connect import SasAgentClient

agent = SasAgentClient(agent_url="http://localhost:4500")
if not agent.has_access("1792145876001"):
    abort(402)
```

## API

| Método | Descripción |
|---|---|
| `check_access(identifier, plan_code=None)` | Decisión completa (`allowed`, `status`, `daysUntilSuspension`…) |
| `has_access(identifier)` | Solo `True`/`False` |
| `client(identifier)` | Ficha del cliente + suscripciones + facturas |
| `clients(search=None)` | Clientes suscritos a tu app |
| `plans()` | Planes publicados por tu app |
| `suspend(subscription_id, reason=None)` | **Corte** de servicio |
| `resume(subscription_id)` | Reanuda servicio |
| `heartbeat(metrics=None)` | Métricas al panel de monitoreo |
| `send_event(type, ...)` | Evento al feed de actividad |
| `verify_webhook(raw_body, headers, secret)` | Verificación HMAC-SHA256 (módulo) |

Errores: `SasError` con `.status`, `.code`, `.details`.

## Tests

```bash
cd sdks/python
python -m pytest tests/ -q      # si instalas pytest
# o sin pytest:
python tests/run_tests.py
```

## Licencia

MIT
