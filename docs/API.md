# 📡 SAS Connect — Referencia de API

Todos los endpoints expuestos por **el agente** (`:4500`) y por **la plataforma**
(`:4000/api/v1/integrations`). El contrato completo de la plataforma (dashboard incluido)
está en [`sas-platform/docs/API.md`](../../sas-platform/docs/API.md).

Autenticación:

| Quién | Cómo |
|---|---|
| Tu app → agente | `X-Agent-Token` (solo si definiste `SAS_AGENT_TOKEN`) |
| Agente/Tu app → plataforma | `X-API-Key: <tu-api-key>` |
| Plataforma → agente (webhooks) | firma `X-SAS-Signature` (HMAC-SHA256) |

---

## 1. Agente local (`http://localhost:4500`)

### `GET /health`

```json
{ "ok": true, "agent": "sas-connect", "version": "1.0.0",
  "platform": "http://localhost:4000", "platformStatus": "active/online",
  "time": "2026-01-15T12:00:00.000Z" }
```

### `GET /v1/me`
Información de tu aplicación + estado de salud.

### `GET /v1/plans`
```json
{ "items": [{ "_id": "…", "name": "Nimbus Pro", "code": "NIM-PRO",
  "price": 89, "currency": "USD", "billingCycle": "monthly",
  "graceDays": 7, "features": ["25 users"] }] }
```

### `GET /v1/clients?search=`
Clientes suscritos a tu aplicación.

### `GET /v1/businesses?search=&status=` — 🏪 tus negocios con sus IDs

Una fila por negocio de **esta** aplicación (suscrito o solo sincronizado),
con todo lo necesario para facturar, consultar y suspender:

```json
{
  "items": [{
    "businessId": "550e8400-e29b-41d4-a716-446655440001",
    "clientId": "65f0…",
    "subscriptionId": "65f1…",        // null si aún no tiene plan
    "businessName": "Comercial Andes S.A.",
    "rucOrCedula": "1792145876001",
    "plan": "Nimbus Pro",
    "price": 89, "currency": "USD", "billingCycle": "monthly",
    "graceDays": 7,
    "subscriptionStatus": "active",   // "none" si solo está sincronizado
    "nextInvoiceDate": "2026-12-04T00:00:00.000Z",
    "access": true, "accessReason": "ok",
    "subscribed": true
  }],
  "total": 1
}
```

`businessId` es **tu** clave primaria (UUID/ULID/código, ≤128 chars) — el mismo
valor que usas en acceso, suspensión y sync.

### `POST /v1/businesses/sync` — 📥 empujar tu lista de negocios (upsert)

Sincronización masiva idempotente **claveada por `externalId`** — máx. 1000
filas por llamada (trocea listas más largas):

```bash
curl -X POST http://localhost:4500/v1/businesses/sync \
  -H "Content-Type: application/json" \
  -d '{
    "prune": false,
    "businesses": [
      { "externalId": "550e8400-e29b-41d4-a716-446655440001",
        "businessName": "Ferretería El Tornillo S.A.",
        "rucOrCedula": "1712345678001",
        "address": "Av. República E7-12", "postalCode": "170135", "city": "Quito" }
    ]
  }'
```

```json
{ "ok": true, "received": 5, "valid": 3, "created": 3, "updated": 0,
  "pruned": 0, "errors": [{ "index": 3, "externalId": "…", "message": "…" }], "totalErrors": 2 }
```

- **Éxito parcial**: HTTP 200 siempre; filas inválidas van a `errors[]` con su
  `index`, el resto se aplica.
- **Idempotente**: re-enviar la misma lista → `created: 0, updated: N`.
- **Adopción**: si el RUC ya existe en el panel *sin* código, se le asigna el
  `externalId` entrante; si ya tiene otro código → `errors[]` (nunca secuestra).
- `prune: true` → los negocios sincronizados que desaparecieron pasan a
  `inactive` (nunca se borran; protegidos si tienen suscripción activa).

### `GET /v1/businesses/:identifier` — perfil de UN negocio

`:identifier` = tu código/UUID (`550e8400-…`), RUC, email o id SAS. Devuelve
identidad fiscal (razón social, dirección, CP…), suscripciones con plan/precio
y las últimas facturas.

### `POST /v1/businesses/:identifier/suspend` — ✂️ corte por TU código

```bash
curl -X POST http://localhost:4500/v1/businesses/NEG-1042/suspend \
  -H "Content-Type: application/json" \
  -d '{"reason":"No pago"}'
```

```json
{ "ok": true,
  "business": { "businessId": "NEG-1042", "name": "Comercial Andes S.A.", "clientId": "…" },
  "subscription": { "id": "…", "status": "suspended" } }
```

### `POST /v1/businesses/:identifier/resume` — ▶️ reanudación

### `GET /v1/clients/:identifier`
Ficha completa. `:identifier` acepta **id**, **RUC/CÉDULA** o **email**.

### `POST /v1/access` — ⭐ la llamada principal

`identifier` acepta **tu código de negocio** (`NEG-1042`), **RUC/CÉDULA**,
**email** o id SAS.

`identifier` acepta **tu código/UUID de negocio** (`550e8400-…`, `NEG-1042`),
**RUC/CÉDULA**, **email** o id SAS.

