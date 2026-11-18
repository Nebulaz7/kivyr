# Kivyr: Project Overview and Implementation Plan

Pronounced "Kiv-ear". Target: True Markets "Build the Next Fintech App" hackathon.
Builder: solo. Build window: 5 full build days at about 15h/day, then a buffer for polish and submission.

---

## 1. About Kivyr

**Tagline:** Paper trade with your agent. Go live when it works.

Kivyr is a web app and MCP server that lets anyone connect their AI agent to a safe trading practice environment, watch how the agent trades on live market prices with fake money, improve the strategy, and then switch the same setup to real money through the True Markets Gateway API.

### The problem

- Every trade needs a strategy, and AI agents can now act on one. But letting an untested agent trade real money is a bad idea.
- Most agent trading setups are a pile of scripts. There is no easy way to see what the agent did, how it performed, or whether the strategy is any good before real funds are at risk.
- Gateway trades use real funds, so builders and users need somewhere to test first.

### The solution

1. **Connect your agent in one command.** `npx kivyr login` then `npx kivyr connect`. The agent now has Kivyr tools over MCP.
2. **Install trading skills.** A curated registry of existing, proven community trading skills and strategies, each credited and linked to its source.
3. **Paper trade on real prices.** Fake USD balance, real market prices. Run a 30 minute session or longer and watch it live.
4. **Stay in control of realism.** The user sets their own slippage budget and fee assumptions. No hidden formula. The agent can read these settings but never change them.
5. **See everything.** Dashboard with equity curve, positions, trade log, per-session report, win rate, drawdown.
6. **Go live.** When the strategy proves itself, flip one switch. Orders route through True Markets Gateway with hard guardrails (max trade size, daily cap, approval threshold).

### Why it fits the challenge

It is an app that invests and trades, with Gateway as the live execution layer. It also hits the "AI agent platforms" use case from the Gateway docs. Judging maps like this:

| Criterion | How Kivyr answers it |
|---|---|
| UX | Live dashboard, one-command agent connect, clear paper vs live separation |
| Innovation | Agent-native paper trading plus skills registry plus graduation to live |
| Technical execution | MCP server, device-login CLI, paper engine, Gateway signing, guardrails |
| Production readiness | Guardrails, idempotency, RLS, error states, deployed and live |

### Scope

**In v1:** web app, auth, paper engine, MCP server, CLI, curated skills registry, dashboard, live trading via Gateway with guardrails, perps and memecoins marked Beta (paper only unless Gateway supports them live).

**Roadmap only (not built):** rented always-on cloud sandboxes for agents, skill publishing and ratings, team accounts, mobile app.

---

## 2. Architecture

```
                     +---------------------+
   Browser  -------> |  Next.js (Vercel)   |  UI only
                     +----------+----------+
                                |  Supabase JS (anon key + RLS)
                                v
   +----------------------  Supabase  ----------------------+
   | Postgres, Auth, Realtime                               |
   +---------^---------------------------------^------------+
             |                                 |
   service role key                    service role key
             |                                 |
  +----------+-----------+          +----------+-----------+
  | API + MCP (Railway)  |          | Worker (your VM)     |
  | Hono + TypeScript    |          | price poll, limit/   |
  | MCP streamable HTTP  |          | stop eval, snapshots |
  | Gateway signing      |          | session closing      |
  +----------+-----------+          +----------------------+
             |
             v
     True Markets Gateway + Market Data
```

### Rules that never bend

- Gateway org API key and signer key exist **only** on the API service. Never in the browser, never on the VM.
- The worker is an optimization. The API also lazily evaluates pending orders on every agent call and dashboard load, so a dead worker does not break paper trading.
- Paper and live are separate tables and separate code paths. Mode is explicit on every order.
- Agents cannot change slippage, fees, or guardrails. Those are user-only.
- All money and quantity columns use `numeric`, never floats.

### Stack

| Layer | Choice |
|---|---|
| Web | Next.js App Router, TypeScript, Tailwind, shadcn/ui, Framer Motion |
| Charts | lightweight-charts (price), Recharts (equity) |
| DB, auth, realtime | Supabase |
| API + MCP | Hono (or Fastify), `@modelcontextprotocol/sdk`, streamable HTTP transport |
| Worker | Node process under pm2 or Docker with a memory cap, on the VM |
| CLI | `citty` or `commander`, published to npm as `kivyr` |
| Hosting | Vercel (web), Railway or Fly (API), VM (worker) |
| Reverse proxy / TLS | Provided by Railway/Fly for the API; Caddy only if self-hosting |

