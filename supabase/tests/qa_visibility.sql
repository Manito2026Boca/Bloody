-- Disposable DB only, after scripts/qa-isolation/{bootstrap,legacy}.sql
-- and the migrations, in the same session as pg_temp.fixture.
begin;
set local plpgsql.check_asserts = on;
-- The local storage stub has no Supabase default privileges.
grant select on storage.objects to authenticated;

insert into public.favorites(client_id,professional_id)
values (pg_temp.fixture(1),pg_temp.fixture(4)), (pg_temp.fixture(1),pg_temp.fixture(6))
on conflict do nothing;

-- A previously real provider moves to internal. Existing rows must be
-- filtered at read time, independently of insert guards.
insert into public.notifications(recipient_id,actor_id,order_id,kind,title)
values (pg_temp.fixture(6),pg_temp.fixture(1),pg_temp.fixture(13),'order_created','visibility notice'),
       (pg_temp.fixture(1),pg_temp.fixture(6),pg_temp.fixture(13),'order_status','visibility actor');
insert into public.order_match_candidates(order_id,professional_id,round_number,deadline_at)
values (pg_temp.fixture(13),pg_temp.fixture(6),1,now()+interval '5 minutes');
insert into public.order_proposals(order_id,professional_id,valid_until)
values (pg_temp.fixture(13),pg_temp.fixture(6),now()+interval '1 day');
insert into public.workrooms(id,order_id,client_id,professional_id,phase)
values (pg_temp.fixture(61),pg_temp.fixture(13),pg_temp.fixture(1),pg_temp.fixture(6),'precontractual')
on conflict (order_id,professional_id) do update set status='open';
insert into public.messages(order_id,workroom_id,sender_id,body)
select order_id,id,client_id,'visibility fixture' from public.workrooms
where order_id=pg_temp.fixture(13) and professional_id=pg_temp.fixture(6);
insert into storage.objects(bucket_id,name,owner)
select 'manito-workroom',id::text||'/visibility.jpg',client_id from public.workrooms
where order_id=pg_temp.fixture(13) and professional_id=pg_temp.fixture(6);

set local role authenticated;
select set_config('request.jwt.claim.sub',pg_temp.fixture(6)::text,true);
do $$
begin
  assert exists(select from public.notifications where title='visibility notice');
  assert exists(select from public.order_match_candidates where order_id=pg_temp.fixture(13));
  assert exists(select from public.order_proposals where order_id=pg_temp.fixture(13));
  assert exists(select from public.messages where body='visibility fixture');
  assert exists(select from storage.objects where name like '%/visibility.jpg');
  assert not exists(select from public.orders where id=pg_temp.fixture(13)),
    'candidate must not gain order access';
end $$;

reset role;
insert into private.account_circuits(user_id,circuit)
values (pg_temp.fixture(3),'internal'),(pg_temp.fixture(6),'internal')
on conflict(user_id) do update set circuit=excluded.circuit;

set local role authenticated;
do $$
declare
  i int;
begin
  assert not has_function_privilege('authenticated','private.same_circuit(uuid,uuid)','execute');
  assert not has_function_privilege('anon','private.qa_visible_account(uuid)','execute');
  assert not has_function_privilege('anon','private.qa_visible_interaction(uuid,uuid)','execute');
  for i in 1..3 loop
    perform set_config('request.jwt.claim.sub',pg_temp.fixture(i)::text,true);
    assert exists(select from public.profiles where id=pg_temp.fixture(i));
    assert (select array_agg(professional_id) from public.professional_profiles)
           = array[pg_temp.fixture(i+3)], 'directory isolation';
    assert (select array_agg(distinct professional_id) from public.professional_services)
           = array[pg_temp.fixture(i+3)], 'service isolation';
    assert not exists(select lat from public.profiles where id=pg_temp.fixture(5) and i<>2);
  end loop;

  foreach i in array array[1,6] loop
    perform set_config('request.jwt.claim.sub',pg_temp.fixture(i)::text,true);
    assert not exists(select from public.notifications where title in ('visibility notice','visibility actor'));
    assert not exists(select from public.order_match_candidates
      where order_id=pg_temp.fixture(13) and professional_id=pg_temp.fixture(6));
    assert not exists(select from public.order_proposals
      where order_id=pg_temp.fixture(13) and professional_id=pg_temp.fixture(6));
    assert not exists(select from public.workrooms
      where order_id=pg_temp.fixture(13) and professional_id=pg_temp.fixture(6));
    assert not exists(select from public.messages where body='visibility fixture');
    assert not exists(select from storage.objects where name like '%/visibility.jpg');
  end loop;

  perform set_config('request.jwt.claim.sub',pg_temp.fixture(1)::text,true);
  assert not private.qa_visible_interaction(pg_temp.fixture(12),pg_temp.fixture(1));
  assert (select array_agg(professional_id) from public.favorites)=array[pg_temp.fixture(4)];
  assert exists(select from public.orders where id=pg_temp.fixture(11) and activity_origin='unknown');
  assert not exists(select from public.orders where id=pg_temp.fixture(12));
  assert exists(select lat from public.profiles where id=pg_temp.fixture(4));

  perform set_config('request.jwt.claim.sub',pg_temp.fixture(5)::text,true);
  assert exists(select from public.orders where id=pg_temp.fixture(11) and status='cancelled');
  assert exists(select from public.orders where id=pg_temp.fixture(12) and activity_origin='qa');
  assert not exists(select from public.orders where id=pg_temp.fixture(13));

  perform set_config('request.jwt.claim.sub',pg_temp.fixture(99)::text,true);
  assert (select count(*) from public.professional_profiles)>=3;
  assert (select count(*) from public.orders where id in (pg_temp.fixture(11),
          pg_temp.fixture(12),pg_temp.fixture(13)))=3;
  assert not exists(select from public.favorites), 'Admin must not gain new access';
end $$;
reset role;
do $$
begin
  assert (select count(*) from public.notifications
          where title in ('visibility notice','visibility actor'))=2, 'history retained';
end $$;
rollback;
