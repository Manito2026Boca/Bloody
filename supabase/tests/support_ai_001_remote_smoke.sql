-- Explicitly authorized operator only. QA support writes are always rolled back.
-- Does not change orders, credentials, profiles, roles or Admin membership.
begin;
do $$
declare c uuid; a uuid; o uuid; t uuid; msg uuid; result jsonb;
begin
  select id into c from auth.users where email='cliente.qa1@qa.manito.invalid';
  select id into a from public.profiles where private.is_manito_admin(id) limit 1;
  select id into o from public.orders where client_id=c limit 1;
  if c is null or a is null or o is null then raise exception 'Required QA/Admin fixture unavailable'; end if;
  if private.is_manito_admin(c) then raise exception 'QA client must not be Admin'; end if;
  perform set_config('request.jwt.claim.sub',c::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  execute 'set local role authenticated';
  result:=public.support_open(o); t:=(result#>>'{thread,id}')::uuid;
  result:=public.support_send(t,gen_random_uuid(),'Prueba QA de soporte; no conservar.');
  msg:=(result#>>'{message,id}')::uuid;
  if not exists(select 1 from public.support_messages where id=msg) then raise exception 'Owner history inaccessible'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  if exists(select 1 from public.support_threads where id=t) then raise exception 'Admin can read un-escalated consultation'; end if;
  perform set_config('request.jwt.claim.sub',c::text,true);
  perform public.support_intent(t,'escalate');
  perform set_config('request.jwt.claim.sub',a::text,true);
  if not exists(select 1 from public.support_threads where id=t) then raise exception 'Admin escalated inbox inaccessible'; end if;
  result:=public.support_admin_update(t,gen_random_uuid(),'Respuesta QA temporal.',null);
  if result#>>'{thread,status}'<>'in_review' then raise exception 'Admin reply failed'; end if;
  perform public.support_admin_update(t,gen_random_uuid(),null,'resolved');
  perform set_config('request.jwt.claim.sub',c::text,true);
  if not exists(select 1 from public.support_messages where thread_id=t and role='admin' and body='Respuesta QA temporal.') then
    raise exception 'Owner cannot see Admin reply';
  end if;
  result:=public.support_intent(t,'reopen');
  if result#>>'{thread,status}'<>'awaiting_admin' then raise exception 'Human reopen failed'; end if;
  execute 'reset role';
end $$;
rollback;
select 'PASS: owner -> escalation -> real Admin capability -> reply -> resolve -> reopen; rollback complete' as result;
