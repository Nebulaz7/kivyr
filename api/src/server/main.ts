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
import { createApp } from "./app.ts";

// Fail before binding a port if the service role key is missing: the error
// message is the setup instructions, and every write path needs it anyway.
supabaseCredentials();

const port = Number(process.env.PORT ?? 8787);
const app = createApp();

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`kivyr api listening on http://localhost:${info.port}`);
  console.log(`  mcp endpoint  POST http://localhost:${info.port}/mcp`);
  console.log(`  web app       ${(process.env.KIVYR_WEB_URL ?? "http://localhost:3000").replace(/\/+$/, "")}`);
});
