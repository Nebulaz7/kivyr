-- Realtime for the dashboard: trades and equity stream in while a session runs.
--
-- Supabase Realtime applies the table's RLS policies to each subscriber, so the
-- select policies in 0005_paper.sql are what keep one user's feed out of
-- another's. Do not add a table here that has no select policy.

do $$
declare
  target text;
begin
  foreach target in array array[
    'paper_orders',
    'paper_fills',
    'positions',
    'equity_snapshots'
  ]
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = target
    ) then
      execute format('alter publication supabase_realtime add table public.%I', target);
    end if;
  end loop;
end;
$$;

-- Realtime filters on columns other than the primary key (for example
-- "account_id=eq.<id>" or "session_id=eq.<id>"), which needs the full old row.
alter table public.paper_orders replica identity full;
alter table public.paper_fills replica identity full;
alter table public.positions replica identity full;
alter table public.equity_snapshots replica identity full;