### Monorepo layout (pnpm workspaces)

```
kivyr/
  apps/web          Next.js dashboard
  apps/api          Hono API + MCP server + Gateway client
  apps/worker       background loop
  packages/shared   zod schemas, types, constants (the contract)
  packages/cli      npm package "kivyr"
  AGENTS.md         instructions for your coding agent
```

Put the shared zod schemas in `packages/shared` first. Every service imports from it, which keeps your coding agent from drifting between services.

---

## 3. Data model (Supabase Postgres)

RLS on every user-owned table. Service role only for API and worker.

```
profiles(id -> auth.users, gateway_user_id, created_at)
agent_tokens(id, user_id, name, token_hash, last_used_at, revoked_at, created_at)
device_codes(device_code pk, user_code, user_id null, status, expires_at)

paper_accounts(id, user_id, cash_balance, starting_balance, slippage_bps, fee_bps, created_at)
sessions(id, account_id, agent_token_id, skill_id null, status, started_at, ends_at, ended_at)
paper_orders(id, account_id, session_id, idempotency_key unique per account,
             symbol, side, type, qty, limit_price, stop_price,
             slippage_bps snapshot, status, created_at)
paper_fills(id, order_id, mid_price, fill_price, qty, fee, filled_at)
positions(account_id, symbol, qty, avg_price, pk(account_id, symbol))
equity_snapshots(account_id, session_id, ts, equity, cash)

assets(symbol pk, gateway_asset_id, kind, live_supported, beta)
skills(id, slug, name, author, source_url, description, category,
       traction_note, beta, mcp_tested, install_payload jsonb)
user_skills(user_id, skill_id, installed_at)

guardrails(user_id pk, live_enabled, max_trade_usd, daily_cap_usd, approval_above_usd)
live_orders(id, user_id, agent_token_id, gateway_order_id, symbol, side, qty,
            status, approval_status, error, created_at)
```

Key details:

- `slippage_bps` is snapshotted on each order so later setting changes never rewrite history.
- `idempotency_key` prevents double fills when an agent retries.
- `assets.live_supported` drives the "Paper only" labels in the UI.
- Positions and cash update in the same DB transaction as the fill.

---

## 4. Paper engine rules

- **Market order:** fills immediately at `mid_price` adjusted by the user's slippage setting (adverse direction), plus fee at `fee_bps`.
- **Slippage control:** user sets a budget in bps, optionally a plus or minus range. Default is pre-filled, with a hint showing typical real slippage so users do not set 0% and fool themselves. Reported Gateway programmatic fee is about 20 bps, so default `fee_bps` to 20 until verified.
- **Limit and stop orders:** evaluated by the worker each tick and lazily by the API.
- **Sessions:** `start_session(duration)` sets `ends_at`. Worker closes expired sessions, writes the final equity snapshot, and produces the report.
- **Equity snapshots:** every 30 to 60 seconds during an active session.
- **Insufficient cash or position:** structured error, never a silent failure.

---

## 5. MCP tools

Short, literal descriptions. Agents choose tools from descriptions, so wording matters.

**Read**
- `list_assets(kind?, query?)` with `live_supported` and `beta` flags
- `get_price(symbol)` returns mid price and the user's current slippage and fee settings
- `get_portfolio()` cash, positions, equity, P&L
- `get_open_orders()`
- `get_equity_history(session_id?, range?)`
- `get_session_report(session_id)`
- `list_skills()`, `get_skill(slug)`

**Paper**
- `start_session(duration_minutes, skill_slug?)`, `end_session(session_id)`
- `place_paper_order(symbol, side, type, qty, limit_price?, stop_price?, idempotency_key)`
- `cancel_paper_order(order_id)`

**Live**
- `request_live_order(symbol, side, qty, idempotency_key)` runs guardrails, then executes or creates a pending approval
- `get_live_order_status(order_id)`

**Error format:** `{ code: "GUARDRAIL_MAX_TRADE", limit: 50, message: "..." }`

