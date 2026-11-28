# 🔏 Webhooks — Plataforma → Tu aplicación

Cuando ocurren eventos de facturación o suscripción, SAS Platform hace un
`POST` a la **Webhook URL** que configuraste en la aplicación (panel →
*Aplicaciones → Configuración de integración*).

## Eventos

| Evento | Cuándo |
|---|---|
| `invoice.created` | Se generó la factura del período |
| `invoice.paid` | Factura marcada como pagada |
| `invoice.overdue` | Factura vencida (entra en gracia) |
| `subscription.suspended` | **Corte de servicio** (gracia vencida o manual) |
| `subscription.resumed` | Servicio reanudado (pago o manual) |
| `subscription.cancelled` | Suscripción cancelada |

## Payload

```json
{
  "event": "subscription.suspended",
  "timestamp": "2026-01-15T12:00:00.000Z",
  "data": {
    "subscriptionId": "…",
    "clientId": "…",
    "reason": "grace_period_expired",
    "invoiceNumber": "FAC-2026-0042"
  }
}
```

## Headers

```
Content-Type: application/json
X-SAS-Event: subscription.suspended
X-SAS-Timestamp: 1768478400          ← unix seconds
X-SAS-Signature: sha256=<hex HMAC>   ← HMAC-SHA256(secret, "${timestamp}.${rawBody}")
```

## Reglas de verificación (OBLIGATORIO)

1. Lee el **body crudo** (no lo parsee antes).
2. Calcula `HMAC-SHA256(webhookSecret, timestamp + "." + body)` en hex.
3. Compara con `X-SAS-Signature` usando comparación de tiempo constante.
4. Rechaza si `|ahora − timestamp| > 300 s` (anti-replay).
5. Responde `2xx` rápido; procesa en background si es lento.

La plataforma reintenta **3 veces** (inmediato, +1 min, +5 min) si no recibe 2xx.

## Verificación

### Node.js / TypeScript (SDK `sas-connect`)

```js
const express = require("express");
const { verifyWebhook } = require("sas-connect");

const app = express();
// ¡El body debe llegar CRUDO!
app.post("/webhooks/sas", express.raw({ type: "*" }), (req, res) => {
  const event = verifyWebhook(req.body, req.headers, process.env.SAS_WEBHOOK_SECRET);
  if (!event) return res.sendStatus(401);

  switch (event.event) {
    case "subscription.suspended":
      disableUser(event.data.clientId);   // tu lógica de corte
      break;
    case "invoice.paid":
      enableUser(event.data.clientId);
      break;
  }
  res.sendStatus(200);
});
```

### Python (SDK `sas-connect`)

```python
from flask import Flask, request
from sas_connect import verify_webhook

@app.post("/webhooks/sas")
def webhook():
    event = verify_webhook(request.get_data(), request.headers, SECRET)
    if event is None:
        return "invalid signature", 401
    print(event["event"], event["data"])
    return "", 200
```

### Cualquier lenguaje (pseudocódigo)

```
expected = "sha256=" + hmac_sha256_hex(secret, timestamp + "." + raw_body)
assert timing_safe_equal(expected, headers["X-SAS-Signature"])
assert abs(now_unix - int(headers["X-SAS-Timestamp"])) <= 300
```

## Recibiendo webhooks detrás de NAT / sin IP pública

Si tu app no expone un endpoint público, usa el **agente**:

1. Deja vacía la Webhook URL en el panel, **o** apúntala al agente si está expuesto.
2. Configura en el agente:
   ```env
   SAS_WEBHOOK_SECRET=tu-secret
   SAS_WEBHOOK_FORWARD_URL=http://localhost:3000/webhooks/sas
   ```
3. El agente verifica la firma y reenvía el evento a tu app con los mismos headers.
