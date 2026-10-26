-- Disposable local database only: no production accounts or connection strings.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema private;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claim.role',true),'')
$$;
create table auth.users(id uuid primary key);
create table public.profiles(id uuid primary key references auth.users(id),role text not null);
create table private.manito_admin_memberships(user_id uuid primary key references auth.users(id),revoked_at timestamptz);
alter table private.manito_admin_memberships enable row level security;
revoke all on private.manito_admin_memberships from public,anon,authenticated,service_role;
create function private.is_manito_admin(p_profile_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles p where p.id=p_profile_id and p.role='admin')
    or exists(select 1 from private.manito_admin_memberships m where m.user_id=p_profile_id and m.revoked_at is null)
$$;
revoke all on function private.is_manito_admin(uuid) from public,anon,service_role;
grant execute on function private.is_manito_admin(uuid) to authenticated;
create table public.services(id bigint primary key,name text not null,slug text not null);
create table public.orders(
  id uuid primary key,client_id uuid references public.profiles(id),professional_id uuid references public.profiles(id),
  service_id bigint references public.services(id),mode text,status text,agreed_price numeric,price numeric,
  pricing_policy_snapshot jsonb,scheduled_at timestamptz,contracted_at timestamptz,
  address text,description text,agreed_scope text,start_pin text,end_pin text,kyc_private jsonb
);
create table public.order_extras(id uuid primary key default gen_random_uuid(),order_id uuid references public.orders(id),amount numeric,status text);
insert into auth.users select ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,16) i;
insert into public.profiles select id,case when right(id::text,2)='03' then 'admin' when right(id::text,2) in ('02','06') then 'professional' else 'client' end from auth.users;
insert into private.manito_admin_memberships values
  ('00000000-0000-0000-0000-000000000004',null),
  ('00000000-0000-0000-0000-000000000006',now());
insert into public.services values(1,'Plomeria sintetica','plomeria');
insert into public.orders
select ('10000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,
  ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,'00000000-0000-0000-0000-000000000002',
  1,'immediate','trabajando',12000,88888,'{"currency":"USD","private":"SNAPSHOT_SECRET"}',
  null,'2026-10-25T12:00:00Z','ADDRESS_SECRET','DESCRIPTION_SECRET','SCOPE_SECRET','PIN_START_SECRET','PIN_END_SECRET','{"document":"KYC_SECRET"}'
from generate_series(1,16) i;
insert into public.orders select '10000000-0000-0000-0000-000000000017',client_id,professional_id,service_id,mode,status,agreed_price,price,
  pricing_policy_snapshot,scheduled_at,contracted_at,address,description,agreed_scope,start_pin,end_pin,kyc_private
  from public.orders where id='10000000-0000-0000-0000-000000000008';
insert into public.order_extras(order_id,amount,status) values
  ('10000000-0000-0000-0000-000000000001',100,'approved'),
  ('10000000-0000-0000-0000-000000000001',50,'approved'),
  ('10000000-0000-0000-0000-000000000001',5000,'pending'),
  ('10000000-0000-0000-0000-000000000001',9000,'rejected');
grant usage on schema public,auth to anon,authenticated,service_role;
