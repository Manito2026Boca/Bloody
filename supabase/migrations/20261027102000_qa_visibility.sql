-- QA-001. Intersect existing SELECT policies, including FOR ALL policies.
-- Neither predicate accepts a caller identity or returns a circuit label.
create function private.qa_visible_account(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.same_circuit(auth.uid(), p_user)
$$;

-- For active offers the professional may not yet be able to SELECT the order.
-- Resolve unknown through the client, never as a fourth interaction circuit.
create function private.qa_visible_interaction(p_order uuid, p_professional uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order and (
      o.client_id = auth.uid() or (p_professional = auth.uid() and (
        -- A caller-supplied UUID alone must not confirm an unrelated order.
        o.professional_id = auth.uid()
        or (o.status = 'pending_client_confirmation'
            and o.price_confirmation_professional_id = auth.uid())
        or exists (select 1 from public.order_match_candidates c
                   where c.order_id = o.id and c.professional_id = auth.uid())
        or exists (select 1 from public.order_proposals p
                   where p.order_id = o.id and p.professional_id = auth.uid())
        or exists (select 1 from public.workrooms w
                   where w.order_id = o.id and w.professional_id = auth.uid())
        or exists (select 1 from public.notifications n
                   where n.order_id = o.id and n.recipient_id = auth.uid())
      ))
    )
      and private.same_circuit(o.client_id, p_professional)
      and private.order_circuit(o.id) = private.account_circuit(auth.uid())
  )
$$;

revoke all on function private.qa_visible_account(uuid),
  private.qa_visible_interaction(uuid,uuid) from public, anon, authenticated;
grant execute on function private.qa_visible_account(uuid),
  private.qa_visible_interaction(uuid,uuid) to authenticated;

-- Live profile fields include coordinates. Historical orders do not authorize
-- access to another circuit's current directory, location or service data.
create policy qa_profiles on public.profiles as restrictive for select to authenticated
  using (id = (select auth.uid()) or (select private.is_manito_admin())
         or private.qa_visible_account(id));

do $directory$
declare
  relation_name text;
begin
  foreach relation_name in array array[
    'professional_profiles', 'professional_services', 'professional_specialties',
    'professional_service_locations', 'professional_portfolio', 'favorites'
  ] loop
    execute format(
      'create policy qa_directory on public.%I as restrictive for select to authenticated
       using ((select private.is_manito_admin()) or private.qa_visible_account(professional_id))',
      relation_name
    );
  end loop;
end
$directory$;

-- Keep both assigned parties even for cancelled mixed history. A pending
-- confirmation alone is an interaction, not an assignment.
create policy qa_orders on public.orders as restrictive for select to authenticated
  using ((select private.is_manito_admin())
    or (select auth.uid()) in (client_id, professional_id)
    or (status = 'pending_client_confirmation'
        and price_confirmation_professional_id = (select auth.uid())
        and private.qa_visible_interaction(id, price_confirmation_professional_id)));

create policy qa_candidates on public.order_match_candidates as restrictive for select to authenticated
  using ((select private.is_manito_admin()) or status <> 'pending'
         or private.qa_visible_interaction(order_id, professional_id));

create policy qa_proposals on public.order_proposals as restrictive for select to authenticated
  using ((select private.is_manito_admin()) or status <> 'sent'
         or private.qa_visible_interaction(order_id, professional_id));

create policy qa_workrooms on public.workrooms as restrictive for select to authenticated
  using ((select private.is_manito_admin()) or status = 'read_only'
    or private.qa_visible_interaction(order_id, professional_id)
    or exists (select 1 from public.orders o where o.id = workrooms.order_id
               and o.professional_id = workrooms.professional_id
               and o.client_id = workrooms.client_id));

-- can_access_workroom is a definer. Require the RLS-filtered room as well.
create policy qa_messages on public.messages as restrictive for select to authenticated
  using (exists (select 1 from public.workrooms w where w.id = messages.workroom_id
                 and w.order_id = messages.order_id));

create policy qa_room_reads on public.workroom_reads as restrictive for select to authenticated
  using (exists (select 1 from public.workrooms w where w.id = workroom_reads.workroom_id));

create policy qa_room_media on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'manito-workroom' or exists (
    select 1 from public.workrooms w where w.id = case
      when split_part(objects.name, '/', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then split_part(objects.name, '/', 1)::uuid end
  ));

-- Photos, their storage paths and complaints already depend on participants
-- or visible orders. Keep private support, payment and rating history intact.
create policy qa_extras on public.order_extras as restrictive for select to authenticated
  using ((select private.is_manito_admin()) or exists (
    select 1 from public.orders o where o.id = order_extras.order_id
      and o.professional_id = order_extras.professional_id
  ));

-- Direct reads have no history mode. Only the recipient-scoped definer RPC
-- can distinguish history from center. Keep every stored notice intact.
create policy qa_notifications on public.notifications as restrictive for select to authenticated
  using ((select private.is_manito_admin()) or (
    (actor_id is null or private.qa_visible_account(actor_id))
    and (order_id is null or private.qa_visible_interaction(order_id, recipient_id))
  ));
