-- Private support is independent of the marketplace Workroom and business actions.
create table public.support_threads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  order_id uuid not null references public.orders(id),
  status text not null default 'ai' check (status in ('ai','awaiting_admin','in_review','resolved')),
  escalated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id,order_id),
  check ((status = 'ai') = (escalated_at is null))
);
create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.support_threads(id),
  role text not null check (role in ('user','assistant','admin')),
  sender_id uuid references public.profiles(id),
  client_key uuid,
  request_id uuid unique,
  body text not null check (char_length(body) between 1 and 2000),
  command_body text,
  command_status text check (command_status in ('in_review','resolved')),
  created_at timestamptz not null default now(),
  unique(thread_id,client_key),
  check ((role = 'assistant' and sender_id is null and request_id is not null and client_key is null)
    or (role in ('user','admin') and sender_id is not null and client_key is not null and request_id is null)),
  check (role = 'admin' or (command_body is null and command_status is null))
);
create table public.support_ai_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  thread_id uuid not null references public.support_threads(id),
  user_message_id uuid not null unique references public.support_messages(id),
  state text not null default 'pending' check (state in ('pending','completed','failed','superseded')),
  context jsonb not null,
  expires_at timestamptz not null,
  failure_code text check (failure_code in ('empty_response','provider_timeout','provider_error')),
  finish_command jsonb check (finish_command is null or (jsonb_typeof(finish_command)='array' and jsonb_array_length(finish_command)=2)),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
alter table public.support_messages add constraint support_message_request_fk
  foreign key(request_id) references public.support_ai_requests(id);
create table public.support_ai_daily (
  owner_id uuid not null references public.profiles(id),
  day date not null,
  reserved_count integer not null default 0 check (reserved_count >= 0),
  primary key(owner_id,day)
);
create index support_messages_owner_clock on public.support_messages(sender_id,created_at) where role='user';
create index support_requests_pending_owner on public.support_ai_requests(owner_id,expires_at) where state='pending';
create unique index support_one_pending_per_owner on public.support_ai_requests(owner_id) where state='pending';
create index support_messages_thread_clock on public.support_messages(thread_id,created_at,id);
create index support_threads_escalated_clock on public.support_threads(updated_at) where escalated_at is not null;

alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_ai_requests enable row level security;
alter table public.support_ai_daily enable row level security;
revoke all on public.support_threads,public.support_messages,public.support_ai_requests,public.support_ai_daily
  from public,anon,authenticated,service_role;
grant select on public.support_threads,public.support_ai_requests,public.support_ai_daily to authenticated;
grant select(id,thread_id,role,body,created_at) on public.support_messages to authenticated;
create policy support_thread_read on public.support_threads for select to authenticated using (
  owner_id=(select auth.uid()) or (escalated_at is not null and (select private.is_manito_admin()))
);
create policy support_message_read on public.support_messages for select to authenticated using (
  exists(select 1 from public.support_threads t where t.id=thread_id)
);
create policy support_request_read on public.support_ai_requests for select to authenticated using (owner_id=(select auth.uid()));
create policy support_daily_read on public.support_ai_daily for select to authenticated using (owner_id=(select auth.uid()));

create function private.support_ai_limits() returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('daily',5,'pending_seconds',120,'user_messages_per_minute',30)
$$;
create function private.support_clean_body(p_body text) returns text language plpgsql immutable set search_path='' as $$
declare v text;
begin
  if p_body is null then return null; end if;
  if char_length(p_body)>2000 then raise exception 'Mensaje demasiado largo'; end if;
  v := regexp_replace(p_body,'[[:cntrl:]]',' ','g');
  v := regexp_replace(v,'\meyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\M','[REDACTED]','g');
  v := regexp_replace(v,'\m(sk[-_]|sb_secret_|vck_)[A-Za-z0-9_-]{8,}\M','[REDACTED]','gi');
  v := regexp_replace(v,'\mBearer[[:space:]]+[A-Za-z0-9._~+/-]{8,}={0,2}','[REDACTED]','gi');
  v := regexp_replace(v,'\m(password|passwd|contrase[nñ]a|token|api[ _-]?key|secret|authorization)[[:space:]]*[:=][[:space:]]*[^[:space:]]+','[REDACTED]','gi');
  v := regexp_replace(v,'\m[0-9]{4,6}\M','[REDACTED]','g');
  v := nullif(btrim(regexp_replace(v,'[[:space:]]+',' ','g')),'');
  if char_length(v)>2000 then raise exception 'Mensaje demasiado largo'; end if;
  return v;
