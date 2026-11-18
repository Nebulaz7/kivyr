-- The curated skills registry. Not a marketplace: 4 to 6 researched entries,
-- each credited to its original author.

create table if not exists public.skills (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  author text not null,
  source_url text not null,
  description text not null,
  category text not null,
  -- Why this one has traction. Shown on the card, keeps us honest.
  traction_note text,
  -- Set only after the skill has been run through Kivyr's own MCP tools.
  mcp_tested boolean not null default false,
  beta boolean not null default false,
  -- The skill file contents, or the install instruction.
  install_payload jsonb,
  created_at timestamptz not null default now()
);

alter table public.skills enable row level security;

-- Public reference data, identical for everybody.
drop policy if exists "skills are readable" on public.skills;
create policy "skills are readable"
  on public.skills for select
  using (true);

revoke all on public.skills from anon, authenticated;
grant select on public.skills to anon, authenticated;


create table if not exists public.user_skills (
  user_id uuid not null references public.profiles (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  installed_at timestamptz not null default now(),
  primary key (user_id, skill_id)
);

alter table public.user_skills enable row level security;

drop policy if exists "installed skills are self-readable" on public.user_skills;
create policy "installed skills are self-readable"
  on public.user_skills for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "users install skills for themselves" on public.user_skills;
create policy "users install skills for themselves"
  on public.user_skills for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "users uninstall their own skills" on public.user_skills;
create policy "users uninstall their own skills"
  on public.user_skills for delete
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.user_skills from anon;
grant select, insert, delete on public.user_skills to authenticated;
