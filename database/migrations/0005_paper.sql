-- Paper trading. Separate tables and a separate code path from live, so the
-- two can never be confused for one another.
--
-- Numeric choices, applied consistently across the schema:
--   USD amounts   numeric(20, 8)
--   prices        numeric(30, 12)
--   quantities    numeric(38, 18)
-- Never float. A float avg_price is where a demo equity curve quietly stops
-- matching the arithmetic.

create table if not exists public.paper_accounts (
  id uuid primary key default gen_random_uuid(),
  -- One paper account per user in v1.
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  cash_balance numeric(20, 8) not null default 100000,
  starting_balance numeric(20, 8) not null default 100000,
  -- The user's own realism settings. Snapshotted onto every order, so changing
  -- them later never rewrites history.
  slippage_bps integer not null default 10 check (slippage_bps between 0 and 1000),
  -- 20 bps to match the fee True Markets reports for programmatic flow.
  -- Still unconfirmed; revisit once their Discord answers.
  fee_bps integer not null default 20 check (fee_bps between 0 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint paper_accounts_cash_non_negative check (cash_balance >= 0)
);

drop trigger if exists paper_accounts_set_updated_at on public.paper_accounts;
create trigger paper_accounts_set_updated_at
  before update on public.paper_accounts
  for each row execute function public.set_updated_at();

alter table public.paper_accounts enable row level security;

drop policy if exists "paper accounts are self-readable" on public.paper_accounts;
create policy "paper accounts are self-readable"
  on public.paper_accounts for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.paper_accounts from anon;

-- The money columns are not writable from a browser, and neither is anything
-- else here. Only the slippage and fee settings are user-controlled, so only
-- those two columns are granted; cash_balance and starting_balance stay behind
-- the service role.
revoke update on public.paper_accounts from authenticated;
grant select on public.paper_accounts to authenticated;
grant update (slippage_bps, fee_bps) on public.paper_accounts to authenticated;

drop policy if exists "users tune their own realism settings" on public.paper_accounts;
create policy "users tune their own realism settings"
  on public.paper_accounts for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));


create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.paper_accounts (id) on delete cascade,
  -- Which agent token ran this session. Kept for per-agent reporting.
  agent_token_id uuid references public.agent_tokens (id) on delete set null,
  skill_id uuid references public.skills (id) on delete set null,
  status text not null default 'active'
    check (status in ('active', 'ended', 'expired')),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  ended_at timestamptz,
  -- Written once when the session closes. The worker and the API's lazy
  -- evaluation both try to close, so this makes the report single-writer.
  report jsonb,
  created_at timestamptz not null default now(),
  constraint sessions_end_after_start check (ends_at > started_at)
);

create index if not exists sessions_account_idx
  on public.sessions (account_id, started_at desc);
-- The worker scans for sessions that have run out.
create index if not exists sessions_active_idx
  on public.sessions (ends_at) where status = 'active';

alter table public.sessions enable row level security;

drop policy if exists "sessions are readable by account owner" on public.sessions;
create policy "sessions are readable by account owner"
  on public.sessions for select
  to authenticated
  using (exists (
    select 1 from public.paper_accounts a
    where a.id = sessions.account_id and a.user_id = (select auth.uid())
  ));

revoke all on public.sessions from anon, authenticated;
grant select on public.sessions to authenticated;


create table if not exists public.paper_orders (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.paper_accounts (id) on delete cascade,
  session_id uuid references public.sessions (id) on delete set null,
  -- An agent retry must not double-fill. Unique per account.
  idempotency_key text not null,
  asset_id uuid not null references public.assets (id),
  -- Denormalised for the trade feed, so a listing change never blanks history.
  symbol text not null,
  side text not null check (side in ('buy', 'sell')),
  type text not null check (type in ('market', 'limit', 'stop')),
  qty numeric(38, 18) not null check (qty > 0),
  limit_price numeric(30, 12) check (limit_price > 0),
  stop_price numeric(30, 12) check (stop_price > 0),
  -- Snapshot of the user's settings at order time. Not a live reference.
  slippage_bps integer not null,
  fee_bps integer not null,
  status text not null default 'pending'
    check (status in ('pending', 'filled', 'canceled', 'rejected', 'expired')),
  -- Structured failure, e.g. {"code":"INSUFFICIENT_CASH","message":"..."}.
  rejection jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint paper_orders_idempotent unique (account_id, idempotency_key),
  constraint paper_orders_limit_price_required
    check (type <> 'limit' or limit_price is not null),
  constraint paper_orders_stop_price_required
    check (type <> 'stop' or stop_price is not null)
);

