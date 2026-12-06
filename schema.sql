-- =====================================================================
-- PeakHire HRM — database schema for Supabase
-- Run this whole file once in: Supabase dashboard -> SQL Editor -> New query -> Run
-- Safe security model: every table has Row Level Security.
--   * admin / hr  : full access
--   * employee    : only their own records
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- settings ----------
create table if not exists public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.settings (key, value) values
  ('policy', '{"first_months":6,"first_days":15,"second_months":12,"second_days":21,"monthly_cap":2,"late_grace_minutes":15,"timezone":"Africa/Cairo"}')
on conflict (key) do nothing;

create or replace function public.policy() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.settings where key = 'policy'), '{}'::jsonb)
$$;
create or replace function public.app_tz() returns text
language sql stable as $$ select coalesce(public.policy()->>'timezone', 'Africa/Cairo') $$;

-- ---------- core tables ----------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  client_name text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  employee_code text unique,
  full_name text not null,
  email text not null,
  phone text,
  national_id text,
  date_of_birth date,
  gender text,
  marital_status text,
  nationality text,
  address text,
  emergency_contact_name text,
  emergency_contact_relation text,
  emergency_contact_phone text,
  job_title text,
  department text,
  account_id uuid references public.accounts(id) on delete set null,
  direct_manager text,
  hire_date date not null,
  contract_type text default 'Full-time',
  contract_end_date date,
  probation_end_date date,
  salary numeric(12,2),
  currency text default 'EGP',
  bank_name text,
  bank_account text,
  social_insurance_number text,
  education text,
  shift_start time default '09:00',
  shift_end time default '17:00',
  weekend_days int[] not null default '{5,6}',   -- 0=Sun ... 5=Fri 6=Sat
  status text not null default 'active' check (status in ('active','inactive')),
  termination_date date,
  termination_reason text,
  leave_cap_exception boolean not null default false,
  leave_cap_exception_until date,
  leave_cap_exception_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists employees_account_idx on public.employees(account_id);
