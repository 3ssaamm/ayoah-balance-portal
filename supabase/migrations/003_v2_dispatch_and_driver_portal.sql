-- V2 Tables: Pillar D (Dispatch Efficiency), Pillar E (Dispatcher Payroll), Pillar F (Driver Payslips)

create table if not exists public.portal_dispatch_efficiency (
  month_key text primary key,
  label text not null,
  year int not null,
  month int not null,
  payload jsonb not null,
  synced_at timestamptz not null default now()
);
create index if not exists idx_portal_dispatch_efficiency_ym
  on public.portal_dispatch_efficiency (year desc, month desc);

create table if not exists public.portal_dispatch_payrolls (
  period_key text primary key,
  label text not null,
  modified_time timestamptz,
  payload jsonb not null,
  synced_at timestamptz not null default now()
);
create index if not exists idx_portal_dispatch_payrolls_mod
  on public.portal_dispatch_payrolls (modified_time desc nulls last);

create table if not exists public.portal_driver_payslips (
  week_key text not null,
  driver_name text not null,
  pay_period_start date,
  pay_period_end date,
  payload jsonb not null,
  synced_at timestamptz not null default now(),
  primary key (week_key, driver_name)
);
create index if not exists idx_portal_driver_payslips_driver_period
  on public.portal_driver_payslips (lower(driver_name), pay_period_end desc nulls last);

alter table public.portal_dispatch_efficiency enable row level security;
alter table public.portal_dispatch_payrolls enable row level security;
alter table public.portal_driver_payslips enable row level security;

revoke all on table public.portal_dispatch_efficiency from public, anon;
revoke all on table public.portal_dispatch_payrolls from public, anon;
revoke all on table public.portal_driver_payslips from public, anon;

grant select on table public.portal_dispatch_efficiency to authenticated;
grant select on table public.portal_dispatch_payrolls to authenticated;
grant select on table public.portal_driver_payslips to authenticated;

drop policy if exists "portal_dispatch_efficiency_rbac_select" on public.portal_dispatch_efficiency;
create policy "portal_dispatch_efficiency_rbac_select"
  on public.portal_dispatch_efficiency
  for select
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops', 'dispatcher'));

drop policy if exists "portal_dispatch_payrolls_rbac_select" on public.portal_dispatch_payrolls;
create policy "portal_dispatch_payrolls_rbac_select"
  on public.portal_dispatch_payrolls
  for select
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin'));

drop policy if exists "portal_driver_payslips_rbac_select" on public.portal_driver_payslips;
create policy "portal_driver_payslips_rbac_select"
  on public.portal_driver_payslips
  for select
  to authenticated
  using (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin', 'ops')
    or (
      ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'driver'
      and lower(driver_name) = lower(coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'driver_name'), ''))
    )
  );