end $$;
create function private.support_thread_json(p_thread public.support_threads) returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',(p_thread).id,'order_id',(p_thread).order_id,'status',(p_thread).status,
    'escalated_at',(p_thread).escalated_at,'created_at',(p_thread).created_at,'updated_at',(p_thread).updated_at)
$$;
create function private.support_message_json(p_message public.support_messages) returns jsonb language sql stable set search_path='' as $$
  select case when (p_message).id is null then null else jsonb_build_object('id',(p_message).id,'thread_id',(p_message).thread_id,
    'role',(p_message).role,'body',(p_message).body,'created_at',(p_message).created_at) end
$$;

create function public.support_open(p_order_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); t public.support_threads;
begin
  if uid is null then raise exception 'No autenticado'; end if;
  perform 1 from public.orders o where o.id=p_order_id and uid in (o.client_id,o.professional_id) for share;
  if not found then raise exception 'Trabajo no disponible'; end if;
  insert into public.support_threads(owner_id,order_id) values(uid,p_order_id) on conflict(owner_id,order_id) do nothing;
  select * into t from public.support_threads where owner_id=uid and order_id=p_order_id;
  return jsonb_build_object('thread',private.support_thread_json(t));
end $$;

create function public.support_send(p_thread_id uuid,p_client_key uuid,p_body text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); t public.support_threads; m public.support_messages; body text; limits jsonb;
begin
  if uid is null then raise exception 'No autenticado'; end if;
  if p_client_key is null then raise exception 'Clave requerida'; end if;
  body:=private.support_clean_body(p_body);
  if body is null then raise exception 'Mensaje vacio'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,741001));
  select * into t from public.support_threads where id=p_thread_id and owner_id=uid for update;
  if t.id is null then raise exception 'Consulta no disponible'; end if;
  select * into m from public.support_messages where thread_id=t.id and client_key=p_client_key;
  if m.id is not null then
    if m.role<>'user' or m.sender_id<>uid or m.body<>body then raise exception 'Clave utilizada con otro mensaje'; end if;
    return jsonb_build_object('thread',private.support_thread_json(t),'message',private.support_message_json(m));
  end if;
  if t.status='resolved' then raise exception 'Reabri la consulta para continuar'; end if;
  limits:=private.support_ai_limits();
  if (select count(*) from public.support_messages where sender_id=uid and role='user'
      and created_at>clock_timestamp()-interval '1 minute') >= (limits->>'user_messages_per_minute')::integer then
    raise exception 'Demasiados mensajes. Intenta nuevamente mas tarde';
  end if;
  insert into public.support_messages(thread_id,role,sender_id,client_key,body)
    values(t.id,'user',uid,p_client_key,body) returning * into m;
  update public.support_threads set updated_at=clock_timestamp() where id=t.id returning * into t;
  return jsonb_build_object('thread',private.support_thread_json(t),'message',private.support_message_json(m));
end $$;

create function public.support_intent(p_thread_id uuid,p_intent text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); t public.support_threads;
begin
  if uid is null then raise exception 'No autenticado'; end if;
  if p_intent is null or p_intent not in ('escalate','reopen') then raise exception 'Accion invalida'; end if;
  select * into t from public.support_threads where id=p_thread_id and owner_id=uid for update;
  if t.id is null then raise exception 'Consulta no disponible'; end if;
  if p_intent='escalate' and t.status='resolved' then raise exception 'Reabri la consulta para continuar'; end if;
  if p_intent='reopen' and t.status='ai' then raise exception 'La consulta no esta resuelta'; end if;
  if t.status='ai' or (p_intent='reopen' and t.status='resolved') then
    update public.support_threads set status='awaiting_admin',escalated_at=coalesce(escalated_at,clock_timestamp()),
      updated_at=clock_timestamp() where id=t.id returning * into t;
  end if;
  update public.support_ai_requests set state='superseded',finished_at=clock_timestamp()
    where thread_id=t.id and state='pending';
  return jsonb_build_object('thread',private.support_thread_json(t));
end $$;

