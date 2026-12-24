-- 1..3 clients, 4..6 professionals, each in real, qa, internal order.
create function pg_temp.fixture(n integer) returns uuid language sql immutable as $$
  select ('10000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data)
select pg_temp.fixture(n), 'fixture-'||n||'@example.invalid',
       jsonb_build_object('manito_qa',n in (2,5)),
       jsonb_build_object('manito_qa',n=1,'admin',n=1)
from generate_series(1,6) n;
update public.profiles set role='professional',is_available=true,lat=-34.6,lng=-58.4
where id in (pg_temp.fixture(4),pg_temp.fixture(5),pg_temp.fixture(6));

select set_config('request.jwt.claim.sub',pg_temp.fixture(99)::text,false);
insert into public.professional_profiles(professional_id,verified)
select pg_temp.fixture(n),true from generate_series(4,6) n;
insert into public.professional_services(professional_id,service_id)
select pg_temp.fixture(n),s.id from generate_series(4,6) n cross join public.services s where slug='limpieza';
insert into public.professional_documents(professional_id,kind,label,status,file_path)
select pg_temp.fixture(n),k,k,'approved','synthetic/'||n||'/'||k
from generate_series(4,6) n cross join unnest(array['dni_front','dni_back','selfie','tax']) k;
insert into private.provider_identities(canonical_professional_profile_id,normalized_cuit,fiscal_status,operational_status)
select pg_temp.fixture(n),v,'VERIFIED','ENABLED'
from generate_series(4,6) n cross join generate_series(0,9) d
cross join lateral (select '000000000'||n||d as v) x where private.provider_cuit_valid(v);

reset request.jwt.claim.sub;
insert into public.orders(id,client_id,professional_id,service_id,description,address,client_lat,client_lng,status,updated_at)
select pg_temp.fixture(o),pg_temp.fixture(c),pg_temp.fixture(p),s.id,
       'Synthetic history','Synthetic address',-34.6,-58.4,state,'2024-01-01 UTC'
from (values (11,1,5,'cancelled'), (12,2,5,'completed'), (13,1,4,'completed')) history(o,c,p,state)
cross join public.services s where s.slug='limpieza';
