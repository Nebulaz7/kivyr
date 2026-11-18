-- Profiles: one row per Supabase auth user, created by a trigger on signup
-- (see 0007_on_signup.sql).
--
-- Everything user-owned in Kivyr hangs off this table, directly or through
-- paper_accounts. RLS is enabled here first because every later policy leans
-- on auth.uid() matching this id.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  -- The Gateway user created for this person at signup or first live trade.
  -- Null until they touch the live path, so paper-only users never trigger a
  -- Gateway user creation.
  gateway_user_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.profiles.gateway_user_id is
  'Gateway user_id used as TM-On-Behalf-Of. Created lazily, not at signup.';

-- Shared updated_at trigger. Reused by every table that has the column.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

-- A user reads and edits only their own profile. No insert policy: rows are
-- created by the signup trigger, so a client can never fabricate one.
drop policy if exists "profiles are self-readable" on public.profiles;
create policy "profiles are self-readable"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()));

drop policy if exists "profiles are self-updatable" on public.profiles;
create policy "profiles are self-updatable"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

revoke all on public.profiles from anon;
-- gateway_user_id is written by the API (service role), never by the browser.
revoke update on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (email, display_name) on public.profiles to authenticated;
