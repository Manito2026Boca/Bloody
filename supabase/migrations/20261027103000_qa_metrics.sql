-- TRUST-001: public trust signals must be derived from auditable evidence.

create or replace function private.professional_public_trust(p_professional_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  -- Frozen origin only. Unknown history remains readable but never scores.
  with completed as (
    select o.id, o.client_id, o.professional_id
    from public.orders o
    where o.professional_id = p_professional_id
      and o.status = 'completed'
      and o.activity_origin = private.account_circuit(p_professional_id)
  ), circuit_reviews as (
    select count(*)::integer as review_count, round(avg(r.stars)::numeric, 2) as rating_avg
    from completed o
    join public.ratings r on r.order_id = o.id
      and r.client_id = o.client_id and r.professional_id = o.professional_id
  ), completed_jobs as (
    select count(*)::integer as completed_count from completed
  ), reviewed_documents as (
    select
      count(distinct d.kind) filter (
        where d.kind in ('dni_front', 'dni_back', 'selfie')
          and d.status = 'approved'
          and d.file_path is not null
      )::integer as identity_approved,
      count(distinct d.kind) filter (
        where d.kind not in ('dni_front', 'dni_back', 'selfie')
          and d.status = 'approved'
          and d.file_path is not null
      )::integer as professional_approved
    from public.professional_documents d
    where d.professional_id = p_professional_id
  )
  -- Also used by list_order_proposals for historical participants.
  select case when auth.uid() is not null
    and not private.same_circuit(auth.uid(), p_professional_id)
    and not private.is_manito_admin() then '{}'::jsonb
  else jsonb_build_object(
    'trust_rating_avg', case when rr.review_count > 0 then rr.rating_avg else null end,
    'trust_review_count', rr.review_count,
    'trust_completed_jobs', cj.completed_count,
    'identity_reviewed', rd.identity_approved = 3,
    'professional_documents_reviewed', rd.professional_approved > 0
  ) end
  from circuit_reviews rr
  cross join completed_jobs cj
  cross join reviewed_documents rd;
$$;

revoke all on function private.professional_public_trust(uuid) from public, anon, authenticated;

-- Public trust RPC visibility belongs to 20261027101000_qa_matching.
-- Validate writes even from definer RPCs. Keep existing participant read policies.
create function private.guard_order_metric_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  circuit text := private.order_circuit(new.order_id);
begin
  perform 1 from public.orders o
  where o.id = new.order_id and o.client_id = new.client_id
    and o.professional_id = new.professional_id;
  if not found or circuit is null
    or circuit is distinct from private.account_circuit(new.client_id)
    or circuit is distinct from private.account_circuit(new.professional_id) then
    raise exception 'Participantes no disponibles para este pedido' using errcode = '42501';
  end if;

  if tg_table_name = 'payments' then
    -- Cash, wallet and transfer are manual ledger entries in NORM-004.
    if circuit <> 'real' and (
      new.provider not in ('manual', 'cash', 'wallet')
      or new.provider_account_id is not null or new.checkout_url is not null
      or new.external_preference_id is not null or new.external_payment_id is not null
    ) then
      raise exception 'Pago externo no disponible' using errcode = '42501';
    end if;
    if new.provider_account_id is not null and not exists (
      select 1 from public.professional_payment_accounts a
      where a.id = new.provider_account_id and a.professional_id = new.professional_id
    ) then
      raise exception 'Cuenta de pago no disponible' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create function private.guard_external_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'payment_events' then
    if (new.provider not in ('manual', 'cash', 'wallet') or new.external_event_id is not null)
      and not exists (
        select 1 from public.payments p join public.orders o on o.id = p.order_id
        where p.id = new.payment_id and private.order_circuit(o.id) = 'real'
          and p.client_id = o.client_id and p.professional_id = o.professional_id
          and private.account_circuit(p.client_id) = 'real'
          and private.account_circuit(p.professional_id) = 'real'
      ) then
      raise exception 'Evento de pago externo no disponible' using errcode = '42501';
    end if;
  elsif private.account_circuit(new.professional_id) is distinct from 'real' then
    raise exception 'Integración de pago no disponible' using errcode = '42501';
  end if;
  return new;
end $$;

revoke all on function private.guard_order_metric_write() from public, anon, authenticated;
revoke all on function private.guard_external_payment() from public, anon, authenticated;

create trigger guard_rating_circuit before insert or update on public.ratings
for each row execute function private.guard_order_metric_write();
create trigger guard_payment_circuit before insert or update on public.payments
for each row execute function private.guard_order_metric_write();
create trigger guard_payment_event_circuit before insert or update on public.payment_events
for each row execute function private.guard_external_payment();
create trigger guard_payment_account_circuit before insert or update on public.professional_payment_accounts
for each row execute function private.guard_external_payment();
create trigger guard_payment_credential_circuit before insert or update on private.professional_payment_credentials
for each row execute function private.guard_external_payment();
