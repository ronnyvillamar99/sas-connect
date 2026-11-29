/**
 * Demo: middleware de negocios con REDIRECT para apps tipo ISP.
 *
 *   node index.js
 *
 * Rutas:
 *   GET /portal/cliente?negocio=NEG-0006   → área del cliente (redirect si suspendido)
 *   GET /api/datos?negocio=NEG-0006        → API JSON (402 si suspendido)
 *   GET /demo/negocios                     → lista de negocios con sus IDs (SDK)
 *   GET /demo/suspender/NEG-0006           → corte por código (SDK)
 *   GET /demo/reanudar/NEG-0006            → reanudación (SDK)
 */
const express = require("express");
const {
  SasClient,
  activeClient,
  redirectToSuspension,
  verifyWebhook,
} = require("sas-connect");

const sas = new SasClient({
  apiKey: process.env.SAS_API_KEY,
  baseUrl: process.env.SAS_PLATFORM_URL || "http://localhost:4000",
});

const app = express();

// ── 0. Webhook receiver: la plataforma nos pide la lista de negocios ─────
// Cuando llega `businesses.sync_requested`, respondemos con POST /businesses/sync
const MY_BUSINESS_LIST = [
  {
    externalId: "550e8400-e29b-41d4-a716-446655440001",
    businessName: "Ferretería El Tornillo S.A.",
    rucOrCedula: "1712345678001",
    email: "contacto@eltornillo.ec",
    address: "Av. República E7-12",
    postalCode: "170135",
    city: "Quito",
    country: "Ecuador",
  },
  {
    externalId: "01J8ZKQ3M4NP5R6S7T8V9W0X1Y",
    businessName: "Servicios Médicos VitalCare S.A. (renombrado)",
    rucOrCedula: "1798765432003",
    address: "Av. Amazonas 4560",
    postalCode: "170203",
    city: "Quito",
  },
];

app.post("/webhooks/sas", express.raw({ type: "*/*" }), async (req, res) => {
  const event = verifyWebhook(req.body, req.headers, process.env.SAS_WEBHOOK_SECRET);
  if (!event) {
    console.log("[webhook] 401 — firma inválida o expirada");
    return res.sendStatus(401);
  }
  console.log(`[webhook] evento: ${event.event}`);

  // Respondemos ack rápido y sincronizamos en segundo plano.
  res.sendStatus(200);

  if (event.event === "businesses.sync_requested") {
    try {
      const result = await sas.syncBusinesses(MY_BUSINESS_LIST);
      console.log(
        `[sync] enviado: created=${result.created} updated=${result.updated} errors=${result.totalErrors}`
      );
      if (result.errors.length) console.log("[sync] errores:", result.errors);
    } catch (err) {
      console.error("[sync] fallo:", err.message);
    }
  }
});

// Página "suspendido" a la que se redirige (en producción sería tu portal de pagos)
app.get("/portal/suspendido", (req, res) => {
  const q = req.query;
  res.status(402).send(`
    <h1>⛔ Servicio suspendido</h1>
    <p>Negocio: <b>${q.business ?? "?"}</b> · Estado: ${q.status} · Motivo: ${q.reason}</p>
    ${q.days > 0 ? `<p>⏰ Quedan <b>${q.days}</b> días antes del corte definitivo.</p>` : ""}
    <p>Reguliza tu suscripción y volverás a: <code>${q.return ?? "/"}</code></p>
    <p><a href="${q.return ?? "/"}">← Reintentar</a></p>
  `);
});

// ── 1. MODO BROWSER: redirect automático si está suspendido ──────────────
app.get(
  "/portal/cliente",
  activeClient(sas, {
    source: "query",
    queryName: "negocio", // ?negocio=NEG-0006  (tu código, RUC o email)
    redirect: "/portal/suspendido", // ← si no puede acceder, redirect 302
  }),
  (req, res) => {
    const a = req.sasAccess;
    res.send(`
      <h1>✅ Área del cliente</h1>
      <p>Negocio: <b>${a.clientName}</b> · Plan: ${a.plan} · Estado: ${a.status}</p>
      <p>Próxima factura: ${a.nextInvoiceDate?.slice(0, 10) ?? "-"}</p>
      <p><a href="/portal/cliente?negocio=NEG-0006">Verificar con NEG-0006</a></p>
    `);
  }
);

// ── 2. MODO API: JSON 402 (sin redirect) ────────────────────────────────
app.get(
  "/api/datos",
  activeClient(sas, { source: "query", queryName: "negocio" }),
  (req, res) => {
    res.json({ ok: true, negocio: req.sasAccess.clientName, plan: req.sasAccess.plan });
  }
);

// ── 3. Listar negocios con sus IDs ───────────────────────────────────────
app.get("/demo/negocios", async (_req, res, next) => {
  try {
    const { items, total } = await sas.businesses();
    res.json({
      total,
      negocios: items.map((n) => ({
        codigo: n.businessId, // ← tu ID para suspender/acceso
        nombre: n.businessName,
        plan: n.plan,
        precio: `${n.price} ${n.currency}/${n.billingCycle}`,
        estado: n.subscriptionStatus,
        acceso: n.access,
        subscriptionId: n.subscriptionId,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ── 4/5. Corte y reanudación por código (SDK) ────────────────────────────
app.get("/demo/suspender/:codigo", async (req, res, next) => {
  try {
    res.json(await sas.suspendBusiness(req.params.codigo, "Demo desde middleware"));
  } catch (err) {
    next(err);
  }
});
app.get("/demo/reanudar/:codigo", async (req, res, next) => {
  try {
    res.json(await sas.resumeBusiness(req.params.codigo));
  } catch (err) {
    next(err);
  }
});

// ── 6. Fuera de Express: helper suelto ───────────────────────────────────
app.get("/demo/helper", async (req, res, next) => {
  try {
    const url = await redirectToSuspension(sas, req.query.negocio, {
      redirect: "/portal/suspendido",
    });
    if (url) return res.redirect(url);
    res.json({ ok: true, modo: "helper suelto" });
  } catch (err) {
    next(err);
  }
});

// ── 7. Sync manual (también disponible en el agente: POST /v1/businesses/sync)
app.get("/demo/sync", async (_req, res, next) => {
  try {
    res.json(await sas.syncBusinesses(MY_BUSINESS_LIST));
  } catch (err) {
    next(err);
  }
});

app.listen(3000, () => {
  console.log("ISP middleware demo → http://localhost:3000");
  console.log(
    "  webhook secret:",
    process.env.SAS_WEBHOOK_SECRET
      ? `SET (${process.env.SAS_WEBHOOK_SECRET.slice(0, 6)}…)`
      : "❌ MISSING — webhooks will be rejected with 401"
  );
  console.log("  GET /portal/cliente?negocio=NEG-0006   (redirect si suspendido)");
  console.log("  GET /demo/negocios                     (lista con IDs)");
  console.log("  GET /demo/suspender/NEG-0006           (corte por código)");
  console.log("  GET /demo/sync                         (empuja lista de negocios)");
  console.log("  POST /webhooks/sas                     (businesses.sync_requested → sync)");
  console.log("  GET /api/datos?negocio=NEG-0006        (JSON 402)");
});
