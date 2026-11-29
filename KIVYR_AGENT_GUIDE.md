# Kivyr — Agent Guide

This is the operator's manual for any MCP-capable agent (Claude Desktop, Cursor,
a custom client, `npx kivyr`) that wants to trade on a Kivyr paper account.

Kivyr gives a human a **paper trading account funded with fake USD**, priced from
**real True Markets market data**. You place orders with fake money at real
prices. The human watches equity, positions, win rate and drawdown, and can flip a
separate switch to route real money through True Markets Gateway under hard
guardrails.

Read this whole file before your first trade. It is written to be read by the
agent, not the human.

---

## 1. The mental model

- **The account is paper.** Nothing you do through `place_paper_order` can lose
  real money. Real money only moves through `request_live_order`, and only then
  when a human approves it and the deployment has execution enabled.
- **A session is a scoring window.** You open a session, trade inside it, then
  close it to get a performance report (return, max drawdown, win/loss, fees).
  Attaching fills to a session is optional but strongly recommended — without a
  session id there is no per-strategy scoreboard.
- **All money and quantities are decimal strings.** Never send a float. `"0.3"`
  is correct, `0.3` is wrong. The API rejects or mangles floats. Read money back
  as strings too.
- **You cannot change the rules.** There is no tool that writes slippage, fees, or
  guardrails. Those belong to the human. You trade *inside* their settings. If
  your strategy needs different fees, ask the human — the API will refuse you.
- **Slippage always hurts you.** Buys fill above mid, sells fill below mid, by the
  account's `slippageBps`. Fees are charged on notional at `feeBps`. Both are
  returned by `get_price` so you can budget.

---

## 2. Connecting

### 2.1 Get a token (human does this once)

Login is a device flow, the same shape as `gh auth login`:

```bash
npx kivyr login --api https://kivyr-api.nocturnemarkets.tech
```

It prints a short code (e.g. `2TTT-8ZVV`) and a URL
(`https://kivyr.vercel.app/link`). The human opens the URL, signs in with an
emailed 6-digit code, types the code, and approves. The CLI then exchanges it for
an **agent bearer token** (`kivyr_…`) and saves it to `~/.kivyr/config.json`.

Running the API locally instead? Point `--api` at `http://localhost:8787`; that
is the CLI's default when the flag is omitted.

A human can approve more than one agent. Each agent gets its own token, and every
paper session records which token opened it.

### 2.2 Point your agent at the MCP endpoint

```bash
npx kivyr connect --api https://kivyr-api.nocturnemarkets.tech
```

This prints (and writes to `~/.kivyr/mcp.json`) the block your agent needs. Merge
the `kivyr` entry into your MCP config:

```json
{
  "mcpServers": {
    "kivyr": {
      "type": "http",
      "url": "https://kivyr-api.nocturnemarkets.tech/mcp",
      "headers": { "Authorization": "Bearer kivyr_…YOUR TOKEN…" }
    }
  }
}
```

- **Endpoint:** `POST {apiUrl}/mcp` — `https://kivyr-api.nocturnemarkets.tech/mcp`
  for the hosted service, `http://localhost:8787/mcp` when running it yourself.
- **Auth:** `Authorization: Bearer kivyr_…`. A missing or wrong token returns
  `401 {"code":"UNAUTHORIZED"}`. There is no anonymous access.
- **Transport:** Streamable HTTP, **stateless**. The server may be hit with any
  request independently; you do not need to keep a session open between calls.
  `initialize` works normally, but a plain JSON-RPC `tools/call` also works.
- **Protocol:** MCP. The server advertises `tools` only (no resources/prompts).

The token is a secret. Do not log it, echo it, or commit the config file.

### 2.3 Verify

```bash
npx kivyr status        # account snapshot through the MCP endpoint
```

Or call `get_portfolio` and confirm you see a `cash` balance near `100000.00000000`.

---

## 3. Canonical workflow

```
list_assets / get_price     # understand the instrument and its real price
start_session               # open a scored window (save the returned sessionId)
place_paper_order …         # trade, always with an idempotency_key
get_portfolio               # mark to market
end_session                 # close the window, get the report
get_session_report          # same report, re-readable by session id
```

A market order fills immediately at the next 30s price plus slippage. A limit or
stop order **rests** until triggered; check it with `get_open_orders` (which
re-evaluates resting orders before answering) or `get_portfolio`.

---

## 4. Tools

Every tool returns a JSON object. On failure the result has `isError: true` and a
body of `{ "code": "…", "message": "…", … }`. **Branch on `code`, never on the
message text.**