```bash
curl -s http://localhost:4500/v1/access \
  -H "Content-Type: application/json" \
  -d '{"identifier":"550e8400-e29b-41d4-a716-446655440001"}'
```

```json
{
  "allowed": true,
  "status": "active",
  "reason": "ok",
  "clientName": "Comercial Andes S.A.",
  "plan": "Nimbus Pro",
  "graceDays": 7,
  "daysUntilSuspension": 0,
  "nextInvoiceDate": "2026-02-15T00:00:00.000Z",
  "subscriptionId": "…"
}
```

| `status` | `allowed` | Significado |
|---|---|---|
| `active` | ✅ | Servicio normal |
| `grace` | ✅⚠️ | Venció — en período de gracia (`daysUntilSuspension` > 0) |
| `suspended` | ❌ | **Cortado** por gracia vencida o corte manual |
| `cancelled` | ❌ | Suscripción cancelada |
| `no_subscription` | ❌ | El cliente no tiene plan en esta app |
| `unknown_client` | ❌ | No existe ningún cliente con ese identificador |

### `POST /v1/businesses/:identifier/suspend` — ✂️ corte por TU código/UUID

```bash
curl -X POST http://localhost:4500/v1/businesses/550e8400-e29b-41d4-a716-446655440001/suspend \
  -H "Content-Type: application/json" \
  -d '{"reason":"No pago"}'
```

```json
{ "ok": true,
  "business": { "businessId": "550e8400-…", "name": "Ferretería El Tornillo S.A.", "clientId": "…" },
  "subscription": { "id": "…", "status": "suspended" } }
```

### `POST /v1/businesses/:identifier/resume` — ▶️ reanudación

### `POST /v1/subscriptions/:id/suspend` — ✂️ corte (por subscriptionId)

```bash
curl -X POST http://localhost:4500/v1/subscriptions/SUB_ID/suspend \
  -H "Content-Type: application/json" \
  -d '{"reason":"Abuso detectado"}'
```

### `POST /v1/subscriptions/:id/resume` — ▶️ reanudación

### `POST /v1/events` — registro en el feed de actividad

```bash
curl -X POST http://localhost:4500/v1/events \
  -H "Content-Type: application/json" \
  -d '{"type":"import_finished","message":"Importación masiva OK"}'
```

### `POST /v1/webhooks` — recepción de eventos de la plataforma

El agente verifica la firma (si configuraste `SAS_WEBHOOK_SECRET`) y, si definiste
`SAS_WEBHOOK_FORWARD_URL`, reenvía el evento a tu app con los mismos headers.

---

## 2. Plataforma directa (`http://localhost:4000/api/v1/integrations`)

Mismos recursos con `X-API-Key` (rate limit 120 req/min por key):

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/me` | App + salud |
| GET | `/plans` | Planes |
| GET | `/clients?search=` | Clientes suscritos |
| GET | `/clients/:identifier` | Detalle de cliente |
| GET | `/businesses?search=&status=` | **Negocios** de la app con sus IDs |
| GET | `/businesses/:identifier` | Perfil completo de un negocio |
| POST | `/access` | `{ identifier, planCode? }` → decisión |
| GET | `/businesses?search=&status=` | negocios con sus IDs (incl. sincronizados sin plan) |
| GET | `/businesses/:identifier` | perfil completo de un negocio |
| POST | `/businesses/sync` | `{ businesses[], prune? }` — **bulk upsert por `externalId`** |
| POST | `/businesses/:identifier/suspend` | `{ reason? }` — **corte por tu código/UUID** |
| POST | `/businesses/:identifier/resume` | – |
| POST | `/subscriptions/:id/suspend` | `{ reason? }` (por subscriptionId) |
| POST | `/subscriptions/:id/resume` | – |
| POST | `/heartbeat` | `{ agentVersion?, appVersion?, metrics? }` |
| POST | `/events` | `{ type, clientId?, message?, metadata? }` |

> **`identifier` acepta indistintamente:** tu código de negocio (`externalId` —
> UUID tipo `550e8400-…`, ULID o `NEG-1042`, ≤128 chars), RUC/CÉDULA, email o el
> id interno de SAS.

### Ejemplo sin SDK (cualquier lenguaje)

```bash
curl -s -X POST http://localhost:4000/api/v1/integrations/access \
  -H "X-API-Key: $SAS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"identifier":"0992745861002"}'
```

```python
# Python sin SDK
import json, urllib.request

req = urllib.request.Request(
    "http://localhost:4000/api/v1/integrations/access",
    data=json.dumps({"identifier": "0992745861002"}).encode(),
    headers={"X-API-Key": "...", "Content-Type": "application/json"},
    method="POST",
)
print(json.load(urllib.request.urlopen(req)))
```

---

## 3. Errores

Toda respuesta de error tiene la forma:

```json
{ "error": { "code": "unauthorized", "message": "Invalid API key" } }
```

| HTTP | `code` | Causa |
|---|---|---|
| 400 | `bad_request` / `validation_failed` | Cuerpo inválido |
| 401 | `unauthorized` | API key ausente/inválida o token local malo |
| 404 | `not_found` | Recurso inexistente |
| 409 | `conflict` | Estado impide la operación (ej. plan con suscripciones) |
| 429 | `rate_limited` | Demasiadas peticiones |
| 503 | `platform_unreachable` | El agente/SDK no alcanza la plataforma |
