/**
 * Ejemplo: Node.js puro (http) + agente SAS en el puerto 4500.
 * Cero dependencias — funciona en cualquier Node ≥ 18.
 *
 *   node index.js
 *
 * Muestra cómo proteger rutas con el agente sin instalar el SDK.
 */
const http = require("http");

const AGENT = process.env.SAS_AGENT_URL || "http://localhost:4500";

async function checkAccess(identifier) {
  const res = await fetch(`${AGENT}/v1/access`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier }),
  });
  return res.json(); // { allowed, status, reason, daysUntilSuspension, ... }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (url.pathname === "/api/contenido") {
    const clientId = req.headers["x-client-id"];
    if (!clientId) {
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: "Falta x-client-id" }));
    }

    try {
      const access = await checkAccess(clientId);
      if (!access.allowed) {
        res.writeHead(access.status === "grace" ? 402 : 402, { "content-type": "application/json" });
        return res.end(
          JSON.stringify({
            error: access.status === "grace" ? "Periodo de gracia" : "Servicio suspendido",
            daysLeft: access.daysUntilSuspension,
          })
        );
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, client: access.clientName, plan: access.plan }));
    } catch (err) {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "not found" }));
});

server.listen(3001, () => {
  console.log("Plain Node example → http://localhost:3001");
  console.log(`  GET /api/contenido  (header x-client-id: <ruc>) · agente: ${AGENT}`);
});