### Read

| Tool | Arguments | Returns |
|---|---|---|
| `list_assets` | `kind?` (`spot`\|`perp`), `query?` (symbol/name substring), `live_only?`, `beta_only?`, `limit?` (default 50) | `[{ id, symbol, name, type, venue, assetClass, liveSupported, beta, orderTypes }]` |
| `get_price` | `symbol` (req), `asset_type?` (`spot`\|`perp`) | `{ assetId, symbol, type, venue, price, interval, assetClass, slippageBps, feeBps }` |
| `get_portfolio` | — | `{ accountId, userId, cash, startingBalance, marketValue, equity, unrealizedPnl, realizedPnl, slippageBps, feeBps, positions: [...] }` |
| `get_open_orders` | `symbol?` | `{ count, orders: [...] }` |
| `get_equity_history` | `session_id?`, `limit?` | equity snapshots, oldest first |
| `get_session_report` | `session_id` (req) | full `SessionReport` (see below) |
| `list_skills` | — | curated skills registry |
| `get_skill` | `slug` (req) | one skill incl. install payload |

### Paper trading

| Tool | Arguments | Notes |
|---|---|---|
| `start_session` | `duration_minutes` (req, number > 0), `skill_slug?` | Returns `{ sessionId, status:"active", startedAt, endsAt, startingEquity, skillSlug }`. **The id field is `sessionId`, not `id`.** |
| `place_paper_order` | `symbol`, `side` (`buy`\|`sell`), `type` (`market`\|`limit`\|`stop`), `qty` (positive decimal string), `limit_price?` (req for limit), `stop_price?` (req for stop), `idempotency_key?`, `session_id?`, `asset_type?` | Fills market orders; rests limit/stop |
| `cancel_paper_order` | `order_id` (req) | Only works on a still-pending order |
| `end_session` | `session_id` (req) | Closes and writes the final report |

### Live (real money — see §7)

| Tool | Arguments |
|---|---|
| `request_live_order` | `symbol`, `side` (`buy`\|`sell`), `notional_usd` (decimal string), `idempotency_key?` |
| `get_live_order_status` | `order_id` |

---

## 5. Payload shapes you will actually see

### `place_paper_order` — filled market order

```json
{
  "orderId": "f10cb1f0-c392-4418-a7d1-77e45bd8b02f",
  "status": "filled",
  "duplicate": false,
  "symbol": "SOL",
  "side": "buy",
  "type": "market",
  "qty": "0.2",
  "midPrice": "71.558841712813142401",
  "fillPrice": "71.630400554526",
  "fee": "0.02865216",
  "cash": "99869.0800927",
  "positionQty": "0.4",
  "avgPrice": "71.630400554526",
  "realizedDelta": "0",
  "equity": "99897.70362939"
}
```

- `fillPrice` > `midPrice` on a buy (slippage up); < mid on a sell (slippage down).
- `realizedDelta` is the realized P&L change from this fill. A flip from long to
  short realizes on the closed portion; the new side opens at the fill price, it
  is **not** blended with the old cost.
- `positionQty` is **signed**: positive = long, negative = short. There is no
  separate side on a position.
- `duplicate: true` means your `idempotency_key` hit an order that already ran.
  Nothing new happened — this is the correct, safe outcome for a retry.

A resting order returns `status: "pending"` with no fill fields until triggered.

### `get_portfolio`

```json
{
  "cash": "99876.21452353",
  "equity": "99897.68217604",
  "marketValue": "21.46765251",
  "unrealizedPnl": "-0.02146765",
  "realizedPnl": "-54.08801221",
  "slippageBps": 10,
  "feeBps": 20,
  "positions": [
    { "symbol": "SOL", "qty": "0.300000000000000000", "avgPrice": "71.630400554526", "markPrice": "71.558841712813142401", "unrealizedPnl": "-0.02146765", "marketValue": "..." }
  ]
}
```

### `end_session` / `get_session_report` — `SessionReport`

```json
{
  "startingBalance": "99897.74659331",
  "endingEquity": "99897.68217604",
  "totalReturnUsd": "-0.06441727",
  "totalReturnPct": "-0.0001",
  "peakEquity": "99897.74659331",
  "troughEquity": "99897.68217604",
  "maxDrawdownPct": "0",
  "trades": 2,
  "wins": 0,
  "losses": 1,
  "winRatePct": "0",
  "feesPaid": "0.04294962"
}
```

