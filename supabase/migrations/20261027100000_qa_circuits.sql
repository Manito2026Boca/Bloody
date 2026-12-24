-- QA-001A/B. Only the database owner manages exceptions. No client metadata.
create table private.account_circuits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  circuit text not null check (circuit in ('real','qa','internal')),
  classified_at timestamptz not null default now()
);
alter table private.account_circuits enable row level security;
revoke all on private.account_circuits from public, anon, authenticated;

insert into private.account_circuits(user_id,circuit)
select id,'qa' from auth.users where raw_app_meta_data->>'manito_qa'='true'
union
select professional_id,'qa' from private.provider_qa_exceptions where enabled;

-- Also classify newly seeded test users before they can interact with the app.
create function private.capture_qa_identity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.raw_app_meta_data->>'manito_qa'='true' then
    insert into private.account_circuits(user_id,circuit) values(new.id,'qa')
    on conflict(user_id) do update set circuit='qa',classified_at=now()
      where account_circuits.circuit <> 'qa';
  end if;
  return new;
end $$;
create trigger capture_qa_identity after insert or update of raw_app_meta_data on auth.users
for each row execute function private.capture_qa_identity();

create function private.account_circuit(p_user uuid) returns text
language sql stable strict security definer set search_path='' as $$
  select coalesce((select circuit from private.account_circuits where user_id=p_user),'real')
