/** Minimal structured logger (no dependencies). */
type Level = "info" | "warn" | "error" | "debug";

const COLORS: Record<Level, string> = {
  info: "\x1b[36m",
  warn: "\x1b[33m",
  error: "\x1b[31m",
  debug: "\x1b[90m",
};

function log(level: Level, scope: string, args: unknown[]): void {
  if (level === "debug" && process.env.SAS_DEBUG !== "1") return;
  const ts = new Date().toISOString().slice(11, 19);
  const tag = `${COLORS[level]}${level.toUpperCase().padEnd(5)}\x1b[0m`;
  // eslint-disable-next-line no-console
  console.log(`${ts} ${tag} [${scope}]`, ...args);
}

export const logger = {
  info: (scope: string, ...args: unknown[]) => log("info", scope, args),
  warn: (scope: string, ...args: unknown[]) => log("warn", scope, args),
  error: (scope: string, ...args: unknown[]) => log("error", scope, args),
  debug: (scope: string, ...args: unknown[]) => log("debug", scope, args),
};