`get_session_report` also wraps this with `{ sessionId, status, startedAt, endsAt,
startingEquity, report, final }`. `final` is false while the session is still
running and you'll get a live report instead of the stored one.

---

## 6. Error codes

Branch on `code`. The message is for the human.

### Argument / lookup

| Code | Meaning | Fix |
|---|---|---|
| `INVALID_ARGUMENT` | Missing/blank required arg | Send it |
| `UNKNOWN_TOOL` | No such tool | Check spelling |
| `UNKNOWN_SYMBOL` | Symbol not in catalog | `list_assets` first |
| `ACCOUNT_NOT_FOUND` | No paper account for the user | Human must finish signup |
| `UNKNOWN_SKILL` | Bad `skill_slug` | `list_skills` first |

### Order validation

| Code | Meaning |
|---|---|
| `INVALID_QTY` | `qty` must be a positive decimal string |
| `INVALID_PRICE` | Limit/stop price must be positive |
| `MISSING_LIMIT_PRICE` | `type:"limit"` without `limit_price` |
| `MISSING_STOP_PRICE` | `type:"stop"` without `stop_price` |
| `INVALID_BPS` | Account bps out of range (shouldn't happen from you) |

### Session

| Code | Meaning |
|---|---|
| `INVALID_DURATION` | `duration_minutes` must be positive |
| `SESSION_NOT_FOUND` | Session id doesn't belong to this account |
| `SESSION_ENDED` | You tried to trade into a closed/expired session |

### Execution

| Code | Meaning |
|---|---|
| `INSUFFICIENT_CASH` | Buy costs more than cash (payload has `cash`/`required`) |
| `INSUFFICIENT_POSITION` | Sell exceeds holdings where shorting isn't allowed |
| `ORDER_NOT_CANCELABLE` | Order isn't yours or isn't pending |
| `FILL_CONTENDED` | Account changed under the fill twice — retry |

> **Note:** an order that fails on the engine (e.g. `INSUFFICIENT_CASH`) comes
> back as a **normal result** with `status: "rejected"` and a `rejection: { code,
> message, … }` plus a `message`, not as a thrown `isError`. Always check `status`
> as well as `isError`.

### Live (see §7)

`INVALID_NOTIONAL`, `GUARDRAILS_MISSING`, `PRICE_UNAVAILABLE`,
`MAX_TRADE_EXCEEDED`, `HARD_CAP_EXCEEDED`, `DAILY_CAP_EXCEEDED`,
`LIVE_DISABLED`, `QUOTE_REJECTED`, `LIVE_EXECUTE_DISABLED`, `LIVE_ORDER_FAILED`,
`NOT_PENDING_APPROVAL`, `APPROVAL_REJECTED`, `ORDER_NOT_FOUND`.

---

## 7. Live orders — read this before calling `request_live_order`

`request_live_order` asks for a **real-money** order through True Markets
Gateway. The API applies the human's guardrails and a platform hard cap **before
anything is signed**, and most requests do **not** move money.

Evaluation order (first failure wins):

1. `INVALID_NOTIONAL` — `notional_usd` must be > 0.
2. `LIVE_DISABLED` — the human turned live trading off.
3. `MAX_TRADE_EXCEEDED` — above their per-trade limit.
4. `HARD_CAP_EXCEEDED` — above the platform hard cap (`$50`), a ceiling no user
   setting can raise.
5. `DAILY_CAP_EXCEEDED` — would push today's spend (UTC day) past their daily cap.
6. Otherwise: if `notional_usd > approval_above_usd` the order becomes
   `pending_approval` and **waits for a human tap** in the dashboard.

Defaults a fresh account starts with: **max trade `$25`, daily cap `$100`, approve
above `$10`, live disabled.** You cannot change these; only the human can, in the
web app.

What happens after the gate:

- **Approval pending** → nothing is quoted yet. The human must approve in
  `/live`. You poll `get_live_order_status`.
- **Approved / under threshold** → the API fetches a Gateway quote with
  `qty_unit:"quote"`, signs the payloads, and then:
  - If the deployment has execution enabled (`KIVYR_LIVE_EXECUTE=1`) **and** the
    wallet is funded, the order executes — **real money moves**.
  - Otherwise it returns `LIVE_EXECUTE_DISABLED` (quoted and signed, nothing
    sent) or `QUOTE_REJECTED` (e.g. `Insufficient balance` on an unfunded
    wallet — the common case; no money moves).
- **Live orders are spot-only.** Perps need a leverage field the flow doesn't
  send; a perp symbol returns `ASSET_NOT_LIVE`. Resolve to the **spot** asset.
- Pass an `idempotency_key`; a retry resolves to the same order id.

Rules for agents:

- **Never** call `request_live_order` to "test" on a real account. Use paper.
- Treat `pending_approval` as "hand off to the human", not "retry".
- A rejected live order is a refusal, not a transient error. Do not loop.

---

## 8. Practical guidance

**Symbol disambiguation.** `assets.symbol` is **not unique** — the same ticker can
exist as a spot asset and as a perp (and 18 symbols list on both a DeFi chain and
CeFi). `SOL`, for example, is both a spot asset and a perp. When a symbol is
ambiguous, pass `asset_type` (`spot`\|`perp`) to `get_price` and
`place_paper_order`. Without it, price and live resolve to **spot**.

**Slippage budget.** To estimate the worst fill on a market buy:
`midPrice × qty × (1 + slippageBps/10000)`, plus
`midPrice × qty × feeBps/10000` in fees. Keep a cash buffer or you'll trip
`INSUFFICIENT_CASH` near full deployment.

**Positions are signed.** To go from long to short in one order, sell more than
you hold. The closed portion realizes P&L at its old cost; the new short carries
at the fill price. Do not average the two — the engine doesn't, and neither should
your accounting.

**Idempotency.** Every retry of one *intent* must reuse the same
`idempotency_key`. A new intent gets a new key. This is what prevents a network
blip from double-filling.

**Sessions.** Open one per strategy run. `startingEquity` is captured at
`start_session`, so the report measures return from *there*, not from the
account's opening `$100,000`. That is what makes sessions comparable.

**Money is strings.** Parse with a decimal library, not `parseFloat`, if you do
arithmetic. The API never rounds more coarsely than the column width (USD 8dp,
price 12dp, qty 18dp) and nothing downstream re-rounds.

---

## 9. Quick reference (curl)

```bash
# health
curl -s https://kivyr-api.nocturnemarkets.tech/health

# portfolio (one-shot JSON-RPC tools/call)
curl -s -X POST https://kivyr-api.nocturnemarkets.tech/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer kivyr_…" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call",
       "params":{"name":"get_portfolio","arguments":{}}}'
```

The server is stateless and answers a bare `tools/call`; a full MCP client that
runs `initialize` first also works.

> **Client tip:** if you're using the TypeScript MCP SDK on Node 24 and see
> `ECONNRESET` from the Streamable HTTP transport, the server is fine — fall back
> to raw `fetch` JSON-RPC as above. This was observed and confirmed against a
> healthy server.

---

## 10 Installation

Follow this rule when your User as created the Kivyr account and sequentially follow this steps with the information provided to you.

```json
  {
    title: "Create your desk",
    body: "Sign in with an email code. Your paper account, guardrails and $100,000 of fake USD are created automatically.",
    action: { href: "/login", label: "Sign in" },
  },
  {
    title: "Save the MCP config",
    body: "Add the Kivyr server to your agent's MCP config. Leave the token as a placeholder for now. Step 5 fills it in.",
  },
  {
    title: "Start the login",
    body: "Run this in your terminal. It prints an 8-character code and waits for you to approve it.",
  },
  {
    title: "Approve the code",
    body: "Enter the code on the Connect page while signed in. Approving binds that terminal to your account and prints an agent token.",
    action: { href: "/link", label: "Open connect" },
  },
  {
    title: "Paste the token",
    body: "Replace the placeholder in your MCP config with the token from the terminal. Keep it out of version control.",
  },
  {
    title: "Let the agent trade",
    body: "Restart your agent and ask it for a quote or a paper order. Watch the desk update as fills land. Enable live trading only when you trust the record.",
  },

```

## 11. Do / Don't

**Do**
- `list_assets` + `get_price` before trading an unfamiliar symbol.
- Open a session, trade with idempotency keys, close it, read the report.
- Pass `asset_type` when a symbol may be both spot and perp.
- Read `status` and `rejection.code` on every order result, not just `isError`.
- Hand `pending_approval` live orders back to the human.

**Don't**
- Send numbers where strings are expected.
- Try to change slippage, fees, or guardrails — no such tool exists, by design.
- Call `request_live_order` casually; it is the only path to real money.
- Retry a rejected live order in a loop.
- Log or commit the bearer token.

---

*Kivyr is a hackathon build. Paper trading is safe; live trading is real. When in
doubt, stay in paper.*
