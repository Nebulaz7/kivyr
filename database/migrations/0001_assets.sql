-- Assets are reference data synced from GET /v1/gateway/assets.
--
-- Deviates from PLAN.md section 3, which specified `assets(symbol pk, ...)`:
-- symbol is NOT unique in the real catalog. 18 symbols are listed on both a
-- defi chain and the CeFi venue (BTC, ETH, NVDA, ...), and perps can share a
-- symbol with a spot listing. The gateway asset id is the primary key, and
-- orders use it as `asset_id`.

create table if not exists public.assets (
  -- Gateway asset id. This is the `asset_id` sent when placing an order.
  id uuid primary key,
  -- economic_asset_id in the catalog: the id the Market Data API prices by.
  -- Nullable, since not every listing carries one.
  market_data_asset_id uuid,

  symbol text not null,
  name text not null,
  -- Null on CeFi listings.
  chain text,
  address text,

  venue text not null check (venue in ('defi', 'cefi')),
  type text not null check (type in ('spot', 'perp')),
  asset_class text not null check (asset_class in ('crypto', 'stock')),
  status text not null check (status in ('active', 'sell_only')),

  tradeable boolean not null default false,
  is_active boolean not null default true,
  stable boolean not null default false,
  decimals integer,
  order_types text[] not null default array['market'],

  -- Derived at sync time, never hand-edited:
  -- live_supported = venue='defi' and tradeable and is_active and status='active'
  -- beta           = type='perp' or memecoin (heuristic, see api/src/gateway/assets.ts)
  live_supported boolean not null default false,
  beta boolean not null default false,

  slug text,
  icon_url text,
  synced_at timestamptz not null default now()
);

-- Requires Postgres 15+ (Supabase is). "nulls not distinct" is what lets the
-- CeFi rows, which have a null chain, take part in the constraint.
alter table public.assets
  drop constraint if exists assets_identity_key;
alter table public.assets
  add constraint assets_identity_key
  unique nulls not distinct (symbol, chain, venue, type);

create index if not exists assets_symbol_idx on public.assets (upper(symbol));
create index if not exists assets_live_supported_idx
  on public.assets (symbol) where live_supported;

alter table public.assets enable row level security;

-- Reference data, identical for every user: readable by anyone, written only
-- by the service role (which bypasses RLS).
drop policy if exists "assets are readable" on public.assets;
create policy "assets are readable"
  on public.assets for select
  using (true);
