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
| `check_access(identifier, plan_code=None)` | Decisión completa (`allowed`, `status`, `daysUntilSuspension`…). Acepta tu código de negocio `NEG-1042`, RUC, email o id |
| `has_access(identifier)` | Solo `True`/`False` |
| `businesses(search=None, status=None)` | **Tus negocios** con `businessId`, `subscriptionId`, plan, estado y acceso |
| `business(identifier)` | Perfil de un negocio: identidad + plan + suscripciones + facturas |
| `sync_businesses(rows, prune=False)` | **Bulk upsert** de tu lista (clave `externalId` = tu UUID/ULID, ≤1000/call, idempotente, éxito parcial con `errors[]`) |
| `suspend_business(identifier, reason=None)` | **Corte por tu código de negocio** (UUID o `NEG-…`) |
| `resume_business(identifier)` | Reanudación por tu código |
| `client(identifier)` | Ficha del cliente + suscripciones + facturas |
| `clients(search=None)` | Clientes suscritos a tu app |
| `plans()` | Planes publicados por tu app |
| `suspend(subscription_id, reason=None)` | Corte por `subscriptionId` |
| `resume(subscription_id)` | Reanudación por `subscriptionId` |
| `heartbeat(metrics=None)` | Métricas al panel de monitoreo |
| `send_event(type, ...)` | Evento al feed de actividad |
| `verify_webhook(raw_body, headers, secret)` | Verificación HMAC-SHA256 (módulo) |

Los mismos métodos `businesses` / `business` / `suspend_business` /
`resume_business` existen también en **`SasAgentClient`** (usan el agente
local en el puerto 4500).

Errores: `SasError` con `.status`, `.code`, `.details`.

### Ejemplo: comprobación por código + redirect (Flask)

```python
from flask import redirect, request

@app.get("/cliente")
def cliente():
    codigo = request.args.get("negocio", "")   # tu UUID o código
    access = sas.check_access(codigo)
    if not access["allowed"]:
        # tu portal de pagos / página de suspensión, con retorno
        return redirect(f"/suspendido?business={access.get('clientId','')}&return={request.full_path}")
    return f"Hola {access['clientName']} — plan {access['plan']}"
```

### Ejemplo: sincronizar la lista de negocios (upsert)

```python
result = sas.sync_businesses([
    {"externalId": "550e8400-e29b-41d4-a716-446655440001",   # tu UUID
     "businessName": "Ferretería El Tornillo S.A.",
     "rucOrCedula": "1712345678001",
     "address": "Av. República E7-12", "postalCode": "170135", "city": "Quito"},
])
print(result["created"], result["updated"], result["errors"])  # idempotente
```

Y al recibir el webhook `businesses.sync_requested`:

```python
@app.post("/webhooks/sas")
def webhook():
    event = verify_webhook(request.get_data(), request.headers, SECRET)
    if event is None:
        return "invalid", 401
    if event["event"] == "businesses.sync_requested":
        sas.sync_businesses(cargar_mis_negocios())   # responde con tu lista
    return "", 200
```

## Tests

```bash
cd sdks/python
python -m pytest tests/ -q      # si instalas pytest
# o sin pytest:
python tests/run_tests.py
```

## Licencia

MIT
