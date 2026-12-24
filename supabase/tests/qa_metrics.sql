-- Local scripts/qa-isolation/run.mjs only (synthetic admin fixture 99). Synthetic users and legacy fixtures roll back.
begin;
create function pg_temp.metric_id(n integer) returns uuid language sql immutable as $$
  select ('37000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;

insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data)
select pg_temp.metric_id(n),'metric-'||n||'@example.invalid',
       jsonb_build_object('manito_qa',n in (2,5)), '{}'::jsonb
from generate_series(1,6) n;
update public.profiles set role='professional' where id in (pg_temp.metric_id(4),pg_temp.metric_id(5),pg_temp.metric_id(6));
insert into private.account_circuits(user_id,circuit) values
  (pg_temp.metric_id(3),'internal'),(pg_temp.metric_id(6),'internal');

-- Preassigned fixtures bypass matching and onboarding. Reconstruct one pre-migration order.
alter table public.orders disable trigger b_match_assignment;
alter table public.orders disable trigger identity_new_contract;
alter table public.orders disable trigger a_activity_origin;
insert into public.orders(id,client_id,professional_id,service_id,description,address,client_lat,client_lng,status,payment_method,agreed_price)
select pg_temp.metric_id(10),pg_temp.metric_id(1),pg_temp.metric_id(4),id,'Historical order','Test address',-34.6,-58.4,'completed','cash',1000
from public.services where slug='plomeria';
alter table public.orders enable trigger a_activity_origin;
insert into public.orders(id,client_id,professional_id,service_id,description,address,client_lat,client_lng,status,payment_method,agreed_price)
select pg_temp.metric_id(10+n),pg_temp.metric_id(n),pg_temp.metric_id(3+n),s.id,'Test order','Test address',-34.6,-58.4,'completed','cash',1000
from generate_series(1,3) n cross join public.services s where s.slug='plomeria';
alter table public.orders enable trigger identity_new_contract;
alter table public.orders enable trigger b_match_assignment;

do $$
declare
  n integer;
  signals jsonb;
  pay uuid;
  other_pro uuid;
  before_real record;
  before_qa record;
  after_real record;
  after_qa record;
  paid numeric;
begin
  if has_function_privilege('authenticated','private.guard_order_metric_write()','execute')
    or has_function_privilege('authenticated','private.guard_external_payment()','execute')
    or has_function_privilege('authenticated','private.professional_public_trust(uuid)','execute')
    or has_table_privilege('authenticated','public.ratings','insert') then
    raise exception 'Unexpected direct access';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',pg_temp.metric_id(1)::text,true);
  perform public.submit_order_rating(pg_temp.metric_id(10),5,null);
  if not exists(select from public.ratings where order_id=pg_temp.metric_id(10) and stars=5) then
    raise exception 'Historical rating hidden from client';
  end if;
  for n in 1..3 loop
    perform set_config('request.jwt.claim.sub',pg_temp.metric_id(n)::text,true);
    perform public.submit_order_rating(pg_temp.metric_id(10+n),n,null);
    signals := public.get_professional_trust_signals(pg_temp.metric_id(3+n));
    if (signals @> jsonb_build_object('trust_review_count',1,'trust_rating_avg',n,'trust_completed_jobs',1)) is not true then
      raise exception 'Incorrect aggregate for %: %',n,signals;
    end if;
    reset role;
    -- Exercise eligible targets from the shared runner too, so eligibility
    -- alone cannot mask a missing circuit check on the public detail RPC.
    for other_pro in
      select pg_temp.metric_id(4+n%3)
      union
      select p.id from public.profiles p where p.role='professional'
        and not private.same_circuit(auth.uid(),p.id)
        and private.professional_can_receive_orders(p.id)
    loop
      set local role authenticated;
      begin
        perform public.get_professional_trust_signals(other_pro);
        raise exception 'Cross-circuit detail';
      exception when raise_exception then
        if sqlerrm <> 'Profesional no disponible' then raise; end if;
      end;
      reset role;
    end loop;
    if exists(select from public.list_public_professional_trust() t
              where not private.same_circuit(auth.uid(),t.professional_id)) then
      raise exception 'Cross-circuit listing';
    end if;
    set local role authenticated;
  end loop;

  perform set_config('request.jwt.claim.sub',pg_temp.metric_id(2)::text,true);
  begin
    perform * from public.admin_activity_summary();
    raise exception 'Client could read admin summary';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',pg_temp.fixture(99)::text,true);
  select * into strict before_real from public.admin_activity_summary() where activity_origin='real';
  select * into strict before_qa from public.admin_activity_summary() where activity_origin='qa';

  perform set_config('request.jwt.claim.sub',pg_temp.metric_id(2)::text,true);
  perform public.report_order_payment(pg_temp.metric_id(12),null);
  perform set_config('request.jwt.claim.sub',pg_temp.metric_id(5)::text,true);
  perform public.confirm_manual_payment(pg_temp.metric_id(12));
  perform set_config('request.jwt.claim.sub',pg_temp.fixture(99)::text,true);
  select * into strict after_real from public.admin_activity_summary() where activity_origin='real';
  select * into strict after_qa from public.admin_activity_summary() where activity_origin='qa';
  reset role;
  perform set_config('request.jwt.claim.sub','',true);
  select id,amount into strict pay,paid from public.payments where order_id=pg_temp.metric_id(12)
    and status='confirmed' and provider='cash';
  if paid <= 0 or after_real is distinct from before_real
    or after_qa.confirmed_count is distinct from before_qa.confirmed_count + 1
    or after_qa.confirmed_amount is distinct from before_qa.confirmed_amount + paid then
    raise exception 'QA payment not isolated in admin summary';
  end if;
  if (select count(*) from public.payment_events where payment_id=pay) < 2 then
    raise exception 'Missing bilateral evidence';
  end if;
  begin
    update public.payments set checkout_url='https://example.invalid' where id=pay;
    raise exception 'Manual checkout bypass';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.payment_events(payment_id,provider,event_type) values(pay,'mercado_pago','test');
    raise exception 'External event';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.professional_payment_accounts(professional_id,provider) values(pg_temp.metric_id(5),'mercado_pago');
    raise exception 'External account';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into private.professional_payment_credentials(professional_id,provider) values(pg_temp.metric_id(5),'mercado_pago');
    raise exception 'External credentials';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.ratings set professional_id=pg_temp.metric_id(4) where order_id=pg_temp.metric_id(12);
    raise exception 'Mixed rating';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub','',true);
  begin
    update public.payments set professional_id=pg_temp.metric_id(4) where id=pay;
    raise exception 'Mixed payment';
  exception when insufficient_privilege then null;
  end;
  -- Unknown is excluded from scores but resolves to its client for interactions.
  for n in 0..3 loop
    begin
      insert into public.payments(order_id,client_id,professional_id,provider,amount,source_type)
      select id,client_id,professional_id,'mercado_pago',1000,'additional' from public.orders where id=pg_temp.metric_id(10+n);
      if n>1 then raise exception 'External payment for %',n; end if;
    exception when insufficient_privilege then
      if n<=1 then raise; end if;
    end;
  end loop;

  -- Reclassification cannot carry QA reputation into real activity.
  delete from private.account_circuits where user_id=pg_temp.metric_id(5);
  if (private.professional_public_trust(pg_temp.metric_id(5)) @>
      '{"trust_review_count":0,"trust_completed_jobs":0,"trust_rating_avg":null}') is not true then
    raise exception 'QA history scored as real';
  end if;
end $$;
rollback;
