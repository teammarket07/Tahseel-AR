-- Tahseel — Supabase database setup (multi-company)
-- Paste this whole file into Supabase → SQL Editor → New query, then click "Run". Run it once on a new project.
-- Each company that registers gets its own private space: its own records, users, roles and API keys.

create extension if not exists pgcrypto with schema extensions;

-- 1. Companies, people and roles --------------------------------------------
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,            -- employees join with this code
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  name text,
  company_id uuid references public.companies on delete set null,
  role text not null default 'Pending'
    check (role in ('Pending','Administrator','Credit Manager','AR Accountant','Collection Officer','Read-only Viewer')),
  created_at timestamptz not null default now()
);

-- Every sign-up gets a profile with no company yet. The person then either registers
-- a new company (and becomes its Administrator) or joins one with its company code (as Pending).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, new.email, coalesce(nullif(new.raw_user_meta_data->>'name',''), new.email));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Business records (one row per customer, invoice, payment, journal entry, …) -------
create table if not exists public.records (
  company_id uuid not null references public.companies on delete cascade,
  collection text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users,
  primary key (company_id, collection, id)
);
create index if not exists records_company_collection_idx on public.records (company_id, collection);

-- 3. API keys for connecting a company's ERP / accounting system -------------
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies on delete cascade,
  name text not null,
  prefix text not null,                 -- first characters, shown so people can recognise the key
  key_hash text not null unique,        -- only a SHA-256 hash is stored, never the key itself
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked boolean not null default false
);

-- 4. Helpers -------------------------------------------------------------------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;
create or replace function public.my_company() returns uuid
language sql stable security definer set search_path = public as $$
  select company_id from public.profiles where id = auth.uid()
$$;

-- Which roles may write which kind of record. The app enforces the detailed rules; this is the safety net.
create or replace function public.can_write(col text, rid text) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.my_role()
    when 'Administrator' then true
    when 'Credit Manager' then not (col = 'meta' and rid = 'settings')
    when 'AR Accountant' then not (col = 'meta' and rid = 'settings') and col <> 'policies'
    when 'Collection Officer' then col in ('comms','requests','audit','invoices') or (col = 'meta' and rid in ('seq','export'))
    else false
  end
$$;

-- Register a new company: the caller becomes its Administrator.
create or replace function public.create_company(p_name text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid; v_code text; v_base text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if (select company_id from profiles where id = auth.uid()) is not null then raise exception 'You already belong to a company'; end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'Company name is required'; end if;
  v_base := upper(left(regexp_replace(p_name, '[^A-Za-z]', '', 'g'), 6));
  if v_base = '' then v_base := 'CO'; end if;
  loop
    v_code := v_base || '-' || lpad((floor(random()*10000))::int::text, 4, '0');
    exit when not exists (select 1 from companies where code = v_code);
  end loop;
  insert into companies (name, code, created_by) values (trim(p_name), v_code, auth.uid()) returning id into v_id;
  update profiles set company_id = v_id, role = 'Administrator' where id = auth.uid();
  return json_build_object('id', v_id, 'name', trim(p_name), 'code', v_code);
end $$;

-- Join an existing company with its code: the caller waits as Pending until an Administrator assigns a role.
create or replace function public.join_company(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v companies%rowtype;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if (select company_id from profiles where id = auth.uid()) is not null then raise exception 'You already belong to a company'; end if;
  select * into v from companies where code = upper(trim(p_code));
  if not found then raise exception 'Company code not found'; end if;
  update profiles set company_id = v.id, role = 'Pending' where id = auth.uid();
  return json_build_object('id', v.id, 'name', v.name);
end $$;

-- Administrator: issue a new company code (the old one stops working).
create or replace function public.regenerate_company_code() returns text
language plpgsql security definer set search_path = public as $$
declare v_code text; v_base text;
begin
  if my_role() <> 'Administrator' then raise exception 'Administrator only'; end if;
  select upper(left(regexp_replace(name, '[^A-Za-z]', '', 'g'), 6)) into v_base from companies where id = my_company();
  if coalesce(v_base,'') = '' then v_base := 'CO'; end if;
  loop
    v_code := v_base || '-' || lpad((floor(random()*10000))::int::text, 4, '0');
    exit when not exists (select 1 from companies where code = v_code);
  end loop;
  update companies set code = v_code where id = my_company();
  return v_code;
end $$;

-- Administrator: create an API key. The full key is returned once and never stored.
create or replace function public.create_api_key(p_name text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_key text;
begin
  if my_role() <> 'Administrator' then raise exception 'Administrator only'; end if;
  v_key := 'cr_live_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into api_keys (company_id, name, prefix, key_hash, created_by)
  values (my_company(), coalesce(nullif(trim(p_name),''),'ERP connection'), left(v_key, 14), encode(extensions.digest(v_key, 'sha256'), 'hex'), auth.uid());
  return v_key;
end $$;

create or replace function public.revoke_api_key(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_role() <> 'Administrator' then raise exception 'Administrator only'; end if;
  update api_keys set revoked = true where id = p_id and company_id = my_company();
end $$;

-- 5. Row-level security: every company only ever sees its own data ----------
alter table public.companies enable row level security;
alter table public.profiles enable row level security;
alter table public.records enable row level security;
alter table public.api_keys enable row level security;

drop policy if exists "companies: members read" on public.companies;
create policy "companies: members read" on public.companies for select to authenticated
  using (id = public.my_company());

drop policy if exists "profiles: read" on public.profiles;
create policy "profiles: read" on public.profiles for select to authenticated
  using (id = auth.uid() or (company_id = public.my_company() and public.my_role() <> 'Pending'));

drop policy if exists "profiles: admin updates roles" on public.profiles;
create policy "profiles: admin updates roles" on public.profiles for update to authenticated
  using (public.my_role() = 'Administrator' and company_id = public.my_company())
  with check (company_id = public.my_company());

drop policy if exists "records: read" on public.records;
create policy "records: read" on public.records for select to authenticated
  using (company_id = public.my_company() and public.my_role() <> 'Pending');

drop policy if exists "records: insert" on public.records;
create policy "records: insert" on public.records for insert to authenticated
  with check (company_id = public.my_company() and public.can_write(collection, id) and updated_by = auth.uid());

-- The audit log is append-only.
drop policy if exists "records: update" on public.records;
create policy "records: update" on public.records for update to authenticated
  using (company_id = public.my_company() and public.can_write(collection, id) and collection <> 'audit')
  with check (company_id = public.my_company() and public.can_write(collection, id) and collection <> 'audit' and updated_by = auth.uid());

drop policy if exists "records: admin delete" on public.records;
create policy "records: admin delete" on public.records for delete to authenticated
  using (company_id = public.my_company() and public.my_role() = 'Administrator' and collection <> 'audit');

drop policy if exists "api_keys: admin read" on public.api_keys;
create policy "api_keys: admin read" on public.api_keys for select to authenticated
  using (company_id = public.my_company() and public.my_role() = 'Administrator');

-- 6. Live updates between users --------------------------------------------
do $$ begin alter publication supabase_realtime add table public.records; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.profiles; exception when duplicate_object then null; end $$;
