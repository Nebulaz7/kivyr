-- Two columns the session report needs, and the RPC change that fills one of
-- them.
--
-- `paper_fills.realized_pnl` records what *this* fill booked. Without it a
-- report can only see the cumulative realized P&L, so it cannot count wins and
-- losses — and a win rate that cannot be recomputed from the ledger is a number
-- the dashboard would have to trust rather than derive.
--
-- `sessions.starting_equity` is the mark at session start. `starting_balance` on
-- the account is the opening cash of the account's whole life, not of the
-- session, so returning "session P&L" against it would be wrong from the second
-- session onward.

alter table public.paper_fills
  add column if not exists realized_pnl numeric(20, 8) not null default 0;

alter table public.sessions
  add column if not exists starting_equity numeric(20, 8);

-- The new argument changes the signature, so `create or replace` would leave the
-- old function behind as a second overload. Drop it explicitly.
drop function if exists public.paper_execute_fill(
  uuid, uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, numeric, uuid, numeric
);

create or replace function public.paper_execute_fill(
  p_account_id       uuid,
  p_order_id         uuid,
  p_asset_id         uuid,
  p_symbol           text,
  p_mid_price        numeric,
  p_fill_price       numeric,
  p_qty              numeric,
  p_fee              numeric,
  -- What the caller believed when it did the arithmetic.
  p_expected_cash    numeric,
  p_expected_qty     numeric,
  -- What the engine says the account looks like afterwards.
  p_new_cash         numeric,
  p_new_qty          numeric,
  p_new_avg_price    numeric,
  p_new_realized_pnl numeric,
  -- What this one fill booked, as opposed to the running total above.
  p_realized_delta   numeric,
  p_session_id       uuid,
  p_equity           numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order      public.paper_orders%rowtype;
  v_cash       numeric(20, 8);
  v_open_qty   numeric(38, 18);
begin
  select a.cash_balance into v_cash
  from public.paper_accounts a
  where a.id = p_account_id
  for update;

  if not found then
    raise exception 'ACCOUNT_NOT_FOUND: %', p_account_id using errcode = 'P0002';
  end if;

  select * into v_order
  from public.paper_orders o
  where o.id = p_order_id
    and o.account_id = p_account_id;

  if not found then
    raise exception 'ORDER_NOT_FOUND: %', p_order_id using errcode = 'P0002';
  end if;

  -- Idempotency first: a retry's snapshot is expected to be stale.
  if v_order.status = 'filled' then
    select coalesce(p.qty, 0) into v_open_qty
    from public.positions p
    where p.account_id = p_account_id
      and p.asset_id = p_asset_id;

    return jsonb_build_object(
      'filled', false,
      'reason', 'already_filled',
      'cash', v_cash::text,
      'qty', coalesce(v_open_qty, 0)::text
    );
  end if;

  if v_order.status <> 'pending' then
    raise exception 'ORDER_NOT_PENDING: % is %', p_order_id, v_order.status
      using errcode = 'P0001';
  end if;

  if v_order.asset_id <> p_asset_id then
    raise exception 'ORDER_ASSET_MISMATCH: order % is for %, got %',
      p_order_id, v_order.asset_id, p_asset_id using errcode = 'P0001';
  end if;

  if p_symbol is null or p_symbol = '' then
    raise exception 'INVALID_SYMBOL' using errcode = 'P0001';
  end if;
  if p_qty is null or p_qty <= 0 then
    raise exception 'INVALID_QTY: %', p_qty using errcode = 'P0001';
  end if;
  if p_fill_price is null or p_fill_price <= 0 then
    raise exception 'INVALID_PRICE: %', p_fill_price using errcode = 'P0001';
  end if;
  if p_fee is null or p_fee < 0 then
    raise exception 'INVALID_FEE: %', p_fee using errcode = 'P0001';
  end if;
  if p_new_cash is null or p_new_cash < 0 then
    raise exception 'NEGATIVE_CASH: %', p_new_cash using errcode = 'P0001';
  end if;

  select coalesce(p.qty, 0) into v_open_qty
  from public.positions p
  where p.account_id = p_account_id
    and p.asset_id = p_asset_id;

  v_open_qty := coalesce(v_open_qty, 0);

  if v_cash is distinct from p_expected_cash then
    raise exception 'STALE_ACCOUNT: expected cash %, found %',
      p_expected_cash, v_cash using errcode = 'P0001';
  end if;

  if v_open_qty is distinct from p_expected_qty then
    raise exception 'STALE_POSITION: expected qty %, found %',
      p_expected_qty, v_open_qty using errcode = 'P0001';
  end if;

  update public.paper_accounts
     set cash_balance = p_new_cash
   where id = p_account_id;

  insert into public.positions (
    account_id, asset_id, symbol, qty, avg_price, realized_pnl, updated_at
  )
  values (
    p_account_id, p_asset_id, p_symbol, p_new_qty, p_new_avg_price,
    p_new_realized_pnl, now()
  )
  on conflict (account_id, asset_id) do update
     set symbol       = excluded.symbol,
         qty          = excluded.qty,
         avg_price    = excluded.avg_price,
         realized_pnl = excluded.realized_pnl,
         updated_at   = now();

  insert into public.paper_fills (order_id, mid_price, fill_price, qty, fee, realized_pnl)
  values (p_order_id, p_mid_price, p_fill_price, p_qty, p_fee, coalesce(p_realized_delta, 0));

  update public.paper_orders
     set status = 'filled',
         rejection = null
   where id = p_order_id;

  insert into public.equity_snapshots (account_id, session_id, equity, cash)
  values (p_account_id, p_session_id, p_equity, p_new_cash);

  return jsonb_build_object(
    'filled', true,
    'reason', null,
    'cash', p_new_cash::text,
    'qty', p_new_qty::text,
    'avg_price', p_new_avg_price::text,
    'realized_pnl', p_new_realized_pnl::text,
    'realized_delta', coalesce(p_realized_delta, 0)::text
  );
end;
$$;

comment on function public.paper_execute_fill(
  uuid, uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, numeric, numeric, uuid, numeric
) is
  'Applies one pre-computed paper fill atomically: locks the account, rejects '
  'stale snapshots, moves cash, upserts the position, records the fill (with '
  'the P&L it booked), marks the order filled and appends an equity point. '
  'Service role only.';

revoke all on function public.paper_execute_fill(
  uuid, uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, numeric, numeric, uuid, numeric
) from public, anon, authenticated;

grant execute on function public.paper_execute_fill(
  uuid, uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, numeric, numeric, uuid, numeric
) to service_role;
