\set ON_ERROR_STOP on
\set QUIET on

create function pg_temp.expect(label text, cond boolean) returns void language plpgsql as $$
begin
  if cond then raise notice 'PASS  %', label; else raise exception 'FAIL  %', label; end if;
end $$;

insert into auth.users (id, email) values
  ('aaaaaaaa-3333-0000-0000-000000000001', 'ivy@example.test'),
  ('bbbbbbbb-3333-0000-0000-000000000002', 'jon@example.test');

set role service_role;
insert into public.support_contacts (id, kind, display_name, whatsapp_e164, active, contact_consent_at, verified_at) values
  ('c0000000-0000-0000-0000-000000000001', 'peer', 'Listed Peer', '2348000000001', true, now(), now()),
  ('c0000000-0000-0000-0000-000000000002', 'peer', 'No consent', '2348000000002', true, null, now()),
  ('c0000000-0000-0000-0000-000000000003', 'mentor', 'Unverified', '2348000000003', true, now(), null),
  ('c0000000-0000-0000-0000-000000000004', 'mentor', 'Inactive', '2348000000004', false, now(), now());
insert into public.whatsapp_links (user_id, status, wa_id, wa_last4, verified_at)
  values ('aaaaaaaa-3333-0000-0000-000000000001', 'verified', '2348111111111', '1111', now()),
         ('bbbbbbbb-3333-0000-0000-000000000002', 'verified', '2348222222222', '2222', now());

set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-3333-0000-0000-000000000001', false);

select pg_temp.expect('only consenting, verified, active contacts are listed',
  (select count(*) from public.support_contacts) = 1);
do $$ begin begin
  perform whatsapp_e164 from public.support_contacts;
  raise exception 'FAIL  contact phone numbers readable';
exception when insufficient_privilege then raise notice 'PASS  contact phone numbers are not readable by users'; end; end $$;

select pg_temp.expect('user sees only own WhatsApp link', (select count(*) from public.whatsapp_links) = 1);
do $$ begin begin
  perform wa_id from public.whatsapp_links;
  raise exception 'FAIL  full WhatsApp number readable';
exception when insufficient_privilege then raise notice 'PASS  full WhatsApp number is not readable'; end; end $$;
do $$ begin begin
  perform code_hash from public.whatsapp_links;
  raise exception 'FAIL  link code hash readable';
exception when insufficient_privilege then raise notice 'PASS  link code hash is not readable'; end; end $$;
do $$ begin begin
  update public.whatsapp_links set status = 'verified';
  raise exception 'FAIL  user edited own link';
exception when insufficient_privilege then raise notice 'PASS  users cannot edit or forge WhatsApp links'; end; end $$;
do $$ begin begin
  insert into public.whatsapp_links (user_id, status, wa_id) values ('aaaaaaaa-3333-0000-0000-000000000001', 'verified', '2348333333333');
  raise exception 'FAIL  user inserted link';
exception when insufficient_privilege then raise notice 'PASS  users cannot insert links'; end; end $$;

delete from public.whatsapp_links;
select pg_temp.expect('user can unlink (delete) own link only',
  (select count(*) from public.whatsapp_links) = 0);

select pg_temp.expect('FUTA Hospital is listed as coming soon',
  (select status from public.organizations where slug = 'futa-hospital') = 'coming_soon');
do $$ begin begin
  perform referral_email from public.organizations;
  raise exception 'FAIL  referral contact readable';
exception when insufficient_privilege then raise notice 'PASS  organisation referral contacts are private'; end; end $$;
do $$ begin begin
  insert into public.referrals (user_id, organization_id, shared_consent)
  select 'aaaaaaaa-3333-0000-0000-000000000001', id, true from public.organizations;
  raise exception 'FAIL  user wrote a referral';
exception when insufficient_privilege then raise notice 'PASS  referrals are written only by the server'; end; end $$;
do $$ begin begin
  insert into public.voice_sessions (user_id) values ('aaaaaaaa-3333-0000-0000-000000000001');
  raise exception 'FAIL  user wrote voice session';
exception when insufficient_privilege then raise notice 'PASS  voice sessions are written only by the server'; end; end $$;

reset role;
set role service_role;
-- consent is mandatory on requests and referrals
do $$ begin begin
  insert into public.contact_requests (user_id, contact_id, shared_consent)
  values ('aaaaaaaa-3333-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', false);
  raise exception 'FAIL  request without consent accepted';
exception when check_violation then raise notice 'PASS  contact request needs explicit consent'; end; end $$;

-- daily limits
insert into public.contact_requests (user_id, contact_id, shared_consent)
select 'aaaaaaaa-3333-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', true from generate_series(1, 5);
do $$ begin begin
  insert into public.contact_requests (user_id, contact_id, shared_consent)
  values ('aaaaaaaa-3333-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', true);
  raise exception 'FAIL  sixth contact request accepted';
exception when sqlstate 'P0001' then raise notice 'PASS  5 contact requests per day enforced'; end; end $$;

insert into public.referrals (user_id, organization_id, shared_consent)
select 'aaaaaaaa-3333-0000-0000-000000000001', id, true from public.organizations, generate_series(1, 3);
do $$ begin begin
  insert into public.referrals (user_id, organization_id, shared_consent)
  select 'aaaaaaaa-3333-0000-0000-000000000001', id, true from public.organizations;
  raise exception 'FAIL  fourth referral accepted';
exception when sqlstate 'P0001' then raise notice 'PASS  3 referrals per day enforced'; end; end $$;

-- another user cannot see these
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', 'bbbbbbbb-3333-0000-0000-000000000002', false);
select pg_temp.expect('jon cannot see ivy''s requests or referrals',
  (select count(*) from public.contact_requests) = 0 and (select count(*) from public.referrals) = 0);
reset role;

set role anon;
do $$ begin begin
  perform count(*) from public.organizations;
  raise exception 'FAIL  anon read organisations';
exception when insufficient_privilege then raise notice 'PASS  anonymous visitors have no access'; end; end $$;
reset role;
