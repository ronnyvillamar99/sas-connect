# 🔌 SAS Connect

**Librería oficial para conectar tus aplicaciones a [SAS Platform](../sas-platform).**
Genérica, multi-lenguaje y lista para publicar como open source (MIT).

Incluye dos formas de integrarte, elige la que mejor te quede:

```
┌──────────────────────────────┐        ┌─────────────────────────────┐
│  Tu aplicación (Node, Python,│        │      SAS Platform (:4000)  │
│  PHP, Go, cualquiera…)       │        │   API de integraciones      │
│                              │  HTTPS │   X-API-Key                 │
│  ┌────────────────────────┐  │◄──────►│                             │
│  │  SAS Agent (:4500)     │──┼────────►  access · suspend · resume  │
│  │  - guarda la API key   │  │ webhook│  heartbeat · events · plans  │
│  │  - verifica firmas     │  │◄───────│                             │
│  └────────────────────────┘  │        └─────────────────────────────┘
└──────────────────────────────┘
```

| Componente | Para quién | Lenguaje |
|---|---|---|
| **`agent/`** | Cualquier app — un pequeño servidor en **puerto aparte (4500)** que guarda la API key fuera de tu código y recibe webhooks firmados | TypeScript (Node ≥ 18) |
| **`sdks/js/`** | Apps Node — cliente directo + middleware Express + verificador de webhooks | TypeScript / JS |
| **`sdks/python/`** | Apps Python — cliente + verificador de webhooks | Python ≥ 3.9 |

> **¿Por qué un agente aparte?** Para que tu app hable **HTTP local** sin conocer la API
> key, y funcione igual desde Python, PHP, Go, Java o cualquier lenguaje. Si prefieres
> llamar al plataforma directamente, usa el SDK de tu lenguaje con `X-API-Key`.

---

## 🚀 Inicio rápido

### Opción A — Agente (recomendada, multi-lenguaje)

```bash
cd agent && npm install && cp .env.example .env
# edita .env: SAS_API_KEY (la que te dio el panel) y SAS_PLATFORM_URL
npm run dev          # agente escuchando en http://localhost:4500
```

Desde **cualquier** lenguaje:

```bash
# Tus negocios con sus IDs
curl -s http://localhost:4500/v1/businesses

# Acceso / corte usando el código de negocio de tu app
curl -s http://localhost:4500/v1/access \
  -H "Content-Type: application/json" \
  -d '{"identifier":"NEG-1042"}'

curl -X POST http://localhost:4500/v1/businesses/NEG-1042/suspend \
  -H "Content-Type: application/json" -d '{"reason":"No pago"}'
```

### Opción B — SDK JavaScript (Node / Express)

```bash
npm install sas-connect
```

```js
const express = require("express");
const { SasClient, verifyWebhook, activeClient } = require("sas-connect");

const sas = new SasClient({ apiKey: process.env.SAS_API_KEY });

const app = express();
app.post("/webhooks/sas", express.raw({ type: "*/*" }), (req, res) => {
  const event = verifyWebhook(req, process.env.SAS_WEBHOOK_SECRET);
  if (!event) return res.sendStatus(401);
  console.log("Evento SAS:", event.event, event.data);
  res.sendStatus(200);
});

// Middleware: corta el acceso si la suscripción no está activa
app.get("/api/datos", activeClient(sas, { header: "x-client-id" }), (req, res) => {
  res.json({ ok: true, cliente: req.sasClient });
});

app.listen(3000);
```

### Opción C — SDK Python

```bash
pip install sas-connect
```

```python
from sas_connect import SasClient, verify_webhook

sas = SasClient(api_key="sas_test_...")
info = sas.check_access("1792145876001")
if not info["allowed"]:
    return "Servicio suspendido", 402
```

---

## 📚 Documentación

| Doc | Contenido |
|---|---|
| [`docs/API.md`](docs/API.md) | Todos los endpoints del agente y de la plataforma, con ejemplos curl |
| [`docs/WEBHOOKS.md`](docs/WEBHOOKS.md) | Eventos, firma HMAC y verificación (Node + Python) |
| [`examples/`](examples/) | Apps de ejemplo: Express, Node puro, Flask, FastAPI |

## 🧪 Tests / demo

```bash
# Terminal 1 — plataforma (repo hermano)
cd ../sas-platform && npm run seed:demo && npm run dev

# Terminal 2 — agente
cd agent && npm run dev

# Terminal 3 — ejemplo
cd examples/express-app && npm install && npm start
```

## 📄 Licencia

MIT — ver [LICENSE](LICENSE).
