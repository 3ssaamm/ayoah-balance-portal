-- Track all staff & driver invitations sent from System Health & Team Access
create table if not exists public.portal_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  display_name text not null,
  role text not null check (role in ('owner', 'admin', 'ops', 'dispatcher', 'driver')),
  driver_name text,
  invited_by text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  delivery_method text not null default 'email' check (delivery_method in ('email', 'link_only')),
  invited_at timestamptz not null default now(),
  accepted_at timestamptz,
  revoked_at timestamptz
);

create index if not exists idx_portal_invitations_email
  on public.portal_invitations (lower(email));
create index if not exists idx_portal_invitations_invited_at
  on public.portal_invitations (invited_at desc);

alter table public.portal_invitations enable row level security;

revoke all on table public.portal_invitations from public, anon;
grant select on table public.portal_invitations to authenticated;

drop policy if exists "portal_invitations_rbac_select" on public.portal_invitations;
create policy "portal_invitations_rbac_select"
  on public.portal_invitations
  for select
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('owner', 'admin'));
