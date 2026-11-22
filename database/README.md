# Database

Postgres on Supabase. Migrations are plain SQL, applied in filename order.

## Applying

Either paste each file, in order, into the Supabase SQL editor, or use the CLI:

```bash
supabase link --project-ref <ref>
supabase db push
```

`0008_realtime.sql` alters the `supabase_realtime` publication, which only
exists on a Supabase project — not on a bare local Postgres.

`0009_paper_execute.sql` defines `paper_execute_fill`, the only way paper money
moves. See [The paper write path](#the-paper-write-path).

## Schema

| Table | Owner | Purpose |
|---|---|---|
| `assets` | service role writes | Gateway catalog, synced by `api/scripts/sync-assets.ts` |
| `profiles` | user reads/edits own | One row per auth user |
| `agent_tokens` | API writes, user reads | Hashed MCP bearer tokens |
| `device_codes` | API only | CLI login handshake |
| `skills`, `user_skills` | seeded / user | Curated registry and installs |
| `paper_accounts` | service role writes | Fake USD balance, user's slippage + fee |
| `sessions` | service role writes | A timed paper run |
| `paper_orders`, `paper_fills` | service role writes | Paper orders and their fills |
| `positions` | service role writes | Open positions per paper account |
| `equity_snapshots` | service role writes | Equity curve points |
| `guardrails` | user reads/edits own | Live-trading limits |
| `live_orders` | API only | Real Gateway orders |

## RLS rules

Every user-owned table has RLS enabled with no permissive catch-all:

- **Read your own rows only.** `profile.id = auth.uid()`, or for child tables an
  `exists` check up through `paper_accounts.user_id`.
- **The browser never writes money.** `paper_accounts` grants `update` on
  `slippage_bps` and `fee_bps` only. `cash_balance`, `positions`,
  `equity_snapshots` and `paper_fills` are select-only for `authenticated`;
  every write comes from the API or worker with the service role.
- **Agents cannot change settings.** No MCP tool writes `paper_accounts` or
  `guardrails`, and agent tokens are not Supabase sessions, so they cannot reach
  PostgREST at all.
- **Paper money moves through one function.** `paper_execute_fill` is the only
  writer of `cash_balance` and `positions`, and only `service_role` may execute
  it.
- **`device_codes` has no policy.** It is revoked from `anon` and
  `authenticated` entirely: a client able to read it could mint its own token.
- **`live_orders` is select-only.** Approval runs through the API, so the
  guardrail check cannot be bypassed by writing directly.
- **`assets` and `skills` are public reads.** Reference data, identical for all
  users, written only by the service role.

## The paper write path

Paper money moves in exactly one place: `public.paper_execute_fill`, defined in
`0009_paper_execute.sql`. Nothing else in the schema can change
`paper_accounts.cash_balance` or `positions`.

The function does not do arithmetic. `packages/engine` computes the new cash,
position and P&L; the function stores them. What it adds is failure handling
that pure functions cannot:

1. **Lock.** `select ... for update` on the account row, so two agents cannot
   interleave a read-modify-write.
2. **Reject stale input.** The caller passes the cash and position qty it
   computed from. If either moved, the call raises `STALE_ACCOUNT` or
   `STALE_POSITION` instead of overwriting a newer value with a figure derived
   from an old one.
3. **Write atomically.** Cash, position upsert, fill row, order status and
   equity snapshot all land, or none of them do.
4. **Stay idempotent.** An order that is already `filled` returns
   `{filled: false, reason: "already_filled"}` rather than filling twice.

It is `security definer` with `set search_path = ''`, executable by
`service_role` only. The default `execute` grant to `PUBLIC` is revoked
explicitly, because a browser that could call this function could mint a fill.

A closed position stays in `positions` at `qty = 0` with its realized P&L. That
keeps the dashboard honest, and it makes `sum(realized_pnl)` a valid total —
which is what `api/scripts/paper-db-session.ts` reconciles against.

### Numerics leave as text

PostgREST serialises a `numeric` column as a JSON **number**, and `JSON.parse`
turns that into a float. Every read of a money column therefore uses an explicit
cast: `select=cash_balance::text`. `api/src/db/client.ts` documents this, and
`api/src/paper/store.ts` is the only file that names these columns.

It also returns **snake_case** keys. Every store read maps the row explicitly
rather than declaring the response to be the domain type: the two shapes are not
the same, and assuming they were produced `undefined` for `avgPrice` and
`realizedPnl` that only surfaced as a Decimal error during reconciliation.

## Why `positions` is keyed by `asset_id`

`assets.symbol` is not unique. The real catalog lists 18 symbols on both a defi
chain and CeFi, and a perp can share a symbol with a spot listing. Keying
positions on `(account_id, symbol)` would merge two distinct instruments into
one row and corrupt `avg_price`. The primary key is `(account_id, asset_id)`,
with `symbol` denormalised for display.

## Number types

| Meaning | Type |
|---|---|
| USD | `numeric(20, 8)` |
| Price | `numeric(30, 12)` |
| Quantity | `numeric(38, 18)` |

No floats anywhere. Postgres `numeric` maps to a decimal string over the wire,
which is why the app layer keeps them as strings too.
