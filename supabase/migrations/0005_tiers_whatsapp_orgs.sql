-- Mira: Tier 2 (Plus) WhatsApp + supporter contacts, Tier 3 (Pro) partner organisations, voice calls.
-- Secrets and phone numbers are never readable by clients: column-level grants expose only safe fields.
-- All writes to these tables come from trusted server code (service role).

-- ───────── generic per-user daily limiter (DB-enforced) ─────────
create function public.limit_user_rows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max integer := tg_argv[0]::integer;
  v_count integer;
begin
  execute format(
    'select count(*) from %I.%I where user_id = $1 and created_at > now() - interval ''24 hours''',
    tg_table_schema, tg_table_name)
    into v_count using new.user_id;
  if v_count >= v_max then
    raise exception 'daily_limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.limit_user_rows() from public, anon, authenticated;

-- ───────── WhatsApp account linking ─────────
create table public.whatsapp_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'verified')),
  code_hash text,                                  -- HMAC of the one-time link code
  code_expires_at timestamptz,
  wa_id text unique check (wa_id is null or wa_id ~ '^[0-9]{8,15}$'),
  wa_last4 text,
  conversation_id uuid references public.conversations (id) on delete set null,
  opted_in_at timestamptz,
  opted_out_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create index whatsapp_links_code on public.whatsapp_links (code_hash) where code_hash is not null;

-- Idempotency for Meta's webhook retries.
create table public.whatsapp_events (
  message_id text primary key,
  received_at timestamptz not null default now()
);

-- ───────── Tier 2: supporter contacts (peers / mentors) ─────────
create table public.support_contacts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('peer', 'mentor')),
  display_name text not null check (char_length(display_name) between 1 and 80),
  whatsapp_e164 text not null check (whatsapp_e164 ~ '^[0-9]{8,15}$'),
  email text check (email is null or char_length(email) <= 254),
  languages text[] not null default '{}',
  bio text check (bio is null or char_length(bio) <= 300),
  active boolean not null default false,
  contact_consent_at timestamptz,                  -- they agreed to be contacted by Mira on WhatsApp
  verified_by uuid references auth.users (id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index support_contacts_number on public.support_contacts (whatsapp_e164);

create table public.contact_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  contact_id uuid not null references public.support_contacts (id) on delete cascade,
  note text check (note is null or char_length(note) <= 300),
  shared_consent boolean not null check (shared_consent),   -- user agreed to share first name + note
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'closed')),
  created_at timestamptz not null default now()
);
create index contact_requests_user on public.contact_requests (user_id, created_at desc);
create trigger contact_requests_limit before insert on public.contact_requests
  for each row execute function public.limit_user_rows(5);

-- ───────── Tier 3: partner organisations ─────────
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  name text not null check (char_length(name) between 2 and 120),
  kind text not null default 'hospital' check (kind in ('hospital', 'clinic', 'counselling_centre', 'other')),
  city text,
  description text check (description is null or char_length(description) <= 500),
  status text not null default 'coming_soon' check (status in ('coming_soon', 'active')),
  active boolean not null default false,            -- listed on the site
  referral_email text,
  referral_whatsapp_e164 text check (referral_whatsapp_e164 is null or referral_whatsapp_e164 ~ '^[0-9]{8,15}$'),
  verified_by uuid references auth.users (id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  note text check (note is null or char_length(note) <= 500),
  shared_consent boolean not null check (shared_consent),   -- user agreed to share name, contact and note
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'closed')),
  created_at timestamptz not null default now()
);
create index referrals_user on public.referrals (user_id, created_at desc);
create trigger referrals_limit before insert on public.referrals
  for each row execute function public.limit_user_rows(3);

-- ───────── Voice calls (ElevenLabs agent) ─────────
create table public.voice_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index voice_sessions_user on public.voice_sessions (user_id, created_at desc);
create trigger voice_sessions_limit before insert on public.voice_sessions
  for each row execute function public.limit_user_rows(5);

-- ───────── Privileges (deny by default, then column-level grants) ─────────
revoke all on public.whatsapp_links, public.whatsapp_events, public.support_contacts,
  public.contact_requests, public.organizations, public.referrals, public.voice_sessions
  from anon, authenticated;

grant select (user_id, status, wa_last4, opted_in_at, opted_out_at, verified_at) on public.whatsapp_links to authenticated;
grant delete on public.whatsapp_links to authenticated;                       -- unlink = delete own row
grant select (id, kind, display_name, languages, bio) on public.support_contacts to authenticated;
grant select (id, user_id, contact_id, status, created_at) on public.contact_requests to authenticated;
grant select (id, slug, name, kind, city, description, status) on public.organizations to authenticated;
grant select (id, user_id, organization_id, status, created_at) on public.referrals to authenticated;
grant select on public.voice_sessions to authenticated;

grant all on public.whatsapp_links, public.whatsapp_events, public.support_contacts, public.contact_requests,
  public.organizations, public.referrals, public.voice_sessions to service_role;

-- ───────── Row Level Security ─────────
alter table public.whatsapp_links enable row level security;
alter table public.whatsapp_events enable row level security;
alter table public.support_contacts enable row level security;
alter table public.contact_requests enable row level security;
alter table public.organizations enable row level security;
alter table public.referrals enable row level security;
alter table public.voice_sessions enable row level security;

create policy whatsapp_links_own on public.whatsapp_links for select to authenticated using (user_id = auth.uid());
create policy whatsapp_links_unlink on public.whatsapp_links for delete to authenticated using (user_id = auth.uid());
create policy support_contacts_listed on public.support_contacts for select to authenticated
  using (active and verified_at is not null and contact_consent_at is not null);
create policy contact_requests_own on public.contact_requests for select to authenticated using (user_id = auth.uid());
create policy organizations_listed on public.organizations for select to authenticated using (active);
create policy referrals_own on public.referrals for select to authenticated using (user_id = auth.uid());
create policy voice_sessions_own on public.voice_sessions for select to authenticated using (user_id = auth.uid());

-- ───────── First partner organisation (listed as "coming soon"; no referrals until confirmed) ─────────
insert into public.organizations (slug, name, kind, description, status, active)
values ('futa-hospital', 'FUTA Hospital', 'hospital',
        'Our first partner organisation. The partnership is being finalised, and referrals open once it is confirmed.',
        'coming_soon', true);