create function public.support_admin_update(p_thread_id uuid,p_client_key uuid,p_body text default null,p_status text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); t public.support_threads; m public.support_messages; body text; target text;
begin
  if uid is null or not private.is_manito_admin(uid) then raise exception 'No autorizado'; end if;
  if p_client_key is null then raise exception 'Clave requerida'; end if;
  if p_status is not null and p_status not in ('in_review','resolved') then raise exception 'Estado invalido'; end if;
  body:=private.support_clean_body(p_body);
  if body is null and p_status is null then raise exception 'Comando vacio'; end if;
  select * into t from public.support_threads where id=p_thread_id and escalated_at is not null for update;
  if t.id is null then raise exception 'Consulta no disponible'; end if;
  select * into m from public.support_messages where thread_id=t.id and client_key=p_client_key;
  if m.id is not null then
    if m.role<>'admin' or m.sender_id<>uid or m.command_body is distinct from body or m.command_status is distinct from p_status then
      raise exception 'Clave utilizada con otro comando';
    end if;
    return jsonb_build_object('thread',private.support_thread_json(t),'message',private.support_message_json(m));
  end if;
  if t.status='resolved' and p_status is distinct from 'in_review' then raise exception 'Reabri la consulta para responder'; end if;
  target:=coalesce(p_status,'in_review');
  insert into public.support_messages(thread_id,role,sender_id,client_key,body,command_body,command_status)
    values(t.id,'admin',uid,p_client_key,coalesce(body,case target when 'resolved' then 'Consulta resuelta por MANITO.' else 'Consulta en revision por MANITO.' end),body,p_status)
    returning * into m;
  update public.support_threads set status=target,updated_at=clock_timestamp() where id=t.id returning * into t;
  update public.support_ai_requests set state='superseded',finished_at=clock_timestamp() where thread_id=t.id and state='pending';
  return jsonb_build_object('thread',private.support_thread_json(t),'message',private.support_message_json(m));
end $$;

create function public.support_ai_reserve(p_owner_id uuid,p_user_message_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t public.support_threads; m public.support_messages; r public.support_ai_requests; ctx jsonb;
  limits jsonb; today date; reserved integer;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'No autorizado'; end if;
  if p_owner_id is null then return jsonb_build_object('request_id',null,'state','unavailable','execute',false,'context',null); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner_id::text,741001));
  select * into m from public.support_messages where id=p_user_message_id and role='user' and sender_id=p_owner_id;
  select * into t from public.support_threads where id=m.thread_id and owner_id=p_owner_id for update;
  if t.id is null then return jsonb_build_object('request_id',null,'state','unavailable','execute',false,'context',null); end if;
  select * into r from public.support_ai_requests where user_message_id=m.id for update;
  if r.id is not null then
    if r.state='pending' and t.status<>'ai' then
      update public.support_ai_requests set state='superseded',finished_at=clock_timestamp() where id=r.id returning * into r;
    elsif r.state='pending' and r.expires_at<=clock_timestamp() then
      update public.support_ai_requests set state='failed',failure_code='provider_timeout',finished_at=clock_timestamp() where id=r.id returning * into r;
    end if;
    return jsonb_build_object('request_id',r.id,'state',r.state,'execute',false,'context',null);
  end if;
  if t.status<>'ai' then return jsonb_build_object('request_id',null,'state','unavailable','execute',false,'context',null); end if;
  select jsonb_build_object('service',s.name,'mode',o.mode,'status',o.status,'agreed_price',o.agreed_price,
    'currency',case when o.pricing_policy_snapshot->>'currency' ~ '^[A-Z]{3}$' then o.pricing_policy_snapshot->>'currency' else 'ARS' end,
    'approved_extras_total',coalesce((select sum(e.amount) from public.order_extras e where e.order_id=o.id and e.status='approved'),0),
    'scheduled_at',o.scheduled_at,'contracted_at',o.contracted_at)
    into ctx from public.orders o left join public.services s on s.id=o.service_id
    where o.id=t.order_id and p_owner_id in (o.client_id,o.professional_id);
  if ctx is null then return jsonb_build_object('request_id',null,'state','unavailable','execute',false,'context',null); end if;
  update public.support_ai_requests set state='failed',failure_code='provider_timeout',finished_at=clock_timestamp()
    where owner_id=p_owner_id and state='pending' and expires_at<=clock_timestamp();
  if exists(select 1 from public.support_ai_requests where owner_id=p_owner_id and state='pending') then
    return jsonb_build_object('request_id',null,'state','busy','execute',false,'context',null);
  end if;
  limits:=private.support_ai_limits(); today:=(clock_timestamp() at time zone 'UTC')::date;
  insert into public.support_ai_daily(owner_id,day) values(p_owner_id,today) on conflict do nothing;
  update public.support_ai_daily set reserved_count=reserved_count+1 where owner_id=p_owner_id and day=today
    and reserved_count<(limits->>'daily')::integer returning reserved_count into reserved;
  if reserved is null then return jsonb_build_object('request_id',null,'state','quota_exceeded','execute',false,'context',null); end if;
  insert into public.support_ai_requests(owner_id,thread_id,user_message_id,context,expires_at)
    values(p_owner_id,t.id,m.id,ctx,clock_timestamp()+make_interval(secs=>(limits->>'pending_seconds')::integer)) returning * into r;
  return jsonb_build_object('request_id',r.id,'state',r.state,'execute',true,'context',r.context);