create index if not exists paper_orders_account_idx
  on public.paper_orders (account_id, created_at desc);
create index if not exists paper_orders_session_idx
  on public.paper_orders (session_id, created_at desc);
-- The lazy evaluator looks for resting orders each tick.
create index if not exists paper_orders_pending_idx
  on public.paper_orders (account_id) where status = 'pending';

drop trigger if exists paper_orders_set_updated_at on public.paper_orders;
create trigger paper_orders_set_updated_at
  before update on public.paper_orders
  for each row execute function public.set_updated_at();

alter table public.paper_orders enable row level security;

drop policy if exists "paper orders are readable by account owner" on public.paper_orders;
create policy "paper orders are readable by account owner"
  on public.paper_orders for select
  to authenticated
  using (exists (
    select 1 from public.paper_accounts a
    where a.id = paper_orders.account_id and a.user_id = (select auth.uid())
  ));

revoke all on public.paper_orders from anon, authenticated;
grant select on public.paper_orders to authenticated;


create table if not exists public.paper_fills (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.paper_orders (id) on delete cascade,
  -- mid_price is what the market said; fill_price is mid moved against the
  -- trader by their slippage budget. Both are stored so the dashboard can show
  -- the difference instead of asserting a number.
  mid_price numeric(30, 12) not null,
  fill_price numeric(30, 12) not null,
  qty numeric(38, 18) not null check (qty > 0),
  fee numeric(20, 8) not null default 0,
  filled_at timestamptz not null default now()
);

create index if not exists paper_fills_order_idx on public.paper_fills (order_id);

alter table public.paper_fills enable row level security;

drop policy if exists "paper fills are readable by account owner" on public.paper_fills;
create policy "paper fills are readable by account owner"
  on public.paper_fills for select
  to authenticated
  using (exists (
    select 1 from public.paper_orders o
    join public.paper_accounts a on a.id = o.account_id
    where o.id = paper_fills.order_id and a.user_id = (select auth.uid())
  ));

revoke all on public.paper_fills from anon, authenticated;
grant select on public.paper_fills to authenticated;


-- Keyed by asset_id, not symbol. Symbol is not unique in the catalog: a spot
-- SOL and a perp SOL share it, and folding both into one row would silently
-- corrupt avg_price.
create table if not exists public.positions (
  account_id uuid not null references public.paper_accounts (id) on delete cascade,
  asset_id uuid not null references public.assets (id),
  symbol text not null,
  qty numeric(38, 18) not null default 0,
  avg_price numeric(30, 12) not null default 0,
  realized_pnl numeric(20, 8) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (account_id, asset_id)
);

alter table public.positions enable row level security;

drop policy if exists "positions are readable by account owner" on public.positions;
create policy "positions are readable by account owner"
  on public.positions for select
  to authenticated
  using (exists (
    select 1 from public.paper_accounts a
    where a.id = positions.account_id and a.user_id = (select auth.uid())
  ));

revoke all on public.positions from anon, authenticated;
grant select on public.positions to authenticated;


create table if not exists public.equity_snapshots (
  id bigint generated always as identity primary key,
  account_id uuid not null references public.paper_accounts (id) on delete cascade,
  session_id uuid references public.sessions (id) on delete set null,
  ts timestamptz not null default now(),
  equity numeric(20, 8) not null,
  cash numeric(20, 8) not null
);

-- Every dashboard read is "latest N for this account", newest first.
create index if not exists equity_snapshots_account_ts_idx
  on public.equity_snapshots (account_id, ts desc);

alter table public.equity_snapshots enable row level security;

drop policy if exists "equity is readable by account owner" on public.equity_snapshots;
create policy "equity is readable by account owner"
  on public.equity_snapshots for select
  to authenticated
  using (exists (
    select 1 from public.paper_accounts a
    where a.id = equity_snapshots.account_id and a.user_id = (select auth.uid())
  ));

revoke all on public.equity_snapshots from anon, authenticated;
grant select on public.equity_snapshots to authenticated;
