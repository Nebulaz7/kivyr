-- Agent access: the bearer tokens an agent uses against the MCP server, and
-- the device codes that issue them.
--
-- Tokens are stored as a SHA-256 hash. The plaintext is shown once, in the CLI
-- that received it, and is unrecoverable after that.

create table if not exists public.agent_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  -- sha256 hex of the bearer token. Never the token itself.
  token_hash text not null unique,
  -- First characters, so the dashboard can identify a token in a list without
  -- ever holding the secret.
  token_prefix text not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists agent_tokens_user_idx
  on public.agent_tokens (user_id, created_at desc);

comment on column public.agent_tokens.token_hash is
  'sha256 hex of the bearer token. The API compares hashes, never plaintext.';

alter table public.agent_tokens enable row level security;

drop policy if exists "agent tokens are self-readable" on public.agent_tokens;
create policy "agent tokens are self-readable"
  on public.agent_tokens for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.agent_tokens from anon;

-- Issue and revoke go through the API, which owns hashing. The one write a
-- client may make for itself is revocation, and only that column: a browser
-- must not be able to re-point a token or swap its hash.
revoke update on public.agent_tokens from authenticated;
grant select on public.agent_tokens to authenticated;
grant update (revoked_at) on public.agent_tokens to authenticated;

drop policy if exists "agent tokens are self-revocable" on public.agent_tokens;
create policy "agent tokens are self-revocable"
  on public.agent_tokens for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));


-- Device login, like `gh auth login`:
--   1. CLI asks the API for a device_code, gets a short user_code to display
--   2. the user opens /link, signs in with an emailed code, approves it
--   3. CLI polls, trades the device_code for an agent token
--
-- device_code is the secret the CLI holds; user_code is the short string the
-- human types. They are separate so a shoulder-surfed user_code cannot be
-- replayed into a token.
create table if not exists public.device_codes (
  device_code text primary key,
  user_code text not null unique,
  user_id uuid references public.profiles (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'denied', 'consumed', 'expired')),
  agent_name text,
  expires_at timestamptz not null,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists device_codes_user_code_idx
  on public.device_codes (user_code) where status = 'pending';

alter table public.device_codes enable row level security;

-- No policy at all, deliberately. Every read and write is made by the API with
-- the service role. A client that could read this table would be able to mint
-- its own tokens, which is the whole thing the flow exists to prevent.
revoke all on public.device_codes from anon, authenticated;
