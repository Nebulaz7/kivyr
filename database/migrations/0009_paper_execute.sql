-- Atomic paper fill.
--
-- The money math lives in packages/engine. This function does not compute
-- anything: it *writes* what the engine already computed, and its only job is
-- to make that write atomic and safe. Four things have to happen together or
-- not at all -- cash, position, fill, order status -- so they happen in one
-- transaction, owned by the database rather than by the caller.
--
-- Two guards make it safe to call from an agent:
--
--   1. The account row is locked FOR UPDATE. Two agents (or an agent and the
--      worker) cannot interleave a read-modify-write on the same balance.
--   2. The caller passes the cash and position qty it computed from. If either
--      has moved since, the call is refused instead of overwriting the newer
--      value with a figure derived from stale inputs. This is optimistic
--      concurrency, and it is why a retry is safe: the retry fails loudly
--      rather than silently double-spending.
--
-- Everything numeric arrives as a JSON string over PostgREST and leaves as a
-- JSON string (`::text` below). A numeric that reaches JavaScript as a JSON
-- number has already lost precision, which is the one thing this schema cannot
-- allow.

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
  p_session_id       uuid,
  p_equity           numeric
)
returns jsonb
language plpgsql
security definer
-- Empty search_path with every reference fully qualified, so a caller cannot
-- redirect a name inside the function body.
set search_path = ''
as $$
declare
  v_order      public.paper_orders%rowtype;
  v_cash       numeric(20, 8);
  v_open_qty   numeric(38, 18);
begin
  -- Lock first, read second. Holding the row lock for the whole function is
  -- what turns the checks below into a real serialisation point.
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

  -- Idempotency. An agent that timed out and retried the same order gets the
  -- already-applied result rather than a second fill. This is checked before
  -- the staleness test on purpose: the retry's snapshot is *expected* to be
  -- stale, and that is not an error.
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

  -- Reject anything the engine could not have produced, so a bug in a caller
  -- surfaces here rather than as a corrupted ledger three trades later.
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

  -- `select ... into` with no matching row leaves the variable null.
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

  -- A closed position is kept as a zero-qty row rather than deleted: the
  -- dashboard can still show it, and realized P&L stays attached to the asset.
  -- It also means summing this column is a valid total for reconciliation.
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

  insert into public.paper_fills (order_id, mid_price, fill_price, qty, fee)
  values (p_order_id, p_mid_price, p_fill_price, p_qty, p_fee);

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
    'realized_pnl', p_new_realized_pnl::text
  );
end;
$$;

comment on function public.paper_execute_fill(
  uuid, uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, numeric, uuid, numeric
) is
  'Applies one pre-computed paper fill atomically: locks the account, rejects '
  'stale snapshots, moves cash, upserts the position, records the fill, marks '
  'the order filled and appends an equity point. Service role only.';

-- A function is executable by PUBLIC by default. Take that back: the browser
-- must never be able to mint a fill.
revoke all on function public.paper_execute_fill(
  uuid, uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, numeric, uuid, numeric
) from public, anon, authenticated;

grant execute on function public.paper_execute_fill(
  uuid, uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, numeric, uuid, numeric
) to service_role;

-- Supabase's default privileges cover these, but the paper tables are the ones
-- the API writes to on nearly every request, so say it explicitly rather than
-- depending on a default that could change.
grant select, insert, update, delete on
  public.paper_accounts,
  public.paper_orders,
  public.paper_fills,
  public.positions,
  public.equity_snapshots,
  public.sessions
to service_role;
