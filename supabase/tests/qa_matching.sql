-- Run on an isolated migrated database as owner. All identities are synthetic.
begin;
create temp table qm_users (
  name text primary key, circuit text, id uuid default gen_random_uuid()
);
insert into qm_users(name,circuit) values
 ('admin','real'),('rc','real'),('qc','qa'),('ic','internal'),
 ('rp','real'),('qp','qa'),('ip','internal'),('qp2','qa');
create function pg_temp.qm(n text) returns uuid language sql as
$$ select id from pg_temp.qm_users where name=n $$;
create function pg_temp.check_qm(ok boolean,label text) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'QA matching failed: %',label; end if;
end $$;
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data)
select id,id||'@example.invalid',jsonb_build_object('manito_qa',circuit='qa'),'{}'
from qm_users;
insert into private.account_circuits(user_id,circuit)
select id,circuit from qm_users where circuit='internal';
update public.profiles p set
 role=case when u.name='admin' then 'admin' when u.name like '_p%' then 'professional' else 'client' end,
 is_available=true,lat=-38,lng=-57.55
from qm_users u where u.id=p.id;
select set_config('request.jwt.claim.sub',pg_temp.qm('admin')::text,true);
insert into public.professional_profiles(professional_id,verified,service_radius_km,jobs_completed)
select id,true,8,case when name='rp' then 0 else 10 end from qm_users where name like '_p%';
-- Satisfy the separate ARCA requirement on these rollback-only fixtures.
insert into private.provider_qa_exceptions(professional_id,reason_code)
select id,'PERSISTENT_QA' from qm_users where name like '_p%';
create temp table qm_data as
with s as (
  insert into public.services(slug,name,base_price,allow_immediate,allow_scheduled,allow_quote)
  values('qm-'||pg_temp.qm('rc'),'QA matching',1000,true,true,true) returning id
)
select id sid,gen_random_uuid() instant,gen_random_uuid() quote_id,gen_random_uuid() direct_id from s;
insert into public.professional_services(professional_id,service_id,price_from)
select id,sid,1000 from qm_users cross join qm_data where name like '_p%';

do $$
declare
  d qm_data; o public.orders; c qm_users; p qm_users;
begin
  select * into d from qm_data;
  o.service_id:=d.sid; o.mode:='quote'; o.client_lat:=-38; o.client_lng:=-57.55;
  for c in select * from qm_users where name like '_c' loop
    o.client_id:=c.id;
    perform set_config('request.jwt.claim.sub',c.id::text,true);
    for p in select * from qm_users where name like '_p%' loop
      perform pg_temp.check_qm(private.manual_order_target_is_valid(o,p.id)=(c.circuit=p.circuit),'manual draft');
      o.activity_origin:='unknown';
      perform pg_temp.check_qm(private.order_professional_eligible(o,p.id)=(c.circuit=p.circuit),'legacy');
      o.activity_origin:=null;
      perform pg_temp.check_qm(exists(select from public.list_public_professionals() x where x.id=p.id)
        =(c.circuit=p.circuit),'directory');
      perform pg_temp.check_qm(exists(select from public.list_public_professional_trust() x where x.professional_id=p.id)
        =(c.circuit=p.circuit),'trust directory');
      if c.circuit=p.circuit then
        perform pg_temp.check_qm(public.get_professional_trust_signals(p.id) ? 'trust_review_count','trust detail');
      else
        begin
          perform public.get_professional_trust_signals(p.id);
          raise exception 'cross-circuit trust allowed';
        exception when raise_exception then
          if sqlerrm <> 'Profesional no disponible' then raise; end if;
        end;
      end if;
      perform pg_temp.check_qm(exists(select from public.list_eligible_request_professionals(to_jsonb(o)) x where x=p.id)
        =(c.circuit=p.circuit),'request discovery');
    end loop;
  end loop;
  o.activity_origin:='qa'; o.client_id:=pg_temp.qm('rc');
  perform pg_temp.check_qm(not private.order_professional_eligible(o,pg_temp.qm('rp')),'frozen origin');
end $$;

