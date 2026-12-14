-- Table readable ONLY by service_role (zero anon/authenticated grants + deny policy)
create table if not exists public.portal_internal_keys (
  key text primary key,
  value_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.portal_internal_keys enable row level security;
revoke all on table public.portal_internal_keys from public, anon, authenticated;
grant select on table public.portal_internal_keys to service_role;

drop policy if exists "portal_internal_keys_deny_all" on public.portal_internal_keys;
create policy "portal_internal_keys_deny_all"
  on public.portal_internal_keys
  for all
  to anon, authenticated
  using (false)
  with check (false);

-- Fix auth_rls_initplan by wrapping (select auth.jwt()) cleanly
drop policy if exists "portal_snapshots_rbac_select" on public.portal_snapshots;
create policy "portal_snapshots_rbac_select"
  on public.portal_snapshots
  for select
  to authenticated
  using (
    case min_role
      when 'dispatcher' then ((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops', 'dispatcher')
      when 'ops' then ((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops')
      when 'admin' then ((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin')
      else ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'owner'
    end
  );

drop policy if exists "portal_daily_months_rbac_select" on public.portal_daily_months;
create policy "portal_daily_months_rbac_select"
  on public.portal_daily_months
  for select
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops', 'dispatcher'));

drop policy if exists "portal_weekly_payrolls_rbac_select" on public.portal_weekly_payrolls;
create policy "portal_weekly_payrolls_rbac_select"
  on public.portal_weekly_payrolls
  for select
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops'));

drop policy if exists "portal_audit_log_rbac_select" on public.portal_audit_log;
create policy "portal_audit_log_rbac_select"
  on public.portal_audit_log
  for select
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin'));

drop policy if exists "portal_sync_status_rbac_select" on public.portal_sync_status;
create policy "portal_sync_status_rbac_select"
  on public.portal_sync_status
  for select
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops', 'dispatcher'));
