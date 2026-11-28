import { startAgent } from "./server";
import { config } from "./config";
import { logger } from "./logger";

process.on("uncaughtException", (err) => {
  logger.error("fatal", "uncaughtException:", err.message);
});
process.on("unhandledRejection", (reason) => {
  logger.error("fatal", "unhandledRejection:", reason);
});

if (!config.apiKey || config.apiKey.includes("replace_me")) {
  logger.error(
    "config",
    "SAS_API_KEY is missing or still the placeholder. Copy .env.example → .env and paste the key from the SAS Platform panel."
  );
  process.exit(1);
}

const server = startAgent();

const shutdown = () => {
  logger.info("agent", "shutting down…");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
