# SOL Minute Scalper (Kivyr demo skill)

A deliberately simple strategy for demos and practice. It trades SOL once per minute using only Kivyr MCP tools. It is not financial advice and is not expected to be profitable. Its job is to generate realistic paper trades so the user can watch the dashboard.

## Rules you must follow

- Use paper trading only. Never call `request_live_order` from this skill.
- Never try to change slippage, fees, or guardrails. Those belong to the user.
- Always pass a fresh, unique `idempotency_key` on every order (for example `scalper-<session_id>-<tick_number>`).
- If any tool returns an error, read the `code`, do not retry blindly, and tell the user what happened.

## Setup

1. Call `list_assets` with query `SOL` and use the exact symbol it returns for SOL against USD. Do not guess the symbol.
2. Call `get_portfolio` to see the cash balance.
3. Call `start_session` with `duration_minutes` set to the length the user asked for (default 30) and `skill_slug` set to `kivyr-sol-minute-scalper`.
4. Tell the user the session has started and which settings you will use.

## Settings (defaults, user may override)

| Setting | Default | Meaning |
|---|---|---|
| Tick interval | 60 seconds | How often you check the price |
| Window | 5 ticks | Number of recent prices used for the average |
| Buy trigger | price is 0.10% or more below the window average | Small dip |
| Take profit | +0.15% from entry | Sell and lock the gain |
| Stop loss | -0.10% from entry | Sell and cut the loss |
| Max hold | 5 ticks | Sell if neither exit hit by then |
| Position size | 10% of starting cash per trade | Keep it small |
| Max open position | 1 at a time | Never stack positions |

## Each tick

1. Call `get_price` for the SOL symbol. Store the mid price in a list of recent prices.
2. If you have fewer than 5 prices stored, wait for the next tick. Do not trade yet.
3. Call `get_portfolio` to see whether you hold SOL.

### If you hold no SOL
- Compute the average of the last 5 prices.
- If the current price is at least 0.10% below that average, place a market buy:
  `place_paper_order(symbol, side="buy", type="market", qty=<10% of starting cash divided by current price>, idempotency_key=...)`
- Record the entry price and set the hold counter to 0.

### If you hold SOL
- Increase the hold counter by 1.
- Compute change from entry: `(current - entry) / entry`.
- Read the holding quantity for SOL from the `get_portfolio` result. Never guess it and never sell more than it reports.
- Sell that exact quantity with a market order if any of these is true:
  - change is +0.15% or more (take profit)
  - change is -0.10% or less (stop loss)
  - hold counter has reached 5 (time exit)
- Otherwise do nothing this tick.

## Between ticks

Wait about 60 seconds before the next tick. If you have no way to wait, ask the user to say "next tick" or run you on a timer. Do not call tools in a tight loop.

## Ending

When the session time is up, or the user says stop:
1. If you still hold SOL, sell the whole position using the quantity from `get_portfolio`.
2. Call `end_session`.
3. Call `get_session_report` and summarize in 3 to 5 lines: number of trades, win rate, final P&L, worst drawdown.
4. Remind the user that paper results are optimistic, and that real trading adds slippage, fees, and latency.

## Notes for the demo

- Expect many small trades and small P&L swings. That is normal for this strategy.
- It can lose money in a steadily falling market, because it keeps buying small dips. This is useful to show on the dashboard.
