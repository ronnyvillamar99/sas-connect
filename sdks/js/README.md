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
| `checkAccess(id, planCode?)` | Decisión completa de acceso (acepta tu código/UUID `550e8400-…` o `NEG-…`) |
| `businesses({search?, status?})` | **Tus negocios** con `businessId`, `subscriptionId`, plan y estado |
| `business(id)` | Perfil de un negocio: identidad, plan, suscripciones, facturas |
| `syncBusinesses(rows, {prune?})` | **Bulk upsert** de tu lista (clave `externalId`, ≤1000/call, idempotente) |
| `suspendBusiness(id, reason?)` | **Corte por tu código de negocio** |
| `resumeBusiness(id)` | Reanudación por tu código |
| `client(id)` / `clients(search?)` | Ficha y lista de clientes |
| `plans()` | Planes de tu app |
| `suspend(subId, reason?)` / `resume(subId)` | Corte / reanudación por `subscriptionId` |
| `heartbeat(metrics?)` | Métricas al panel de monitoreo |
| `sendEvent({...})` | Evento al feed de actividad |
| `me()` | Info + salud (test de conectividad) |

Errores: `SasError` con `.status`, `.code`, `.details`. Si la plataforma no responde →
`SasError(503, "platform_unreachable")` (decide tú si fallas open o closed).

## Middleware Express

El middleware identifica el negocio por **tu código** (`externalId`, ej.
`NEG-1042`), RUC, email o id SAS, y admite dos modos de denegación:

### Modo API (JSON 402)

```ts
import express from "express";
import { SasClient, activeClient } from "sas-connect";

const sas = new SasClient({ apiKey: process.env.SAS_API_KEY! });
const app = express();

// ?negocio=NEG-1042  (header, param, cookie o tu extractor también valen)
app.get(
  "/api/reportes",
  activeClient(sas, { source: "query", queryName: "negocio" }),
  (req, res) => {
    // req.sasAccess = { allowed, clientName, plan, status, ... }
    res.json({ ok: true, client: req.sasAccess!.clientName });
  }
);
```

- Sin identificador → `400 missing_client` (o pasa con `optional: true`)
- Sin servicio → `402` con `{ error: { code, message, access } }` (personalizable con
  `deniedStatus` / `deniedBody`)
- En éxito → `req.sasAccess` contiene la decisión

### Modo browser / captive portal (**redirect si está suspendido**)

```ts
app.get(
  "/cliente/*",
  activeClient(sas, {
    source: "query",
    queryName: "negocio",              // ?negocio=NEG-1042
    redirect: "/portal/suspendido",    // 302 cuando no puede acceder
    // o dinámico: redirect: (access) => `https://pagos.tudominio.com/?c=${access.clientId}`
  }),
  handleClientArea
);
```

El redirect agrega automáticamente los parámetros de contexto:

```
/portal/suspendido?status=suspended&reason=…&plan=Nimbus+Pro
                 &business=<clientId>&days=0
                 &return=%2Fcliente%2Fpanel          ← a dónde volver
```

Con eso tu página de suspensiones sabe **qué negocio**, **por qué** y **dónde
redirigir** cuando el cliente regularice.

También hay un helper suelto para otros frameworks (Fastify, Koa, http puro):

```ts
import { redirectToSuspension } from "sas-connect";

const url = await redirectToSuspension(sas, req.query.negocio, {
  redirect: "/portal/suspendido",
});
if (url) return res.redirect(url); // null = puede acceder
```

### Operaciones sobre negocios

```ts
const { items, total } = await sas.businesses();          // lista con tus IDs
const info = await sas.business("550e8400-e29b-41d4-a716-446655440001");
await sas.suspendBusiness("550e8400-…", "No pago");        // corte por tu código/UUID
await sas.resumeBusiness("550e8400-…");                    // reanudación

// Bulk upsert: empuja TU lista de negocios (clave = externalId, tu UUID/ULID)
const result = await sas.syncBusinesses([
  { externalId: "550e8400-e29b-41d4-a716-446655440001",
    businessName: "Ferretería El Tornillo S.A.",
    rucOrCedula: "1712345678001",
    address: "Av. República E7-12", postalCode: "170135", city: "Quito" },
]);
console.log(result.created, result.updated, result.errors); // idempotente: re-enviar → updated
```

Y responder al webhook de la plataforma:

```ts
// event.event === "businesses.sync_requested"  →  push la lista
await sas.syncBusinesses(await loadMyBusinessList());
```

## Webhooks firmados

```ts
import { verifyWebhook } from "sas-connect";

// ¡El body debe llegar CRUDO (sin parsear)!
app.post("/webhooks/sas", express.raw({ type: "*/*" }), (req, res) => {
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