create index if not exists employees_hire_idx on public.employees(hire_date);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','hr','employee')),
  full_name text,
  email text,
  employee_id uuid references public.employees(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- helper functions (security definer = no RLS recursion) ----------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;
create or replace function public.is_hr() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','hr'), false)
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin', false)
$$;
create or replace function public.my_employee_id() returns uuid
language sql stable security definer set search_path = public as $$
  select e.id from public.employees e join public.profiles p on p.id = e.user_id
  where e.user_id = auth.uid() and p.active
$$;

create table if not exists public.employee_notes (   -- private HR notes, never visible to employees
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  body text not null,
  created_by uuid default auth.uid(),
  created_by_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  category text not null default 'Other',
  title text not null,
  file_path text not null,
  file_name text,
  mime_type text,
  size_bytes bigint,
  expiry_date date,
  visible_to_employee boolean not null default true,
  uploaded_by uuid default auth.uid(),
  uploaded_by_name text,
  uploaded_by_role text,
  created_at timestamptz not null default now()
);
create index if not exists documents_emp_idx on public.documents(employee_id);

create table if not exists public.warnings (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  warning_date date not null default current_date,
  level text not null default 'Written',
  reason text not null,
  details text,
  deduction_days numeric(5,2) default 0,
  issued_by_name text,
  attachment_path text,
  attachment_name text,
  acknowledged_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists warnings_emp_idx on public.warnings(employee_id);

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  leave_type text not null default 'annual' check (leave_type in ('annual','emergency','sick','unpaid','other')),
  start_date date not null,
  end_date date not null,
  days numeric(5,1) not null default 0,
  reason text,
  attachment_path text,
  attachment_name text,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  hr_note text,
  decided_by_name text,
  decided_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists leave_emp_idx on public.leave_requests(employee_id, start_date);

create table if not exists public.leave_adjustments (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  days numeric(5,1) not null,
  effective_date date not null default current_date,
  reason text not null,
  created_by_name text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  work_date date not null,
  clock_in timestamptz not null,
  clock_out timestamptz,
  note text,
  edited_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists attendance_emp_date_idx on public.attendance(employee_id, work_date);
create index if not exists attendance_date_idx on public.attendance(work_date);

create table if not exists public.salary_history (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  amount numeric(12,2) not null,
  currency text default 'EGP',
  effective_date date not null default current_date,
  reason text,
  created_by_name text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.requests (       -- employee <-> HR messages / tickets
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  category text not null default 'General',
  subject text not null,
  status text not null default 'open' check (status in ('open','closed')),
  unread_hr boolean not null default true,
  unread_employee boolean not null default false,
  last_message_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.request_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  sender_id uuid default auth.uid(),
  sender_name text,
  sender_role text,
  body text,
  attachment_path text,
  attachment_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text,
  account_id uuid references public.accounts(id) on delete cascade, -- null = everyone
  pinned boolean not null default false,
  created_by_name text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------- triggers ----------
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists employees_touch on public.employees;
create trigger employees_touch before update on public.employees for each row execute function public.touch_updated_at();

-- Leave year for an employee hired on p_hire, containing date p_on
create or replace function public.leave_year(p_hire date, p_on date, out year_start date, out year_end date, out entitled numeric)
language plpgsql stable as $$
declare
  p jsonb := public.policy();
  m int; y int;
begin
  if p_on < p_hire then m := -1;
  else m := (extract(year from age(p_on, p_hire)) * 12 + extract(month from age(p_on, p_hire)))::int; end if;
  y := greatest(floor(m / 12.0)::int, 0);
  year_start := (p_hire + make_interval(years => y))::date;
  year_end := ((p_hire + make_interval(years => y + 1))::date) - 1;
  if m >= (p->>'second_months')::int then entitled := (p->>'second_days')::numeric;
  elsif m >= (p->>'first_months')::int then entitled := (p->>'first_days')::numeric;
  else entitled := 0; end if;
end $$;

-- Validates leave requests created by employees (HR can record anything)
create or replace function public.leave_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e public.employees;
  p jsonb := public.policy();
  ly record;
  used numeric; adj numeric; already int; remaining numeric;
  mrow record;
  today date := (now() at time zone public.app_tz())::date;
begin
  if public.is_hr() then
    if new.days is null or new.days = 0 then
      select * into e from public.employees where id = new.employee_id;
      new.days := (select count(*) from generate_series(new.start_date, new.end_date, interval '1 day') d
                   where not (extract(dow from d)::int = any(e.weekend_days)));
    end if;
    return new;
  end if;

  new.employee_id := public.my_employee_id();
  if new.employee_id is null then raise exception 'No active employee profile is linked to this login.'; end if;
  new.status := 'pending'; new.hr_note := null; new.decided_at := null; new.decided_by_name := null;
  new.created_by := auth.uid();
  select * into e from public.employees where id = new.employee_id;
  new.days := (select count(*) from generate_series(new.start_date, new.end_date, interval '1 day') d
               where not (extract(dow from d)::int = any(e.weekend_days)));
  if new.days = 0 then raise exception 'The selected dates are all weekend days.'; end if;

  if new.leave_type in ('annual','emergency') then
    ly := public.leave_year(e.hire_date, new.start_date);
    if ly.entitled = 0 then
      raise exception 'Annual leave becomes available after % months of service.', p->>'first_months';
    end if;
    select coalesce(sum(days),0) into used from public.leave_requests
      where employee_id = e.id and leave_type in ('annual','emergency') and status in ('pending','approved')
        and start_date between ly.year_start and ly.year_end;
    select coalesce(sum(days),0) into adj from public.leave_adjustments
      where employee_id = e.id and effective_date between ly.year_start and ly.year_end;
    remaining := ly.entitled + adj - used;
    if new.days > remaining then
      raise exception 'Not enough leave balance: % day(s) remaining in this leave year.', remaining;
    end if;

    if not (e.leave_cap_exception and (e.leave_cap_exception_until is null or e.leave_cap_exception_until >= today)) then
      for mrow in
        select date_trunc('month', d)::date as m, count(*) as n
        from generate_series(new.start_date, new.end_date, interval '1 day') d
        where not (extract(dow from d)::int = any(e.weekend_days))
        group by 1
      loop
        select count(*) into already
          from public.leave_requests r, generate_series(r.start_date, r.end_date, interval '1 day') d
          where r.employee_id = e.id and r.leave_type in ('annual','emergency') and r.status in ('pending','approved')
            and date_trunc('month', d)::date = mrow.m
            and not (extract(dow from d)::int = any(e.weekend_days));
        if already + mrow.n > (p->>'monthly_cap')::int then
          raise exception 'Monthly limit is % day(s) of annual leave (% already booked in %). Ask HR for an exception.',
            p->>'monthly_cap', already, to_char(mrow.m, 'Mon YYYY');
        end if;
      end loop;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists leave_validate on public.leave_requests;
create trigger leave_validate before insert on public.leave_requests for each row execute function public.leave_before_insert();

-- Employees may only send messages into their own requests; keep unread flags in sync
create or replace function public.request_message_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_hr() then
    update public.requests set unread_employee = true, last_message_at = now() where id = new.request_id;
  else
    update public.requests set unread_hr = true, status = 'open', last_message_at = now() where id = new.request_id;
  end if;
  return new;
end $$;
drop trigger if exists request_message_flags on public.request_messages;
create trigger request_message_flags after insert on public.request_messages for each row execute function public.request_message_after_insert();

-- Employee-created requests: force ownership
create or replace function public.requests_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_hr() then
    new.employee_id := public.my_employee_id();
    new.status := 'open'; new.unread_hr := true; new.unread_employee := false;
  end if;
  return new;
end $$;
drop trigger if exists requests_owner on public.requests;
create trigger requests_owner before insert on public.requests for each row execute function public.requests_before_insert();

-- Employee document uploads: force ownership + visibility
create or replace function public.documents_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_hr() then
    new.employee_id := public.my_employee_id();
    new.visible_to_employee := true;
    new.uploaded_by_role := 'employee';
    new.uploaded_by := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists documents_owner on public.documents;
create trigger documents_owner before insert on public.documents for each row execute function public.documents_before_insert();

-- ---------- RPCs used by the employee app ----------
create or replace function public.clock_in(p_note text default null) returns public.attendance
language plpgsql security definer set search_path = public as $$
declare v_emp uuid := public.my_employee_id(); v_row public.attendance;
begin
  if v_emp is null then raise exception 'No active employee profile is linked to this login.'; end if;
  if exists (select 1 from public.employees where id = v_emp and status <> 'active') then
    raise exception 'Your profile is inactive. Please contact HR.';
  end if;
  if exists (select 1 from public.attendance where employee_id = v_emp and clock_out is null
             and clock_in > now() - interval '16 hours') then
    raise exception 'You are already signed in. Please sign out first.';
  end if;
  insert into public.attendance (employee_id, work_date, clock_in, note)
  values (v_emp, (now() at time zone public.app_tz())::date, now(), p_note)
  returning * into v_row;
  return v_row;
end $$;

create or replace function public.clock_out(p_note text default null) returns public.attendance
language plpgsql security definer set search_path = public as $$
declare v_emp uuid := public.my_employee_id(); v_row public.attendance;
begin
  if v_emp is null then raise exception 'No active employee profile is linked to this login.'; end if;
  select * into v_row from public.attendance
   where employee_id = v_emp and clock_out is null and clock_in > now() - interval '16 hours'
   order by clock_in desc limit 1;
  if v_row.id is null then raise exception 'You are not signed in (or your sign-in is older than 16 hours — ask HR to fix it).'; end if;
  update public.attendance set clock_out = now(),
         note = case when p_note is null or p_note = '' then note else coalesce(note || ' | ', '') || p_note end
   where id = v_row.id returning * into v_row;
  return v_row;
end $$;

create or replace function public.acknowledge_warning(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.warnings set acknowledged_at = now()
  where id = p_id and employee_id = public.my_employee_id() and acknowledged_at is null
$$;

create or replace function public.cancel_leave(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.leave_requests set status = 'cancelled'
  where id = p_id and employee_id = public.my_employee_id() and status = 'pending'
$$;

create or replace function public.mark_request_read(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.is_hr() then update public.requests set unread_hr = false where id = p_id;
  else update public.requests set unread_employee = false where id = p_id and employee_id = public.my_employee_id(); end if;
end $$;

create or replace function public.update_my_contact(p_phone text, p_address text, p_ec_name text, p_ec_relation text, p_ec_phone text) returns void
language sql security definer set search_path = public as $$
  update public.employees set phone = p_phone, address = p_address, emergency_contact_name = p_ec_name,
         emergency_contact_relation = p_ec_relation, emergency_contact_phone = p_ec_phone
  where id = public.my_employee_id()
$$;

-- ---------- Row Level Security ----------
alter table public.settings          enable row level security;
alter table public.accounts          enable row level security;
alter table public.employees         enable row level security;
alter table public.profiles          enable row level security;
alter table public.employee_notes    enable row level security;
alter table public.documents         enable row level security;
alter table public.warnings          enable row level security;
alter table public.leave_requests    enable row level security;
alter table public.leave_adjustments enable row level security;
alter table public.attendance        enable row level security;
alter table public.salary_history    enable row level security;
alter table public.requests          enable row level security;
alter table public.request_messages  enable row level security;
alter table public.announcements     enable row level security;

do $$ declare t text; begin
  foreach t in array array['settings','accounts','employees','profiles','employee_notes','documents','warnings','leave_requests',
                           'leave_adjustments','attendance','salary_history','requests','request_messages','announcements'] loop
    execute format('drop policy if exists hr_all on public.%I', t);
    execute format('drop policy if exists own_read on public.%I', t);
    execute format('drop policy if exists own_insert on public.%I', t);
  end loop;
end $$;

-- HR / admin: full access to HR data
create policy hr_all on public.accounts          for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.employees         for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.employee_notes    for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.documents         for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.warnings          for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.leave_requests    for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.leave_adjustments for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.attendance        for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.salary_history    for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.requests          for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.request_messages  for all to authenticated using (public.is_hr()) with check (public.is_hr());
create policy hr_all on public.announcements     for all to authenticated using (public.is_hr()) with check (public.is_hr());
-- profiles & settings: HR reads, only admins change
create policy hr_all on public.profiles for all to authenticated using (public.is_hr()) with check (public.is_admin());
create policy hr_all on public.settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy own_read on public.settings for select to authenticated using (true);

-- Employees: their own rows only
create policy own_read on public.profiles          for select to authenticated using (id = auth.uid());
create policy own_read on public.accounts          for select to authenticated using (id = (select account_id from public.employees where id = public.my_employee_id()));
create policy own_read on public.employees         for select to authenticated using (id = public.my_employee_id());
create policy own_read on public.documents         for select to authenticated using (employee_id = public.my_employee_id() and visible_to_employee);
create policy own_insert on public.documents       for insert to authenticated with check (employee_id = public.my_employee_id());
create policy own_read on public.warnings          for select to authenticated using (employee_id = public.my_employee_id());
create policy own_read on public.leave_requests    for select to authenticated using (employee_id = public.my_employee_id());
create policy own_insert on public.leave_requests  for insert to authenticated with check (employee_id = public.my_employee_id());
create policy own_read on public.leave_adjustments for select to authenticated using (employee_id = public.my_employee_id());
create policy own_read on public.attendance        for select to authenticated using (employee_id = public.my_employee_id());
create policy own_read on public.salary_history    for select to authenticated using (employee_id = public.my_employee_id());
create policy own_read on public.requests          for select to authenticated using (employee_id = public.my_employee_id());
create policy own_insert on public.requests        for insert to authenticated with check (employee_id = public.my_employee_id());
create policy own_read on public.request_messages  for select to authenticated
  using (exists (select 1 from public.requests r where r.id = request_id and r.employee_id = public.my_employee_id()));
create policy own_insert on public.request_messages for insert to authenticated
  with check (sender_id = auth.uid() and exists (select 1 from public.requests r where r.id = request_id and r.employee_id = public.my_employee_id()));
create policy own_read on public.announcements     for select to authenticated
  using (account_id is null or account_id = (select account_id from public.employees where id = public.my_employee_id()));

-- ---------- File storage (private bucket) ----------
insert into storage.buckets (id, name, public) values ('hr-files', 'hr-files', false)
on conflict (id) do nothing;

drop policy if exists "hr-files hr all" on storage.objects;
drop policy if exists "hr-files employee read" on storage.objects;
drop policy if exists "hr-files employee upload" on storage.objects;
create policy "hr-files hr all" on storage.objects for all to authenticated
  using (bucket_id = 'hr-files' and public.is_hr())
  with check (bucket_id = 'hr-files' and public.is_hr());
create policy "hr-files employee read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-files'
         and (storage.foldername(name))[1] = public.my_employee_id()::text
         and not exists (select 1 from public.documents d where d.file_path = objects.name and not d.visible_to_employee));
create policy "hr-files employee upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-files' and (storage.foldername(name))[1] = public.my_employee_id()::text);

-- ---------- Grants ----------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;
grant execute on all functions in schema public to authenticated;
