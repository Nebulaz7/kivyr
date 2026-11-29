# Kivyr

Paper trade with your agent. Go live when it works.

Kivyr gives every user a paper account funded with fake USD, priced from real
True Markets market data. Point an MCP-capable agent at it and it trades with
fake money while you watch equity, positions, trades, win rate and drawdown.
Guardrails and one deliberate switch then route the same setup to real money
through True Markets Gateway.

## Layout

```
app/              Next.js 16 web app (dashboard, live desk, auth)
api/              Node service: Gateway client, paper store, MCP server, worker
packages/engine/  pure paper-trading money math (tests are the spec)
packages/cli/     `kivyr login|connect|status`
database/         SQL migrations (apply in filename order) + seed
worker/           reserved
```

## Setup

Two env files, one per process. Neither is committed.

- `app/.env.local` — `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  and optionally `NEXT_PUBLIC_KIVYR_API_URL` (defaults to `http://localhost:8787`).
- `api/.env` — `SUPABASE_SERVICE_ROLE_KEY` (and optionally `SUPABASE_URL`,
  `KIVYR_WEB_URL`).

The organization key (`truemarkets-org-api-key-*.json`) sits at the repo root and
`api/.secrets/signer-key.json` holds the signer. **Never delete the signer key:**
a Gateway user is bound to it permanently.

Apply the database with one paste:

```bash
node database/bundle.mjs --with-seed   # writes apply-all.sql
```

Auth is an emailed 6-digit code (not a magic link); the Supabase email template
must include `{{ .Token }}`. See `docs/auth-setup.md`.

## Run

```bash
pnpm dev:web      # app on :3000
pnpm dev:api      # api on :8787
pnpm dev:worker   # equity snapshots every 30s
```

The dashboard subscribes to Supabase Realtime on `paper_orders`, `positions`,
`paper_fills` and `equity_snapshots` instead of blind polling. Migration 0008
adds those tables to the `supabase_realtime` publication and the 0005 select
policies scope each subscriber to its own account. A 30-second fallback poll and
a manual Refresh button stay in place for projects where realtime is disabled or
the socket is blocked.

## Testing

```bash
pnpm test:engine                    # pure money math, the spec
pnpm --filter @kivyr/api test       # gateway + signer + MCP smoke (hermetic)
```

The MCP smoke test verifies the HTTP contract (health, `/mcp` auth, CORS) with no
credentials, so it runs on every `pnpm test`. To also exercise the full paper
loop — session, fill, idempotent retry, flatten, report — give it an agent token.
This spends *paper* money; it never places an execution-enabled live order.

```bash
# in process, against the same app code (loads api/.env for DB access)
KIVYR_SMOKE_TOKEN=kivyr_… pnpm --filter @kivyr/api smoke:mcp

# or against a running server
KIVYR_SMOKE_MCP_URL=http://localhost:8787/mcp KIVYR_SMOKE_TOKEN=kivyr_… \
  pnpm --filter @kivyr/api smoke:mcp
```

## Live trading and the execution switch

Live orders are real Gateway orders, separate from paper in every table and code
path. The API enforces guardrails (`max_trade_usd`, `daily_cap_usd`,
`approval_above_usd`, `live_enabled`) plus a hard `$50` per-trade ceiling that no
user setting can raise. Orders above the approval threshold wait for a human tap
in the dashboard; the browser can read `live_orders` but never write it.

Execution is **off by default**. Without `KIVYR_LIVE_EXECUTE=1` every live order
is quoted and signed against Gateway and then stopped before the execute call, so
no money moves. That is the safe demo path. Set the variable only when the wallet
is funded and you intend to spend.

## Invariants

- Gateway keys and the signer live only in `api/`, never in the browser or worker.
- Money is `numeric` in Postgres and a string over the wire. No floats.
- Paper and live never share a table or a write function; mode is explicit.
- No MCP tool can change slippage, fees, or guardrails.
- Run the engine on `numeric`-shaped strings only.
