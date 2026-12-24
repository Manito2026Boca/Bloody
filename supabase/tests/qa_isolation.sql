-- Only for scripts/qa-isolation/run.mjs (pg_temp.fixture and pre-migration history).
begin;
set local plpgsql.check_asserts = on;

insert into private.account_circuits(user_id,circuit)
values (pg_temp.fixture(3),'internal'),(pg_temp.fixture(6),'internal');
insert into auth.users(id,email,raw_app_meta_data)
values (pg_temp.fixture(7),'new@example.invalid','{"manito_qa":true}');

do $$
declare
  f text;
  i int;
  expected text[] := array['real','qa','internal'];
  pro uuid;
  sid bigint := (select id from public.services where slug='limpieza');
begin
  assert (select count(*) from public.professional_profiles where verified
    and professional_id between pg_temp.fixture(4) and pg_temp.fixture(6))=3, 'verified fixtures';
  foreach f in array array['private.account_circuit(uuid)','private.same_circuit(uuid,uuid)',
      'private.order_circuit(uuid)','public.my_activity_circuit()','public.admin_activity_circuits()']
  loop
    assert not has_function_privilege('anon',f,'execute'), f;
    assert has_function_privilege('authenticated',f,'execute') = (f like 'public.%'), f;
  end loop;
  assert not has_table_privilege('authenticated','private.account_circuits','select,insert,update,delete');
  assert private.account_circuit(null) is null;
  assert private.same_circuit(null,null) is false;
  assert private.same_circuit(pg_temp.fixture(1),null) is false;
  assert private.account_circuit(pg_temp.fixture(7))='qa';
  assert (select array_agg(activity_origin order by id) from public.orders)
          = array['unknown','qa','unknown'], 'legacy origins';
  assert (select updated_at='2024-01-01 UTC' from public.orders where id=pg_temp.fixture(12)), 'backfill timestamp';
  assert private.order_circuit(pg_temp.fixture(11))='real';
  assert private.order_circuit(pg_temp.fixture(12))='qa';

  for i in 1..3 loop
    pro := pg_temp.fixture(i+3);
    assert private.same_circuit(pg_temp.fixture(i),pro);
    assert not private.same_circuit(pg_temp.fixture(i),pg_temp.fixture(4+i%3));
    perform set_config('request.jwt.claim.sub',pg_temp.fixture(i)::text,true);
    set local role authenticated;
    assert public.my_activity_circuit()=expected[i], 'own circuit '||i;
    begin
      perform * from public.admin_activity_circuits();
      raise exception 'non-admin could enumerate accounts';
    exception when insufficient_privilege then null;
    end;
    assert (select array_agg(id) from public.list_public_professionals())=array[pro], 'directory '||i;
    assert (select array_agg(professional_id) from public.list_public_professional_trust())=array[pro], 'trust '||i;
    assert (select array_agg(x) from public.list_eligible_request_professionals(
      jsonb_build_object('service_id',sid,'mode','immediate','client_lat',-34.6,'client_lng',-58.4)) x)
      =array[pro], 'matching '||i;
    assert (select count(*) from public.orders where id=pg_temp.fixture(11))=(i=1)::int, 'client history';
    reset role;
  end loop;
  perform set_config('request.jwt.claim.sub',pg_temp.fixture(5)::text,true);
  set local role authenticated;
  assert (select activity_origin='unknown' and status='cancelled' from public.orders where id=pg_temp.fixture(11)),
    'professional history';
  reset role;
  perform set_config('request.jwt.claim.sub',pg_temp.fixture(99)::text,true);
  set local role authenticated;
  assert (select array_agg(circuit order by user_id) from public.admin_activity_circuits()
          where user_id between pg_temp.fixture(1) and pg_temp.fixture(3))=expected, 'admin';
  reset role;
  perform set_config('request.jwt.claim.sub','',true);
end $$;

-- Write guards must also apply inside privileged RPCs. Exercise inserts as
-- owner, then verify the client-facing rows as the authenticated recipient.
do $$
declare
  i int;
  j int;
  c uuid;
  p uuid;
  o uuid;
  origins text[] := array['real','qa','internal'];
