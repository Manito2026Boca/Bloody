create role anon;
create role authenticated;
create role service_role bypassrls;
create schema extensions;
create extension pgcrypto with schema extensions;
set search_path = public, extensions;
create publication supabase_realtime;
create schema auth;
create table auth.users (
  id uuid primary key, email text unique,
  raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}'
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create function auth.role() returns text language sql stable as $$ select current_user::text $$;
create schema storage;
create table storage.buckets (
  id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb
);
alter table storage.objects enable row level security;
grant usage on schema auth, storage, extensions to anon, authenticated, service_role;

-- No scheduler, secrets or HTTP transport in this database.
create schema cron;
create table cron.job(jobid bigint generated always as identity, jobname text);
create function cron.schedule(text,text,text) returns bigint language sql as $$
  insert into cron.job(jobname) values ($1) returning jobid
$$;
create function cron.unschedule(bigint) returns boolean language sql as $$
  delete from cron.job where jobid=$1 returning true
$$;
create schema vault;
create view vault.decrypted_secrets as select null::text name, null::text decrypted_secret where false;
create schema net;
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
  headers jsonb default '{}', timeout_milliseconds int default 1000)
returns bigint language sql as $$ select 0::bigint $$;
