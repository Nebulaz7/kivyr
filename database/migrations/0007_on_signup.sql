-- Bootstrap a new user.
--
-- One trigger creates everything a fresh account needs: a profile, a paper
-- account with a starting balance, and a default guardrail row with live
-- trading switched off. Doing this in the database rather than in the web app
-- means a user who signs in through the CLI's device flow gets the same setup
-- as one who signs up in the browser.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
-- Empty search_path, with every reference fully qualified, so this function
-- cannot be redirected by a caller-controlled path.
set search_path = ''
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;

  insert into public.paper_accounts (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.guardrails (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

comment on function public.handle_new_user() is
  'Creates profile, paper account and guardrails for each new auth user.';

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill anyone who signed up before this migration existed.
insert into public.profiles (id, email)
select u.id, u.email
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

insert into public.paper_accounts (user_id)
select p.id
from public.profiles p
where not exists (select 1 from public.paper_accounts a where a.user_id = p.id);

insert into public.guardrails (user_id)
select p.id
from public.profiles p
where not exists (select 1 from public.guardrails g where g.user_id = p.id);
