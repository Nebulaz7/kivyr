/**
 * Boots the Kivyr API.
 *
 * Node 24 runs this `.ts` file directly through type stripping, so there is no
 * build step between editing and running. That is deliberate: the Gateway keys
 * and the service role key live next to this code and a bundler is one more
 * place they could be inlined or copied.
 */
import { serve } from "@hono/node-server";
import { supabaseCredentials } from "../db/env.ts";
import { startWorker } from "../worker/loop.ts";
import { createApp } from "./app.ts";

// Fail before binding a port if the service role key is missing: the error
// message is the setup instructions, and every write path needs it anyway.
supabaseCredentials();

const port = Number(process.env.PORT ?? 8787);
const app = createApp();

/**
 * The worker runs in-process when asked to.
 *
 * On a small host (the 1 GB VM this deploys to) a second Node process for a
 * 30-second timer costs another ~70 MB for no benefit, and it competes with
 * whatever else shares the machine. The tick is already idempotent and holds no
 * state, so hosting it here is the same work with less memory. Keep it off
 * (`KIVYR_WORKER_ENABLED` unset) when running more than one API instance, or
 * the ticks multiply.
 */
const worker =
  process.env.KIVYR_WORKER_ENABLED === "1"
    ? startWorker({ intervalMs: Number(process.env.WORKER_INTERVAL_MS ?? "30000") })
    : null;

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`kivyr api listening on http://localhost:${info.port}`);
  console.log(`  mcp endpoint  POST http://localhost:${info.port}/mcp`);
  console.log(`  web app       ${(process.env.KIVYR_WEB_URL ?? "http://localhost:3000").replace(/\/+$/, "")}`);
  console.log(`  worker        ${worker ? "in-process" : "external"}`);
});

/**
 * Stop accepting work, stop the clock, then let Node drain and exit.
 *
 * No `process.exit()` here: on Windows that trips an undici assertion while
 * sockets are still closing, and on Linux PM2 will SIGKILL soon enough if
 * something refuses to let go.
 */
const shutdown = (signal: string) => {
  console.log(`kivyr api: ${signal}, shutting down`);
  worker?.stop();
  if ("closeIdleConnections" in server) server.closeIdleConnections();
  server.close();
  process.exitCode = 0;
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
