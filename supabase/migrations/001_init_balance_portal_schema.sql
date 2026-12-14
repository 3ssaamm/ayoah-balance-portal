-- Private schema for internal sync secrets (never exposed to PostgREST Data API)
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.sync_config (
  key text primary key,
  value_hash text not null,
  updated_at timestamptz not null default now()
);
revoke all on table private.sync_config from public, anon, authenticated;

-- 1. Executive & Aggregate Snapshots (overview, daily_months_meta, payroll_weeks_meta, ledgers, system_health)
create table if not exists public.portal_snapshots (
  snapshot_key text primary key,
  min_role text not null check (min_role in ('owner', 'admin', 'ops', 'dispatcher')),
  payload jsonb not null,
  synced_at timestamptz not null default now()
);

-- 2. Monthly Daily Balance Ledgers (Cols A:K)
create table if not exists public.portal_daily_months (
  month_key text primary key,
  label text not null,
  year int not null,
  month int not null,
  modified_time timestamptz,
  payload jsonb not null,
  synced_at timestamptz not null default now()
);
create index if not exists idx_portal_daily_months_ym
  on public.portal_daily_months (year desc, month desc);

-- 3. Weekly Payroll Reports (Settings + Advances)
create table if not exists public.portal_weekly_payrolls (
  week_key text primary key,
  label text not null,
  pay_period_start date,
  pay_period_end date,
  modified_time timestamptz,
  payload jsonb not null,
  synced_at timestamptz not null default now()
);
create index if not exists idx_portal_weekly_payrolls_period
  on public.portal_weekly_payrolls (pay_period_end desc nulls last, modified_time desc);

-- 4. Append-only Audit Log
create table if not exists public.portal_audit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  email text not null,
  role text not null,
  action text not null,
  status text not null,
  meta text not null default ''
);
create index if not exists idx_portal_audit_log_created
  on public.portal_audit_log (created_at desc);

-- 5. Global Sync Freshness Status
create table if not exists public.portal_sync_status (
  id int primary key check (id = 1),
  last_synced_at timestamptz not null default now(),
  months_indexed int not null default 0,
  weeks_indexed int not null default 0,
  days_aggregated int not null default 0,
  latest_daily_date text,
  status text not null default 'ok',
  last_error text
);

-- Enable RLS on all exposed public tables
alter table public.portal_snapshots enable row level security;
alter table public.portal_daily_months enable row level security;
alter table public.portal_weekly_payrolls enable row level security;
alter table public.portal_audit_log enable row level security;
alter table public.portal_sync_status enable row level security;

-- Lock down grants: zero anon access; authenticated read-only
revoke all on table public.portal_snapshots from public, anon;
revoke all on table public.portal_daily_months from public, anon;
revoke all on table public.portal_weekly_payrolls from public, anon;
revoke all on table public.portal_audit_log from public, anon;
revoke all on table public.portal_sync_status from public, anon;

grant select on table public.portal_snapshots to authenticated;
grant select on table public.portal_daily_months to authenticated;
grant select on table public.portal_weekly_payrolls to authenticated;
grant select on table public.portal_audit_log to authenticated;
grant select on table public.portal_sync_status to authenticated;

-- Strict RBAC Select Policies using app_metadata.role (never user_metadata)
drop policy if exists "portal_snapshots_rbac_select" on public.portal_snapshots;
create policy "portal_snapshots_rbac_select"
  on public.portal_snapshots
  for select
  to authenticated
  using (
    case min_role
      when 'dispatcher' then (select auth.jwt() -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops', 'dispatcher')
      when 'ops' then (select auth.jwt() -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops')
      when 'admin' then (select auth.jwt() -> 'app_metadata' ->> 'role') in ('owner', 'admin')
      else (select auth.jwt() -> 'app_metadata' ->> 'role') = 'owner'
    end
  );

drop policy if exists "portal_daily_months_rbac_select" on public.portal_daily_months;
create policy "portal_daily_months_rbac_select"
  on public.portal_daily_months
  for select
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops', 'dispatcher'));

drop policy if exists "portal_weekly_payrolls_rbac_select" on public.portal_weekly_payrolls;
create policy "portal_weekly_payrolls_rbac_select"
  on public.portal_weekly_payrolls
  for select
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops'));

drop policy if exists "portal_audit_log_rbac_select" on public.portal_audit_log;
create policy "portal_audit_log_rbac_select"
  on public.portal_audit_log
  for select
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') in ('owner', 'admin'));

drop policy if exists "portal_sync_status_rbac_select" on public.portal_sync_status;
create policy "portal_sync_status_rbac_select"
  on public.portal_sync_status
  for select
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops', 'dispatcher'));