begin
  for i in 1..3 loop
    c := pg_temp.fixture(i);
    o := pg_temp.fixture(20+i);
    insert into public.orders(id,client_id,service_id,description,address,client_lat,client_lng,status,activity_origin)
    select o,c,id,'Synthetic new order','Fixture',-34.6,-58.4,'cancelled',origins[1+i%3]
    from public.services where slug='limpieza';
    assert (select activity_origin=origins[i] from public.orders where id=o), 'server origin';
    begin
      update public.orders set activity_origin='unknown' where id=o;
      assert false, 'origin mutable';
    exception when raise_exception then
      if sqlerrm <> 'El origen del pedido no se puede cambiar' then raise; end if;
    end;

    for j in 1..3 loop
      p := pg_temp.fixture(j+3);
      if i<>j then
        begin
          update public.orders set professional_id=p where id=o;
          assert false, 'cross assignment';
        exception when insufficient_privilege then null;
        end;
        begin
          insert into public.workrooms(order_id,client_id,professional_id,phase)
          values(o,c,p,'precontractual');
          assert false, 'cross workroom';
        exception when insufficient_privilege then null;
        end;
        begin
          insert into public.order_match_candidates(order_id,professional_id,round_number,deadline_at)
          values(o,p,1,now()+interval '5 minutes');
          assert false, 'cross candidate';
        exception when insufficient_privilege then null;
        end;
        begin
          insert into public.order_proposals(order_id,professional_id,valid_until)
          values(o,p,now()+interval '1 day');
          assert false, 'cross proposal';
        exception when insufficient_privilege then null;
        end;
      end if;
      begin
        insert into public.favorites(client_id,professional_id) values(c,p);
        assert i=j, 'cross favorite';
      exception when insufficient_privilege then
        if i=j then raise; end if;
      end;
      insert into public.notifications(recipient_id,actor_id,order_id,kind,title)
      values (p,c,o,'order_status','fixture-order'), (c,p,null,'order_status','fixture-actor'),
             (c,p,o,'order_status','fixture-order-actor');
    end loop;
    assert (select array_agg(actor_id) from public.notifications
      where order_id=o and title='fixture-order-actor')=array[pg_temp.fixture(i+3)], 'order actor filter';
    update public.notifications set recipient_id=pg_temp.fixture(4+i%3)
    where order_id=o and title='fixture-order';
    assert not found, 'cross notification retargeted';
    assert (select array_agg(recipient_id) from public.notifications
      where order_id=o and title='fixture-order')=array[pg_temp.fixture(i+3)], 'order recipient filter';
    assert (select array_agg(actor_id) from public.notifications
      where recipient_id=c and title='fixture-actor')=array[pg_temp.fixture(i+3)], 'actor filter';
    perform set_config('request.jwt.claim.sub',c::text,true);
    set local role authenticated;
    assert (select array_agg(professional_id) from public.favorites)=array[pg_temp.fixture(i+3)], 'own favorite';
    assert (select array_agg(actor_id) from public.notifications where title='fixture-actor')
           =array[pg_temp.fixture(i+3)], 'own notification';
    reset role;
    perform set_config('request.jwt.claim.sub','',true);
  end loop;

  update private.account_circuits set circuit='internal' where user_id=pg_temp.fixture(2);
  assert private.order_circuit(pg_temp.fixture(22))='qa', 'new origin after reclassification';
  assert private.order_circuit(pg_temp.fixture(12))='qa', 'historical QA after reclassification';
  insert into private.account_circuits(user_id,circuit) values(pg_temp.fixture(1),'internal');
  assert private.order_circuit(pg_temp.fixture(11))='internal', 'effective unknown circuit';
  assert (select activity_origin='unknown' from public.orders where id=pg_temp.fixture(11));
  perform set_config('request.jwt.claim.sub',pg_temp.fixture(2)::text,true);
  set local role authenticated;
  assert not exists (
    select from jsonb_array_elements(public.list_notifications('center',50,0)->'items') n
    where n->>'title'='fixture-actor'
  ), 'reclassified recipient still sees a live cross-circuit notice';
  assert exists (
    select from jsonb_array_elements(public.list_notifications('history',50,0)->'items') n
    where n->>'title'='fixture-actor' and n->>'action_pending'='false'
  ), 'historical notice was lost or remained actionable';
  reset role;
end $$;
rollback;