end $$;

create function public.support_ai_finish(p_request_id uuid,p_body text default null,p_failure_code text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t public.support_threads; r public.support_ai_requests; m public.support_messages; body text; command jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'No autorizado'; end if;
  body:=private.support_clean_body(p_body);
  if (body is null)=(p_failure_code is null) then raise exception 'Indica respuesta o fallo'; end if;
  if p_failure_code is not null and p_failure_code not in ('empty_response','provider_timeout','provider_error') then raise exception 'Fallo invalido'; end if;
  command:=jsonb_build_array(body,p_failure_code);
  select * into r from public.support_ai_requests where id=p_request_id;
  select * into t from public.support_threads where id=r.thread_id for update;
  if t.id is null then raise exception 'Solicitud no disponible'; end if;
  select * into r from public.support_ai_requests where id=p_request_id for update;
  if r.state<>'pending' then
    if r.finish_command is not null and r.finish_command is distinct from command then raise exception 'Solicitud terminada con otro resultado'; end if;
    select * into m from public.support_messages where request_id=r.id;
    return jsonb_build_object('state',r.state,'message',private.support_message_json(m));
  end if;
  if t.status<>'ai' then
    update public.support_ai_requests set state='superseded',finished_at=clock_timestamp() where id=r.id returning * into r;
  elsif r.expires_at<=clock_timestamp() then
    update public.support_ai_requests set state='failed',failure_code='provider_timeout',finished_at=clock_timestamp() where id=r.id returning * into r;
  elsif p_failure_code is not null then
    update public.support_ai_requests set state='failed',failure_code=p_failure_code,finish_command=command,finished_at=clock_timestamp() where id=r.id returning * into r;
  else
    insert into public.support_messages(thread_id,role,request_id,body) values(t.id,'assistant',r.id,body) returning * into m;
    update public.support_ai_requests set state='completed',finish_command=command,finished_at=clock_timestamp() where id=r.id returning * into r;
    update public.support_threads set updated_at=clock_timestamp() where id=t.id;
  end if;
  return jsonb_build_object('state',r.state,'message',private.support_message_json(m));
end $$;

revoke all on function private.support_ai_limits(),private.support_clean_body(text),
  private.support_thread_json(public.support_threads),private.support_message_json(public.support_messages)
  from public,anon,authenticated,service_role;
revoke all on function public.support_open(uuid),public.support_send(uuid,uuid,text),public.support_intent(uuid,text),
  public.support_admin_update(uuid,uuid,text,text),public.support_ai_reserve(uuid,uuid),public.support_ai_finish(uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.support_open(uuid),public.support_send(uuid,uuid,text),public.support_intent(uuid,text),
  public.support_admin_update(uuid,uuid,text,text) to authenticated;
grant execute on function public.support_ai_reserve(uuid,uuid),public.support_ai_finish(uuid,text,text) to service_role;

do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    if exists(select 1 from pg_publication where pubname='supabase_realtime' and puballtables) then
      raise exception 'SUPPORT-AI requires a selective Realtime publication';
    end if;
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='support_threads') then
      alter publication supabase_realtime add table public.support_threads;
    end if;
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='support_messages') then
      alter publication supabase_realtime add table public.support_messages;
    end if;
  end if;
end $$;