select set_config('request.jwt.claim.sub',pg_temp.qm('rc')::text,true);
insert into public.orders(id,client_id,service_id,description,address,mode,status,client_lat,client_lng)
select instant,pg_temp.qm('rc'),sid,'Matching fixture','Fixture','immediate','open',-38,-57.55 from qm_data;
select pg_temp.check_qm(count(*)=1 and bool_and(professional_id=pg_temp.qm('rp')),'filter before batch limit')
from public.order_match_candidates join qm_data on order_id=instant;
select set_config('request.jwt.claim.sub',pg_temp.qm('qc')::text,true);
insert into public.orders(id,client_id,service_id,description,address,mode,status,client_lat,client_lng)
select quote_id,pg_temp.qm('qc'),sid,'Proposal fixture','Fixture','quote','waiting_quotes',-38,-57.55 from qm_data;
insert into public.orders(id,client_id,service_id,description,address,mode,status,client_lat,client_lng,
 assignment_mode,preferred_professional_id)
select direct_id,pg_temp.qm('qc'),sid,'Manual fixture','Fixture','immediate','open',-38,-57.55,
 'manual',pg_temp.qm('qp') from qm_data;

grant select on qm_users,qm_data to authenticated;
set local role authenticated;
do $$
declare d qm_data; proposal uuid;
begin
  select * into d from qm_data;
  perform set_config('request.jwt.claim.sub',pg_temp.qm('rp')::text,true);
  perform public.refresh_immediate_matching(d.instant);
  perform pg_temp.check_qm((select count(*)=1 and bool_and(id=d.instant)
    from public.list_professional_opportunities() where service_id=d.sid),'real opportunities');
  begin
    perform public.send_order_proposal(d.quote_id,1000,0,0,0);
    raise exception 'cross-circuit proposal allowed';
  exception when raise_exception then
    if sqlerrm <> 'Esta solicitud no esta disponible para presupuestar' then raise; end if;
  end;
  begin
    perform public.accept_order(d.direct_id);
    raise exception 'cross-circuit acceptance allowed';
  exception when raise_exception then
    if sqlerrm <> 'El pedido no corresponde a tu cobertura o especialidad' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',pg_temp.qm('qp')::text,true);
  perform public.refresh_manual_order_request(d.direct_id);
  perform pg_temp.check_qm((select count(*)=2 and bool_and(id in (d.quote_id,d.direct_id))
    from public.list_professional_opportunities() where service_id=d.sid),'QA opportunities');
  select id into proposal from public.send_order_proposal(d.quote_id,1000,0,0,0);
  perform set_config('qm.proposal',proposal::text,true);
  perform set_config('request.jwt.claim.sub',pg_temp.qm('qc')::text,true);
  perform pg_temp.check_qm(exists(select from public.list_order_proposals(d.quote_id) where id=proposal),'own proposal');
  perform set_config('request.jwt.claim.sub',pg_temp.qm('ip')::text,true);
  perform pg_temp.check_qm(not exists(select from public.list_order_proposals(d.quote_id)),'other proposal');
  perform pg_temp.check_qm(not exists(select from public.list_professional_opportunities() where service_id=d.sid),'internal opportunities');
end $$;
reset role;
-- Simulate a stale direct invitation and proposal after reclassification.
update private.account_circuits set circuit='internal' where user_id=pg_temp.qm('qp');
set local role authenticated;
do $$
declare d qm_data;
begin
  select * into d from qm_data;
  perform set_config('request.jwt.claim.sub',pg_temp.qm('qp')::text,true);
  begin
    perform public.reject_manual_order_request(d.direct_id);
    raise exception 'cross-circuit manual response allowed';
  exception when raise_exception then
    if sqlerrm <> 'Esta solicitud no esta disponible para responder' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',pg_temp.qm('qc')::text,true);
  perform pg_temp.check_qm(not exists(select from public.list_order_proposals(d.quote_id)),'stale proposal');
  begin
    perform public.accept_proposal(current_setting('qm.proposal')::uuid);
    raise exception 'stale proposal accepted';
  exception when raise_exception then
    if sqlerrm <> 'El profesional ya no esta habilitado para recibir pedidos' then raise; end if;
  end;
end $$;
rollback;
