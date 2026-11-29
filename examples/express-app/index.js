/**
 * Ejemplo: Express + sas-connect (SDK JS)
 *
 *   npm install && npm start
 *
 * Requiere SAS Platform corriendo (:4000) y una API key válida en .env.
 * Este ejemplo NO usa el agente: habla directo con la plataforma.
 */
const express = require("express");
const { SasClient, activeClient, verifyWebhook } = require("sas-connect");
require("dotenv").config({ path: require("path").join(__dirname, "..", "..", ".env.example") });

const app = express();
const sas = new SasClient({
  apiKey: process.env.SAS_API_KEY || "sas_test_NjZMM50mC3BAElksWoW1VWQrtMwwujMq5Un3n1hFNos",
  baseUrl: process.env.SAS_PLATFORM_URL || "http://localhost:4000",
});

// Webhook receiver — body must arrive RAW for signature verification
app.post("/webhooks/sas", express.raw({ type: "*/*" }), (req, res) => {
  const event = verifyWebhook(req.body, req.headers, process.env.SAS_WEBHOOK_SECRET);
  if (!event) return res.sendStatus(401);
  console.log(`[webhook] ${event.event}`, event.data);
  res.sendStatus(200);
});

// Protected route: 402 unless the client (x-client-id header) is active
app.get(
  "/api/reports",
  activeClient(sas, { source: "header", headerName: "x-client-id" }),
  (req, res) => {
    res.json({
      ok: true,
      client: req.sasAccess.clientName,
      plan: req.sasAccess.plan,
      status: req.sasAccess.status,
    });
  }
);

// Public endpoints
app.get("/api/plans", async (_req, res, next) => {
  try {
    res.json(await sas.plans());
  } catch (err) {
    next(err);
  }
});

app.get("/api/health", async (_req, res) => {
  try {
    res.json({ platform: await sas.me() });
  } catch (err) {
    res.status(503).json({ error: err.message });
  }
});

app.listen(3000, () => {
  console.log("Example Express app → http://localhost:3000");
  console.log("  GET /api/reports  (header x-client-id: <ruc>)");
  console.log("  GET /api/plans");
  console.log("  POST /webhooks/sas");
});
