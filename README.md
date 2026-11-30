# Kivyr

**Paper trade with your agent. Go live when it works.**

Kivyr gives an AI agent a real trading desk and a fake balance. A user signs in, gets a paper
account funded with $100,000 of simulated USD, and points any MCP-capable agent at it. The agent
trades against live True Markets prices with zero real capital at risk. Equity, positions, fills,
win rate and drawdown are recorded on every order. When a strategy proves itself, one switch routes
the identical setup to real money through True Markets Gateway, inside hard caps the agent cannot
touch.

[Watch the demo](Kivyr-vid.mp4) (60 seconds, 1920x1080)

- **Live app:** https://kivyr.vercel.app
- **Live API:** https://kivyr-api.nocturnemarkets.tech (MCP endpoint at `/mcp`)
- **Demo video:** [`Kivyr-vid.mp4`](Kivyr-vid.mp4)
- **Agent guide:** [`KIVYR_AGENT_GUIDE.md`](KIVYR_AGENT_GUIDE.md)
- **Quickstart:** https://kivyr.vercel.app/quickstart
- **Skills marketplace:** https://kivyr.vercel.app/marketplace
- **Built for:** True Markets, Build the Next Fintech App

---

## Contents

- [The problem](#the-problem)
- [What Kivyr does](#what-kivyr-does)
- [How it works](#how-it-works)
- [Connecting an agent](#connecting-an-agent)
- [The paper engine](#the-paper-engine)
- [True Markets integration](#true-markets-integration)
- [The two signature encodings](#the-two-signature-encodings)
- [The live path](#the-live-path)
- [Guardrails](#guardrails)
- [Architecture](#architecture)
- [Data model](#data-model)
- [API and MCP tools](#api-and-mcp-tools)
- [Tech stack](#tech-stack)
- [Running it yourself](#running-it-yourself)
- [Testing](#testing)
- [Project layout](#project-layout)
- [Known limitations](#known-limitations)

---

## The problem

Backtests lie. They fill at prices you never got, on order books that never emptied, with slippage
that never happened. So the first honest test of a trading strategy is usually the owner's money,
and that is the most expensive test there is.

That problem gets worse with agents. An agent will happily place four hundred orders overnight, and
each one is a real fill at a real price. There is no cheap way to find out whether the strategy is
sound or whether the agent simply has no idea what it is doing.

Paper trading solves the cost but usually breaks the honesty: most paper books are simulated against
stale or invented prices, so the numbers mean nothing. Kivyr keeps the prices real and only the
money fake.

## What Kivyr does

Kivyr puts a fake balance on a real market.

The product rests on one boundary:

> **The agent may trade as much as it likes. It may never touch the money, the slippage, the fees,
> or the guardrails.**

Every fill is priced from the live True Markets feed, so a paper result is a genuine measurement of
the strategy rather than a rehearsal against invented data.

## How it works

```mermaid
flowchart LR
    A["Sign in<br/>6-digit email code"] --> B["Postgres trigger<br/>profile, paper account,<br/>guardrails"]
    B --> C["Agent connects<br/>device code approved<br/>in the browser"]
    C --> D["Agent calls MCP tools<br/>prices, orders, positions"]
    D --> E["Engine fills at<br/>live price plus slippage"]
    E --> F["Dashboard<br/>equity, positions,<br/>trade log, drawdown"]
    F --> G{"Strategy holds?"}
    G -- "keep testing" --> D
    G -- "proven" --> H["Flip to live<br/>inside hard caps"]
```

1. **Sign in.** Supabase auth with an emailed 6-digit code. The same code path serves the browser and
   the CLI, so a terminal agent authenticates the same way a person does.
2. **The account bootstraps in Postgres.** A trigger on `auth.users` creates the profile, a paper
   account seeded at $100,000, and a guardrails row. Application code never creates or edits those.
3. **Connect an agent.** The agent requests a device code, the user approves it in the browser, and
   that terminal is bound to the account with a scoped agent token.
4. **The agent trades.** It calls MCP tools against live prices. A pure, deterministic engine does
   the money math and writes the fill.
5. **Watch the desk.** Equity curve in line and candlestick view, positions, trade log, win rate and
   drawdown, updating over Supabase Realtime.
6. **Flip to live.** The same order flow is rewritten for the Gateway, with signed payloads, per
   order and daily USD caps, and an approval threshold.

## Connecting an agent

Any MCP client can drive the desk. The server is a Streamable HTTP endpoint at `/mcp` and
authenticates with an agent token, not a user session.

```json
{
  "mcpServers": {
    "kivyr": {
      "type": "http",
      "url": "https://kivyr-api.nocturnemarkets.tech/mcp",
      "headers": { "Authorization": "Bearer kivyr_..." }
    }
  }
}
```

The full instructions an agent needs, including the device code flow, the tool contract and the
sizing rules, are in [`KIVYR_AGENT_GUIDE.md`](KIVYR_AGENT_GUIDE.md).

## The paper engine

`packages/engine` is the money math and nothing else. No network, no database, no clock, no
randomness. It runs on `numeric`-shaped strings only. A `number` anywhere in that path is a bug.

| Invariant | Why it matters |
| --------- | -------------- |
| Quantity is signed | Long is positive, short is negative, so a long to short flip is a subtraction instead of a special case |
| A flip opens at the fill price, never a blend | Averaging the old long cost into the new short invents profit that never existed |
| Rounding matches the columns | USD 8dp, price 12dp, quantity 18dp, rounded once at the column width and never again downstream |
| Slippage only ever hurts | Buys fill above mid, sells below, so a symmetric model cannot quietly pay the trader half the time |
| Cash and position move together | Funds are checked before anything is written, so a rejected order leaves both sides untouched |
| The ledger reconciles | With nothing open, cash equals starting balance plus realized results minus fees |

Each invariant has a test that fails loudly if it is broken. `pnpm test:engine` is the spec.

## True Markets integration

Kivyr is built directly on two True Markets surfaces, and the split between them is what makes the
product possible.

| Surface | What Kivyr uses it for | Auth |
| ------- | ---------------------- | ---- |
| Market Data API, `GET /v1/defi/market/prices` | Every price the paper desk fills at | None, it is free and unauthenticated |
| Gateway asset catalog, `GET /v1/gateway/assets` | The tradable universe, `live_supported` and `beta` flags | None for the catalog call |
| Gateway orders, `POST /v1/gateway/orders` then `/execute` | The live path only | Org key plus per-order signing |

**The price feed is what makes paper trading honest.** `GET /v1/defi/market/prices?symbol=SOL&asset_class=spot`
returns decimal strings, and Kivyr takes the 30 second `closePrice` as the current price. Because the
endpoint is unauthenticated and free, the paper desk can price thousands of orders without spending
anything, and every one of those prices is a price the live path would also have seen.

Two details cost real time and are worth writing down:

- The `asset_id` parameter on that endpoint wants `economic_asset_id`, not the Gateway `id`. Passing
  the Gateway id returns a 404.
- The BBO stream ignores the `asset_id` filter server side, covers roughly 38 assets and does not
  include SOL, so Kivyr does not depend on it.

**The catalog is the tradable universe.** `GET /v1/gateway/assets` needs no token. Asking for
`?product_type=perp` opts into perps. The catalog Kivyr syncs holds 401 assets, of which 374 are
live-tradeable, 42 are perps and 79 are flagged beta.

`live_supported` is derived, not read: an asset is live-tradable when
`venue='defi' AND tradeable AND is_active AND status='active'`. `beta` is an advisory UI label only,
currently `perp || memecoin`. The two are independent, and conflating them puts untradeable symbols
on the live desk.

**Symbols are not unique.** 18 symbols list on both a DeFi chain and CeFi, and a perp can share a
symbol with a stock. The Postgres primary key is the Gateway `id`, and every symbol resolves through
`resolveSymbol()` in `api/src/gateway/assets.ts`. Taking the first match is the bug this exists to
prevent.

**Limit orders are rarer than they look.** 335 of 359 spot assets are market-only. SOL is
market-only, so a paper limit order on SOL can never go live. Only 66 assets support a limit order
at all. The dashboard surfaces this before a user builds a strategy around it.

## The two signature encodings

This is the part that costs everyone a day, so it is written down here rather than rediscovered.

| Step | Encoding |
| ---- | -------- |
| Login challenge `{key_id}.{timestamp}` | ES256 with `dsaEncoding: "ieee-p1363"` (raw r or s, 64 bytes), base64url, timestamp within 30 seconds |
| Wallet payload | ECDSA P-256 SHA-256 with **DER hex**, wrapped in `{publicKey, signature, scheme: "SIGNATURE_SCHEME_TK_API_P256"}`, then JSON, then base64url |

The payload must be signed **byte for byte as received**. Parsing and re-serializing changes
whitespace or number formatting and the exchange rejects it. The error returned does not say which
of the two encodings was wrong.

## The live path

```mermaid
sequenceDiagram
    autonumber
    participant A as Agent
    participant K as Kivyr API
    participant L as Guardrails and ledger
    participant G as True Markets Gateway
    participant M as Market Data

    A->>M: get_price
    M-->>A: decimal string closePrice
    A->>K: place_order mode=live
    K->>L: check max, daily cap, approval, hard ceiling
    L-->>K: allow or block
    K->>G: POST /v1/gateway/orders with qty_unit quote
    G-->>K: order_id, quote, payloads
    K->>K: sign each payload, byte for byte
    K->>G: POST /v1/gateway/orders/{id}/execute
    G-->>K: fill
    K-->>A: result plus recorded fill
```

Order flow specifics that matter:

- Orders are sent with `qty_unit: "quote"`, which is what makes a request like "spend exactly $2"
  expressible as a single call instead of decimal quantity math on the client.
- Organization-wide calls omit `TM-On-Behalf-Of`. User-scoped calls set it.
- A quote lives about two minutes. An empty `order_id` means no order was created, and the reason is
  in `quote.issues`.
- There is no Gateway sandbox. `api.uat.truemarkets.co` serves market data only, and every Gateway
  trade is real money. Kivyr therefore ships an execution gate: without `KIVYR_LIVE_EXECUTE=1` every
  live order is quoted and signed and then stopped before the execute call, so the full signing path
  runs without money moving.

## Guardrails

Guardrails are enforced in the API and in Postgres, never in the prompt.

| Guarantee | How | Where |
| --------- | --- | ----- |
| An agent cannot change the rules | No MCP tool exists that writes `paper_accounts`, `guardrails` or their columns | `api/src/mcp/` |
| The browser cannot write money | Column level `update` grant on `slippage_bps` and `fee_bps` only | `database/migrations/` |
| Paper and live never share a path | Separate tables, separate write functions, explicit mode on every order | `api/src/paper/`, `api/src/live/` |
| Spend is capped twice | `max_trade_usd`, `daily_cap_usd`, `approval_above_usd`, plus a hard $50 per-trade ceiling no setting can raise | `api/src/live/` |
| Large orders wait for a human | Orders above the approval threshold stop until the user taps approve in the dashboard | `app/app/dashboard/` |
| No live order without an opt-in | `KIVYR_LIVE_EXECUTE=1` is required, otherwise the order stops after signing | `api/src/live/` |
| Money never becomes a float | `numeric` in Postgres, strings on the wire, explicit `::text` casts on every read | `api/src/db/client.ts` |

## Architecture

```mermaid
flowchart TB
    subgraph Clients
        Web["Next.js dashboard"]
        Agent["MCP agent"]
        CLI["kivyr CLI"]
    end

    subgraph API["Kivyr API, Node 24"]
        MCP["MCP server<br/>agent tools only"]
        Paper["Paper store"]
        Live["Live path<br/>guardrails and ledger"]
        Gw["Gateway client<br/>signer and token cache"]
        Px["Market Data client"]
    end

    subgraph Engine["packages/engine"]
        Math["Pure money math<br/>fills, flips, fees"]
    end

    DB[("Postgres<br/>RLS plus column grants")]
    TM["True Markets<br/>Gateway and Market Data"]
    Worker["Worker<br/>equity snapshots"]

    Web --> DB
    Web --> MCP
    Agent --> MCP
    CLI --> API
    MCP --> Paper
    Paper --> Math
    Paper --> DB
    Paper --> Px
    Live --> Math
    Live --> Gw
    Live --> DB
    Gw --> TM
    Px --> TM
    Worker --> DB
```

The API owns the keys. The Gateway org key and the signer exist only in `api/`, never in the
browser, never in the worker, never logged. The browser talks to Postgres directly through Supabase
with row level security, and can read everything it owns and write almost nothing.

## Data model

```mermaid
erDiagram
    PROFILES ||--|| PAPER_ACCOUNTS : "owns"
    PROFILES ||--|| GUARDRAILS : "sets"
    PAPER_ACCOUNTS ||--o{ PAPER_ORDERS : "places"
    PAPER_ORDERS ||--o{ PAPER_FILLS : "fills"
    PAPER_ACCOUNTS ||--o{ POSITIONS : "holds"
    PAPER_ACCOUNTS ||--o{ EQUITY_SNAPSHOTS : "records"
    PROFILES ||--o{ LIVE_ORDERS : "routes"
    ASSETS ||--o{ LIVE_ORDERS : "references"

    PAPER_ACCOUNTS {
        numeric cash_balance
        numeric starting_balance
        numeric slippage_bps
        numeric fee_bps
    }
    PAPER_ORDERS {
        text symbol
        text mode
        numeric qty
        text status
    }
    POSITIONS {
        text symbol
        numeric qty
        numeric avg_price
    }
    GUARDRAILS {
        numeric max_trade_usd
        numeric daily_cap_usd
        numeric approval_above_usd
        boolean live_enabled
    }
    LIVE_ORDERS {
        text gateway_order_id
        text status
        numeric notional_usd
    }
    ASSETS {
        uuid gateway_id
        text symbol
        boolean live_supported
        boolean beta
    }
```

Money is `numeric(20,8)` for USD, `numeric(30,12)` for price and `numeric(38,18)` for quantity.
PostgREST serialises `numeric` as a JSON number, so every read of a money column casts explicitly to
text on the server.

## API and MCP tools

| Route or tool | Paid | Purpose |
| ------------- | ---- | ------- |
| `GET /health` | no | Liveness |
| `POST /mcp` | no | Streamable HTTP MCP endpoint, agent token required |
| `get_account` | no | Balance, equity and paper mode |
| `get_positions` | no | Open positions with unrealized P&L |
| `get_trades` | no | Fill history with fees and slippage |
| `get_performance` | no | Win rate, drawdown and realized results |
| `search_assets` | no | Catalog lookup with `live_supported` and `beta` |
| `get_price` | no | Live price as a decimal string |
| `place_order` | no | Paper order, or live order when mode is live and caps allow |
| `close_position` | no | Flatten a symbol |

There is deliberately no tool that can change slippage, fees, guardrails, or the account balance.

## Tech stack

| Layer | Choice |
| ----- | ------ |
| Web | Next.js 16 App Router, React 19, Tailwind 4, deployed on Vercel |
| API | Node 24 with native type stripping, no build step, deployed on a VPS |
| Engine | TypeScript, zero dependencies, tests first |
| Data | PostgreSQL via Supabase, row level security, column level grants, Realtime |
| Auth | Supabase email OTP, 6-digit code shared by browser and CLI |
| Markets | True Markets Gateway and Market Data API |
| Agent | MCP over Streamable HTTP |
| Charts | Trading style candles and line, drawn from equity snapshots |

## Running it yourself

You need Node 24 and pnpm. Two env files, one per process, neither committed.

```bash
pnpm install
cp app/.env.example app/.env.local          # Supabase URL and anon key
cp api/.env.example api/.env                 # service role key
node database/bundle.mjs --with-seed         # writes apply-all.sql for one paste
pnpm dev:api                                 # API on :8787
pnpm dev:web                                 # app on :3000
pnpm dev:worker                              # equity snapshots every 30s
```

The organization key `truemarkets-org-api-key-*.json` sits at the repo root and
`api/.secrets/signer-key.json` holds the signer. **Never delete the signer key.** A Gateway user is
bound to the key it was created with, so losing the file loses control of that wallet.

Auth is an emailed 6-digit code, not a magic link. The Supabase email template must include
`{{ .Token }}`, otherwise no code ever reaches the user. See `docs/auth-setup.md`.

`KIVYR_LIVE_EXECUTE` is unset by default. Leave it unset unless the wallet is funded and you intend
to spend real money.

## Testing

```bash
pnpm test:engine                     # the money math, this is the spec
pnpm --filter @kivyr/api test        # gateway client, signer, MCP smoke
```

The MCP smoke test verifies the HTTP contract (health, `/mcp` auth, CORS) with no credentials, so it
runs on every push. To exercise the full paper loop, session, fill, idempotent retry, flatten and
report, give it an agent token. That spends paper money and never places an execution-enabled live
order.

```bash
KIVYR_SMOKE_TOKEN=kivyr_... pnpm --filter @kivyr/api smoke:mcp
```

The account, guardrails and starting balance are bootstrap state, so the fastest way to verify the
whole system end to end is the paper session scripts:

```bash
node api/scripts/paper-session.ts         # full session on live prices, no database
node api/scripts/paper-db-session.ts      # the same, persisted
node api/scripts/verify-gateway.ts --dry-run   # quotes and signs, never executes
```

## Project layout

| Path | What lives there |
| ---- | ---------------- |
| `app/` | Next.js web app: landing, dashboard, live desk, settings, quickstart, marketplace |
| `app/lib/supabase/` | Browser and server clients with lazily read env |
| `api/src/gateway/` | True Markets client, signer and token cache |
| `api/src/prices/` | Market Data client |
| `api/src/paper/` | The only module that names paper columns |
| `api/src/db/` | PostgREST client over fetch, credential loading |
| `api/src/mcp/` | MCP server and agent tools |
| `packages/engine/` | Pure money math, no I/O, tests first |
| `packages/cli/` | `kivyr login`, `connect`, `status` |
| `database/migrations/` | Plain SQL, applied in filename order |
| `database/seed/` | Asset catalog synced from the Gateway |
| `worker/` | Equity snapshots every 30 seconds |
| `demo-video/` | The 60 second demo composition |

## Known limitations

- **There is no Gateway sandbox.** `api.uat.truemarkets.co` serves market data only, so the live path
  cannot be rehearsed against test money. Kivyr mitigates this with an execution gate that quotes and
  signs but stops before executing, which proves the signing path without moving funds.
- **Fees are not confirmed in the docs.** The paper model uses roughly 20bps from a third party
  source. Rate limits are also undocumented.
- **Limit orders are rare.** Only 66 assets support them and SOL does not, so a limit strategy built
  on the paper desk may not be routable live.
- **The price feed is a 30 second close.** Fast strategies will see a coarser signal on the paper desk
  than a colocated live system would.
- **Live execution is off by default.** A deployment that has not funded a wallet and set
  `KIVYR_LIVE_EXECUTE=1` will quote, sign and stop.
- **The skills marketplace is a placeholder.** Three reference strategies are seeded; publishing and
  forking are not built.
