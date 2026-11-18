-- Live trading. Real money, real Gateway orders, and a hard separation from
-- the paper tables: nothing here is reachable from a paper session.
--
-- No agent-facing tool can write these. Guardrails are user-only settings, and
-- every order is placed by the API with the signer key.

create table if not exists public.guardrails (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- Off by default. Going live is a deliberate, separate action.
  live_enabled boolean not null default false,
  max_trade_usd numeric(20, 8) not null default 25 check (max_trade_usd > 0),
  daily_cap_usd numeric(20, 8) not null default 100 check (daily_cap_usd > 0),
  -- Orders above this wait for a human tap in the dashboard.
  approval_above_usd numeric(20, 8) not null default 10
    check (approval_above_usd >= 0),
  updated_at timestamptz not null default now(),
  -- A per-trade cap that exceeds the daily cap can never be reached, which
  -- means a confusing failure much later. Reject it at write time instead.
  constraint guardrails_max_within_daily check (max_trade_usd <= daily_cap_usd)
);

drop trigger if exists guardrails_set_updated_at on public.guardrails;
create trigger guardrails_set_updated_at
  before update on public.guardrails
  for each row execute function public.set_updated_at();

alter table public.guardrails enable row level security;

drop policy if exists "guardrails are self-readable" on public.guardrails;
create policy "guardrails are self-readable"
  on public.guardrails for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "users tune their own guardrails" on public.guardrails;
create policy "users tune their own guardrails"
  on public.guardrails for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.guardrails from anon;
-- All four settings are user-controlled by design, so a full-row update of
-- one's own row is intended here. Agents never hold a user session, and no MCP
-- tool exists to change any of it.
grant select, update on public.guardrails to authenticated;


create table if not exists public.live_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  agent_token_id uuid references public.agent_tokens (id) on delete set null,
  -- Echoes the agent's key so a retried request resolves to the same order
  -- instead of placing a second real trade.
  idempotency_key text not null,
  -- The Gateway order id. Null while waiting for approval, or if the order was
  -- never created because a guardrail rejected it.
  gateway_order_id text,
  asset_id uuid not null references public.assets (id),
  symbol text not null,
  side text not null check (side in ('buy', 'sell')),
  qty numeric(38, 18) not null check (qty > 0),
  -- Quoted USD value at request time, so the daily cap can be applied without
  -- re-pricing later.
  notional_usd numeric(20, 8),
  status text not null default 'pending_approval'
    check (status in (
      'pending_approval', -- waiting for a human tap
      'submitted',        -- sent to Gateway, awaiting final state
      'filled',
      'canceled',
      'failed',
      'rejected'          -- refused by a guardrail, never reached Gateway
    )),
  approval_status text not null default 'not_required'
    check (approval_status in ('not_required', 'pending', 'approved', 'rejected')),
  -- GatewayError detail, or the guardrail error object.
  error jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint live_orders_idempotent unique (user_id, idempotency_key)
);

create index if not exists live_orders_user_idx
  on public.live_orders (user_id, created_at desc);
-- The daily cap sums today's orders, so this index serves both that query and
-- the dashboard list.
create index if not exists live_orders_daily_cap_idx
  on public.live_orders (user_id, created_at desc)
  where status in ('submitted', 'filled');

drop trigger if exists live_orders_set_updated_at on public.live_orders;
create trigger live_orders_set_updated_at
  before update on public.live_orders
  for each row execute function public.set_updated_at();

alter table public.live_orders enable row level security;

drop policy if exists "live orders are self-readable" on public.live_orders;
create policy "live orders are self-readable"
  on public.live_orders for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Read-only from the browser on purpose. Approvals and placements both go
-- through the API, which owns the signer key; if the dashboard could write here
-- it could approve its own trade without the guardrail check running.
revoke all on public.live_orders from anon, authenticated;
grant select on public.live_orders to authenticated;
