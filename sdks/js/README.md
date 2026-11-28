# sas-connect (JavaScript / TypeScript)

SDK para conectar apps **Node.js / TypeScript** a [SAS Platform](../../../sas-platform):
cliente directo, middleware de Express y verificación de webhooks.

## Instalación

```bash
npm install sas-connect        # publicado
# o desde el repo:
npm install ../sdks/js
```

Requisito: Node ≥ 18 (usa `fetch` global). `express` es peer dependency **opcional**
(solo lo necesitas si usas el middleware).

## Cliente directo

```ts
import { SasClient, SasError } from "sas-connect";

const sas = new SasClient({
  apiKey: process.env.SAS_API_KEY!,     // la key que te dio el panel
  baseUrl: process.env.SAS_PLATFORM_URL, // default http://localhost:4000
});

// ⭐ Decisión de acceso (id, RUC/cédula o email)
const access = await sas.checkAccess("1792145876001");
if (!access.allowed) {
  if (access.status === "grace") {
    console.warn(`En gracia — ${access.daysUntilSuspension} días antes del corte`);
  }
  return res.status(402).json({ error: "Servicio suspendido", access });
}
```

| Método | Descripción |
|---|---|
| `checkAccess(id, planCode?)` | Decisión completa de acceso |
| `client(id)` / `clients(search?)` | Ficha y lista de clientes |
| `plans()` | Planes de tu app |
| `suspend(subId, reason?)` / `resume(subId)` | **Corte** / reanudación |
| `heartbeat(metrics?)` | Métricas al panel de monitoreo |
| `sendEvent({...})` | Evento al feed de actividad |
| `me()` | Info + salud (test de conectividad) |

Errores: `SasError` con `.status`, `.code`, `.details`. Si la plataforma no responde →
`SasError(503, "platform_unreachable")` (decide tú si fallas open o closed).

## Middleware de Express

```ts
import express from "express";
import { SasClient, activeClient } from "sas-connect";

const sas = new SasClient({ apiKey: process.env.SAS_API_KEY! });
const app = express();

// El identificador puede venir por header (default), query, param o tu función:
app.get(
  "/api/reportes",
  activeClient(sas, { source: "header", headerName: "x-client-id" }),
  (req, res) => {
    // req.sasAccess = { allowed, clientName, plan, status, ... }
    res.json({ ok: true, client: req.sasAccess!.clientName });
  }
);
```

- Sin identificador → `400 missing_client`
- Sin servicio → `402` con `{ error: { code, message, access } }` (personalizable con
  `deniedStatus` / `deniedBody`)
- En éxito → `req.sasAccess` contiene la decisión

## Webhooks firmados

```ts
import { verifyWebhook } from "sas-connect";

// ¡El body debe llegar CRUDO (sin parsear)!
app.post("/webhooks/sas", express.raw({ type: "*" }), (req, res) => {
  const event = verifyWebhook(req.body, req.headers, process.env.SAS_WEBHOOK_SECRET);
  if (!event) return res.sendStatus(401);   // firma inválida o expirada (300 s)
  console.log(event.event, event.data);
  res.sendStatus(200);
});
```

Ver [`docs/WEBHOOKS.md`](../../docs/WEBHOOKS.md) para la lista de eventos.

## Uso con el agente (key fuera del proceso)

Si no quieres la API key en tu app, corre el agente y llama por HTTP:

```ts
const res = await fetch("http://localhost:4500/v1/access", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ identifier: ruc }),
});
const access = await res.json();
```

## Licencia

MIT
