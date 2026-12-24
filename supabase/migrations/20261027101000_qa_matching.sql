-- QA-001. Preserve signatures, owners, grants, projections and marketplace rules.
-- Patch only unique anchors in the installed SECURITY DEFINER bodies. Abort on
-- drift instead of silently leaving a path unfiltered.
do $qa$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    ('private.start_immediate_matching_round_impl(uuid,boolean)',
     'coalesce(pp.jobs_completed, 0)', 'private.circuit_completed_jobs(p.id)'),
    ('public.list_professional_opportunities()',
     'coalesce(pp.jobs_completed, 0)', 'private.circuit_completed_jobs(v_uid)'),
    -- Used before LIMIT in start_immediate_matching_round_impl, and by
    -- list_eligible_request_professionals, manual/scheduled selection,
    -- opportunity listing, direct acceptance, price confirmation and quotes.
    -- Drafts have no persisted origin. Unknown history follows its client.
    ('private.order_professional_eligible(public.orders,uuid)',
     'where p.id=p_professional_id',
     $s$where p.id=p_professional_id
       and private.same_circuit(p_order.client_id,p.id)
       and (coalesce(p_order.activity_origin,'unknown')='unknown'
            or p_order.activity_origin=private.account_circuit(p.id))$s$),

    ('public.list_public_professionals()',
     'where p.role', 'where private.same_circuit(auth.uid(),p.id) and p.role'),

    -- 103000 owns the aggregates. Filter the RPC rows and direct lookup here,
    -- independently of whether the private aggregate returns an empty object.
    ('public.list_public_professional_trust()',
     'where p.role', 'where private.same_circuit(auth.uid(),p.id) and p.role'),
    ('public.get_professional_trust_signals(uuid)',
     'if p_professional_id <> v_uid',
     $s$if not private.same_circuit(v_uid,p_professional_id) and not private.is_manito_admin() then
       raise exception 'Profesional no disponible';
     end if;
     if p_professional_id <> v_uid$s$),

    -- Refreshes can run before the RPC returns rows, even for empty results.
    ('private.refresh_immediate_matching_for_professional_impl(uuid)',
     'where c.professional_id = p_professional_id',
     $s$where c.professional_id = p_professional_id
       and private.order_circuit(c.order_id)=private.account_circuit(p_professional_id)$s$),
    ('public.refresh_immediate_matching(uuid)',
     'and c.professional_id = v_uid',
     $s$and c.professional_id = v_uid
         and private.order_circuit(o.id)=private.account_circuit(v_uid)$s$),
    ('public.refresh_immediate_matching(uuid)',
     'private.is_admin(v_uid)', 'private.is_manito_admin(v_uid)'),
    ('private.reject_matching_candidate_impl(uuid,text)',
     'and c.professional_id = v_uid',
     $s$and c.professional_id = v_uid
       and private.order_circuit(o.id)=private.account_circuit(v_uid)$s$),
    ('public.refresh_manual_order_request(uuid)',
     'v_uid in (o.client_id, o.preferred_professional_id)',
     $s$(v_uid=o.client_id or (v_uid=o.preferred_professional_id
       and private.order_circuit(o.id)=private.account_circuit(v_uid)))$s$),
    ('private.reject_manual_order_request_impl(uuid,text)',
     'if v_order.id is null',
     $s$if v_order.id is null
       or private.order_circuit(v_order.id) is distinct from private.account_circuit(v_uid)$s$),

    ('public.list_professional_opportunities()',
     $s$where o.status = 'waiting_quotes';$s$,
     $s$where o.status = 'waiting_quotes'
       and private.order_circuit(o.id)=private.account_circuit(v_uid);$s$),
    -- Count the same active proposals for discovery and submission.
    ('public.list_professional_opportunities()',
     'where active_op.order_id = o.id',
     $s$where active_op.order_id = o.id
       and private.account_circuit(active_op.professional_id)=private.order_circuit(o.id)$s$),
    ('private.send_order_proposal_impl(uuid,numeric,numeric,numeric,numeric,integer,text,text,timestamptz)',
     'and op.valid_until > now()',
     $s$and op.valid_until > now()
       and private.account_circuit(op.professional_id)=private.order_circuit(p_order_id)$s$),
    ('private.expire_order_proposals_impl(uuid)',
     'where op.order_id = p_order_id',
     $s$where op.order_id = p_order_id
       and private.account_circuit(op.professional_id)=private.order_circuit(p_order_id)$s$),
    ('public.list_order_proposals(uuid)',
     'perform private.expire_order_proposals_impl(p_order_id);',
     $s$if private.order_circuit(p_order_id)=private.account_circuit(v_uid)
           or private.is_manito_admin() then
       perform private.expire_order_proposals_impl(p_order_id);
     end if;$s$),
    -- Keep closed history under the existing participant/admin predicate.
    ('public.list_order_proposals(uuid)',
     'where op.order_id = p_order_id',
     $s$where op.order_id = p_order_id
       and (op.status <> 'sent' or o.status not in ('open','waiting_quotes')
            or private.is_manito_admin()
            or (private.account_circuit(op.professional_id)=private.order_circuit(o.id)
                and private.account_circuit(v_uid)=private.order_circuit(o.id)))$s$)
  ) as changes(signature,anchor,replacement)
  loop
    select pg_catalog.pg_get_functiondef(p.oid) into strict definition
    from pg_catalog.pg_proc p
    where p.oid=patch.signature::regprocedure and p.prosecdef;
    if array_length(string_to_array(definition,patch.anchor),1) is distinct from 2 then
      raise exception 'QA-001: unexpected definition for % (%)',patch.signature,patch.anchor;
    end if;
    execute replace(definition,patch.anchor,patch.replacement);
  end loop;
end
$qa$;