$$;
create function private.same_circuit(a uuid,b uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(private.account_circuit(a)=private.account_circuit(b),false)
$$;

alter table public.orders add column activity_origin text not null default 'unknown'
  check(activity_origin in ('real','qa','internal','unknown'));
-- No change to historical timestamps or lifecycle. Other UPDATE triggers on these
-- orders exit when the contract, assignment and location fields are unchanged.
alter table public.orders disable trigger trg_orders_updated_at;
update public.orders o set activity_origin=c.circuit
from private.account_circuits c where c.user_id=o.client_id and c.circuit='qa';
alter table public.orders enable trigger trg_orders_updated_at;
grant select(activity_origin) on public.orders to authenticated;
comment on column public.orders.activity_origin is
  'Immutable server origin. Unknown history is excluded from commercial reports.';

create function private.order_circuit(p_order uuid) returns text
language sql stable strict security definer set search_path='' as $$
  select coalesce(nullif(o.activity_origin,'unknown'),private.account_circuit(o.client_id))
  from public.orders o where o.id=p_order
$$;

create function public.my_activity_circuit() returns text
language sql stable security definer set search_path='' as $$
  select private.account_circuit(auth.uid())
$$;
create function public.admin_activity_circuits() returns table(user_id uuid,circuit text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_manito_admin(auth.uid()) then
    raise exception 'Acceso restringido' using errcode='42501';
  end if;
  return query select p.id,private.account_circuit(p.id) from public.profiles p;
end $$;

create function private.guard_activity_origin() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    new.activity_origin:=private.account_circuit(new.client_id);
  elsif new.activity_origin is distinct from old.activity_origin or new.client_id is distinct from old.client_id then
    raise exception 'El origen del pedido no se puede cambiar';
  end if;
  if (new.activity_origin <> 'unknown' and new.activity_origin <> private.account_circuit(new.client_id))
    or (new.professional_id is not null and not private.same_circuit(new.client_id,new.professional_id))
    or (new.manual_requested_professional_id is not null and not private.same_circuit(new.client_id,new.manual_requested_professional_id))
    or (new.price_confirmation_professional_id is not null and not private.same_circuit(new.client_id,new.price_confirmation_professional_id))
    or (new.preferred_professional_id is not null and not private.same_circuit(new.client_id,new.preferred_professional_id)) then
    raise exception 'Profesional no disponible para este pedido' using errcode='42501';
  end if;
  return new;
end $$;
create trigger a_activity_origin before insert or update of client_id,activity_origin,professional_id,preferred_professional_id,price_confirmation_professional_id,manual_requested_professional_id on public.orders
for each row execute function private.guard_activity_origin();

create function private.guard_market_interaction() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  target uuid;
  origin text;
begin
  case tg_table_name
    when 'favorites' then
      target:=new.professional_id;
      origin:=private.account_circuit(new.client_id);
    when 'recurring_service_plans' then
      target:=new.preferred_professional_id;
      origin:=private.account_circuit(new.client_id);
      if target is null then return new; end if;
    when 'messages' then
      target:=new.sender_id;
      origin:=private.order_circuit(new.order_id);
      if new.workroom_id is not null and not exists(
        select 1 from public.workrooms w where w.id=new.workroom_id and w.order_id=new.order_id
          and private.same_circuit(w.client_id,w.professional_id)
      ) then raise exception 'Conversación no disponible' using errcode='42501'; end if;
    when 'workrooms' then
      target:=new.professional_id;
      origin:=private.order_circuit(new.order_id);
      if not private.same_circuit(new.client_id,target) then
        raise exception 'Conversación no disponible' using errcode='42501';
      end if;
    else
      target:=new.professional_id;
      origin:=private.order_circuit(new.order_id);
  end case;
  if origin is null or origin is distinct from private.account_circuit(target) then
    raise exception 'Interacción no disponible' using errcode='42501';
  end if;
  return new;
end $$;
create trigger qa_favorites before insert or update on public.favorites
for each row execute function private.guard_market_interaction();
create trigger qa_plan before insert or update of preferred_professional_id,client_id on public.recurring_service_plans
for each row execute function private.guard_market_interaction();
create trigger qa_candidate before insert or update of professional_id,order_id on public.order_match_candidates
for each row execute function private.guard_market_interaction();
create trigger qa_proposal before insert or update of professional_id,order_id on public.order_proposals
for each row execute function private.guard_market_interaction();
create trigger qa_workroom before insert or update of professional_id,client_id,order_id on public.workrooms
for each row execute function private.guard_market_interaction();
create trigger qa_message before insert or update of sender_id,workroom_id,order_id on public.messages
for each row execute function private.guard_market_interaction();

-- Drop only new cross-circuit deliveries, without aborting scheduled jobs.
create function private.filter_activity_notice() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.order_id is not null then
    if private.order_circuit(new.order_id) is distinct from private.account_circuit(new.recipient_id) then
      return null;
    end if;
  end if;
  if new.actor_id is not null and not private.same_circuit(new.actor_id,new.recipient_id) then
    return null;
  end if;
  return new;
end $$;
create trigger qa_notice before insert or update of actor_id,recipient_id,order_id,created_at on public.notifications
for each row execute function private.filter_activity_notice();

revoke execute on function private.capture_qa_identity(), private.account_circuit(uuid),
  private.same_circuit(uuid,uuid), private.order_circuit(uuid), private.guard_activity_origin(),
  private.guard_market_interaction(),private.filter_activity_notice(),
  public.my_activity_circuit(),public.admin_activity_circuits() from public,anon,authenticated;
grant execute on function public.my_activity_circuit(),public.admin_activity_circuits() to authenticated;

-- Aggregate by the order's original classification, including after account changes.
-- One row per order before grouping: a rating never multiplies payment volume.
create function public.admin_activity_summary()
returns table(activity_origin text, completed_count bigint, confirmed_count bigint,
              confirmed_amount numeric, review_count bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_manito_admin(auth.uid()) then
    raise exception 'Acceso restringido' using errcode='42501';
  end if;
  return query
    with manual as (
      select p.order_id,sum(p.amount) as amount
      from public.payments p
      where p.status='confirmed' and p.source_type='original'
        and p.currency='ARS' and p.provider in ('cash','wallet','manual')
      group by p.order_id
    ), reviewed as (
      select distinct r.order_id from public.ratings r
    )
    select o.activity_origin,count(*) filter(where o.status='completed'),
           count(m.order_id),coalesce(sum(m.amount),0),count(r.order_id)
    from public.orders o
    left join manual m on m.order_id=o.id
    left join reviewed r on r.order_id=o.id
    group by o.activity_origin;
end $$;
revoke all on function public.admin_activity_summary() from public,anon,authenticated;
grant execute on function public.admin_activity_summary() to authenticated;

create function private.circuit_completed_jobs(p_professional uuid) returns integer
language sql stable security definer set search_path='' as $$
  select count(*)::integer from public.orders o
  where o.professional_id=p_professional and o.status='completed'
    and o.activity_origin=private.account_circuit(p_professional)
$$;
revoke all on function private.circuit_completed_jobs(uuid) from public,anon,authenticated;

-- Preserve the recipient's historical record, excluding stale interactions
-- from the active inbox, actionable badges and unread count.
create function private.notice_in_circuit(n public.notifications) returns boolean
language sql stable security definer set search_path='' as $$
  select (n.actor_id is null or private.same_circuit(n.actor_id,n.recipient_id))
     and (n.order_id is null or private.order_circuit(n.order_id)
           is not distinct from private.account_circuit(n.recipient_id))
$$;
revoke all on function private.notice_in_circuit(public.notifications) from public,anon,authenticated;

create or replace function public.list_notifications(
  p_view text default 'center',
  p_limit integer default 8,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_items jsonb;
  v_total integer;
  v_unread integer;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if p_view not in ('center', 'history') then raise exception 'Vista invalida'; end if;

  select count(*) into v_unread
  from public.notifications n
  where n.recipient_id = v_uid and n.read_at is null
    and private.notice_in_circuit(n);

  select count(*) into v_total
  from public.notifications n
  where n.recipient_id = v_uid
    and (p_view = 'history' or (n.archived_at is null and private.notice_in_circuit(n)));

  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc), '[]'::jsonb)
  into v_items
  from (
    select n.*,
      case
        when not private.notice_in_circuit(n) then false
        when n.kind = 'manual_request' then
          o.manual_response_status = 'pending'
          and o.manual_requested_professional_id = v_uid
          and o.professional_id is null
          and (o.manual_response_deadline_at is null or o.manual_response_deadline_at > now())
        when n.kind = 'proposal_received' and n.entity_type = 'proposal' then
          exists (
            select 1
            from public.order_proposals op
            where op.id::text = n.entity_id
              and op.order_id = n.order_id
              and op.status = 'sent'
              and op.valid_until > now()
          )
        when n.kind = 'proposal_received' then o.status = 'waiting_quotes'
        when n.kind = 'extra_requested' and n.entity_type = 'order_extra' then
          exists (select 1 from public.order_extras e where e.id::text = n.entity_id and e.status = 'pending')
        when n.kind = 'extra_requested' then
          exists (select 1 from public.order_extras e where e.order_id = n.order_id and e.status = 'pending')
        when n.kind = 'payment_status' then
          exists (
            select 1 from public.payments p
            where p.order_id = n.order_id
              and (
                (p.professional_id = v_uid and p.status = 'reported')
                or (p.client_id = v_uid and p.status in ('awaiting_client_action', 'disputed'))
              )
          )
        else false
      end as action_pending
    from public.notifications n
    left join public.orders o on o.id = n.order_id
    where n.recipient_id = v_uid
      and (p_view = 'history' or (n.archived_at is null and private.notice_in_circuit(n)))
    order by n.created_at desc
    limit v_limit offset v_offset
  ) q;

  return jsonb_build_object('items', v_items, 'total', v_total, 'unread_count', v_unread);
end;
$function$;

revoke all on function public.list_notifications(text,integer,integer) from public, anon;
grant execute on function public.list_notifications(text,integer,integer) to authenticated;