No tool exists to change slippage, fees, or guardrails.

---

## 6. CLI

Device login flow, like `gh auth login`.

1. `npx kivyr login` calls the API, prints a short code and URL.
2. User opens the URL while signed in on the web app and approves the code.
3. CLI polls, receives a per-agent token, stores it in `~/.config/kivyr/`.

Commands: `login`, `logout`, `whoami`, `connect` (writes MCP config for the user's agent), `skills list`, `skills install <slug>`, `status`.

Tokens are stored hashed, shown once, revocable from the dashboard.

---

## 7. Gateway integration

Flow (from the docs): mint org token from API key (valid 1 hour, no refresh), send with `TM-On-Behalf-Of: <user id>`, create order, receive unsigned payloads, sign each with the signer key, post signatures to execute.

- Create a Gateway user per Kivyr user on signup (maps to `profiles.gateway_user_id`).
- Cache the org token in memory, refresh before expiry.
- Funding flow: show the user's deposit address and balance in the app.
- Live order pipeline: guardrails check, create order, sign, execute, poll status, write `live_orders`.
- Treat every trade as real money. Use $2 to $5 test trades.

Open items to verify on day 1 (see section 10): fees, funding path, supported asset list, whether perps and memecoins are live-tradable.

---

## 8. Skills registry (curated, not built)

You are not building a marketplace. You are researching existing trading skills and strategies that already have traction, then listing them.

For each entry store: name, original author, source link, what it does, category, why it has traction, `mcp_tested` flag, beta flag, and `install_payload` (the skill file contents or install instruction).

Rules:
- Credit and link the original author on every entry.
- Only mark `mcp_tested = true` after you run it through Kivyr's MCP tools yourself.
- Start with 4 to 6 skills. Quality over count.
- Perps and memecoin skills carry a Beta tag.

---

## 9. Day-by-day build plan

Dates assume today is Tue Nov 17. Registration closes in about 12 days, so confirm the real submission deadline on the hackathon Schedule tab and treat it as the hard stop.

### Day 0 (tonight, Nov 17): setup, 2 to 3 hours
- [x] Create monorepo, shared package, `AGENTS.md` for your coding agent
- [x] Reserve npm name `kivyr`, GitHub repo, domain
- [ ] Create Supabase project, Railway project, Vercel project
- [x] Sign up on the True Markets dashboard, create an org API key and signer key
- [ ] Ask in their Discord: fees, sandbox, funding path, perps and memecoin support, rate limits, market data access

### Day 1 (Nov 18): de-risk Gateway and lay the foundation
- [x] Run the Gateway quickstart. Create a user, fund, place one real $2 to $5 trade end to end
- [x] Fetch the asset catalog and fill the `assets` table, set `live_supported` and `beta`
- [x] Find the price source (True Markets market data if available) and map symbols to `gateway_asset_id`
- [ ] Write the full SQL schema, RLS policies, migrations
- [ ] Supabase Auth in the web app (sign in, sign up)
- [ ] Wrap Gateway in a typed client inside `apps/api` with token caching
- **Exit criteria:** a real trade has executed through your own code, and symbol mapping works.

### Day 2 (Nov 19): paper engine and worker
- [ ] Price service with caching and a fallback source
- [ ] Paper engine: market orders, fills, positions, cash, fees, slippage snapshot
- [ ] Limit and stop orders, session lifecycle, equity snapshots
- [ ] Worker loop on the VM (pm2 or Docker with memory cap), plus lazy evaluation in the API
- [ ] Unit tests for engine math (fills, avg price, P&L, insufficient funds, idempotency)
- **Exit criteria:** you can run a full paper session through test scripts with correct P&L.

### Day 3 (Nov 20): MCP server, auth, CLI
- [ ] Agent token issuance and hashing, device login endpoints
- [ ] MCP server on the API with all tools and structured errors
- [ ] CLI: login, connect, whoami, skills list and install, publish to npm
- [ ] Test with a real agent (Claude Code or similar): connect, start session, place orders, read report
- **Exit criteria:** `npx kivyr login` and `connect` work, and a real agent paper trades through MCP.

### Day 4 (Nov 21): dashboard and registry (UX day)
- [ ] Landing page
- [ ] Dashboard: equity curve, positions, recent agent activity, realtime via Supabase
- [ ] Session view: live trade feed, session report, drawdown, win rate
- [ ] Settings: slippage and fee controls, token management
- [ ] Skills registry page with Beta tags, source credits, install command
- [ ] Empty, loading, and error states everywhere
- **Exit criteria:** the whole demo story is clickable in the UI with no placeholder screens.

### Day 5 (Nov 22): go-live flow and hardening
- [ ] Guardrails UI and enforcement (max trade, daily cap, approval threshold)
- [ ] Live order pipeline end to end, approval modal in the dashboard
- [ ] Funding screen with balance and deposit address
- [ ] "Paper only" labels for assets that cannot go live
- [ ] Audit: signer key only on API, RLS tested, idempotency tested, paper and live never mixed
- [ ] Deploy everything to production URLs
- **Exit criteria:** one real small trade goes live from the dashboard after a paper session.

### Buffer (Nov 23 to submission): polish and ship
- [ ] Fix rough edges found during full end-to-end runs
- [ ] Finish and test all 4 to 6 registry skills
- [ ] Record the demo video (script in section 11)
- [ ] README with architecture diagram, setup, and honest limitations
- [ ] Project summary text, demo link, GitHub repo
- [ ] **Submit at least one day before the deadline**

---

## 10. Things to verify early (do not assume)

| Question | Why it matters | Where to ask |
|---|---|---|
| Is Gateway free to integrate, and what are per-trade fees? | One third-party source reports 0.20% for programmatic flow, unconfirmed from official docs | Dashboard, docs FAQ, Discord |
| Is there a sandbox or testnet? | Docs say trades use real funds | Discord |
| Does the Market Data API exist for free, with websocket or REST, and which assets? | Paper prices need a feed | Docs nav, Discord |
| Are perps and memecoins tradable live through Gateway? | Decides "Paper only" labels | `GET /assets` |
| Do tokenized stocks work for a user in Nigeria? | Docs exclude US and UK, not Nigeria, but confirm | Discord |
| Funding path for a new user wallet | Needed for the live demo | Docs funding guide |
| Rate limits | Decides polling design | Docs, Discord |

If the market data feed is unavailable or limited, fall back to a public price source for paper pricing and clearly label it. Do not let this block day 2.

---

## 11. Demo video script (about 3 minutes)

1. **Hook (15s):** "Agents can trade. Nobody should trust them with real money on day one."
2. **Connect (30s):** run `npx kivyr login`, approve in browser, run `connect`.
3. **Skill (20s):** browse the registry, install one skill.
4. **Paper session (60s):** agent runs a 30 minute session (sped up or pre-recorded), dashboard shows live trades and equity curve.
5. **Control (20s):** change slippage budget, show the agent cannot change it.
6. **Go live (40s):** guardrails screen, approve, one real trade lands through Gateway, show the confirmation.
7. **Close (15s):** roadmap slide (cloud sandboxes, skill publishing), tagline.

---

## 12. Submission checklist

- [ ] Project summary
- [ ] Demo video
- [ ] Live demo URL
- [ ] Public GitHub repo with README
- [ ] Gateway integrated on at least one surface, and live
- [ ] Prize-relevant screenshots for the submission page

---

## 13. Risk register

| Risk | Mitigation |
|---|---|
| Gateway signing or funding blocks you | Do the real trade on Day 1 before anything else |
| No usable market data | Fallback price source, label it |
| VM goes down | API lazy evaluation keeps paper trading correct |
| Agent behaves badly during demo | Rehearse the exact flow, use a pre-tested skill, keep guardrails tight |
| Scope creep from your coding agent | Contract-first shared schemas, small tasks, review diffs |
| Real money mistake | Caps on live trades, small test amounts, paper and live fully separated |

---

## 14. Working with your coding agent

- Write `AGENTS.md` first: stack, repo layout, the rules in section 2, the "never do" list (never expose keys, never mix paper and live, never add tools that change user settings).
- Give it one scoped task at a time with exit criteria from the day plan.
- Have it write tests for the paper engine before the UI exists. That math has to be right.
- Review every diff that touches signing, guardrails, or RLS yourself.

# Resources

https://docs.truemarkets.co/gateway
