import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.join(__dirname, "..", ".env") });
dotenv.config(); // fallback: cwd

function str(key: string, fallback?: string): string {
  const v = process.env[key] ?? fallback;
  if (v === undefined) throw new Error(`Missing required environment variable: ${key}`);
  return v;
}

export const config = {
  platformUrl: str("SAS_PLATFORM_URL", "http://localhost:4000").replace(/\/+$/, ""),
  apiKey: str("SAS_API_KEY"),
  port: Number(str("SAS_AGENT_PORT", "4500")),
  /** When set, local callers must send `X-Agent-Token`. */
  localToken: process.env.SAS_AGENT_TOKEN || "",
  webhookForwardUrl: process.env.SAS_WEBHOOK_FORWARD_URL || "",
  heartbeatIntervalSec: Math.max(10, Number(str("SAS_HEARTBEAT_INTERVAL", "60"))),
  agentVersion: "1.0.0",
} as const;
