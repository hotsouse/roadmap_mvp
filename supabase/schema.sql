-- RoadMap Abroad MVP schema. Run in Supabase SQL Editor.
-- Review before production. Authenticated user-owned data is protected by RLS.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  citizenship text not null default '',
  country_of_residence text not null default '',
  current_degree text not null default '',
  intended_degree text not null default '',
  field_of_study text not null default '',
  destinations text[] not null default '{}',
  language_of_instruction text not null default 'English',
  gpa numeric,
  gpa_scale text not null default '4.0',
  english_test text not null default 'Not taken',
  english_score text not null default '',
  funding_preferences text[] not null default '{}',
  intake_year integer,
  graduation_status text not null default '',
  graduation_date date,
  interests text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.universities (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  country text not null,
  official_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.scholarships (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  organization text not null default '',
  university_id uuid references public.universities(id) on delete set null,
  destination_country text not null,
  eligible_citizenships text[] not null default '{}',
  degree_levels text[] not null default '{}',
  eligible_subjects text[] not null default '{}',
  academic_requirements jsonb not null default '{}'::jsonb,
  language_requirements jsonb not null default '{}'::jsonb,
  funding_coverage text[] not null default '{}',
  required_documents text[] not null default '{}',
  application_open_date date,
  application_deadline date,
  intake_year integer,
  official_source_url text not null,
  verification_status text not null default 'needs_verification'
    check (verification_status in ('verified','needs_verification','expired','demo_record')),
  last_verified_at timestamptz,
  summary text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists scholarships_country_idx on public.scholarships(destination_country);
create index if not exists scholarships_deadline_idx on public.scholarships(application_deadline);
create index if not exists scholarships_status_idx on public.scholarships(verification_status);

create table if not exists public.scholarship_sources (
  id uuid primary key default gen_random_uuid(),
  scholarship_id uuid not null references public.scholarships(id) on delete cascade,
  source_url text not null,
  source_type text not null default 'official_provider',
  checked_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.saved_opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scholarship_id uuid not null references public.scholarships(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(user_id, scholarship_id)
);
create index if not exists saved_opportunities_user_idx on public.saved_opportunities(user_id);

create table if not exists public.application_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scholarship_id uuid references public.scholarships(id) on delete set null,
  title text not null,
  description text not null default '',
  status text not null default 'not_started'
    check (status in ('not_started','in_progress','completed')),
  due_date date,
  notes text not null default '',
  official_instructions_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists application_tasks_user_idx on public.application_tasks(user_id);
create index if not exists application_tasks_due_idx on public.application_tasks(user_id,due_date);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null,
  display_name text not null,
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  related_scholarship_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null,
  message text not null default '',
  read_at timestamptz,
  related_scholarship_id uuid references public.scholarships(id) on delete set null,
  related_task_id uuid references public.application_tasks(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.admin_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','editor')),
  created_at timestamptz not null default now()
);

-- Helper function checks roles without allowing users to write their own role.
create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_roles
    where user_id = auth.uid() and role in ('admin','editor')
  );
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.universities enable row level security;
alter table public.scholarships enable row level security;
alter table public.scholarship_sources enable row level security;
alter table public.saved_opportunities enable row level security;
alter table public.application_tasks enable row level security;
alter table public.documents enable row level security;
alter table public.notifications enable row level security;
alter table public.admin_roles enable row level security;

drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile" on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
drop policy if exists "Users insert own profile" on public.profiles;
create policy "Users insert own profile" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles for update to authenticated using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

drop policy if exists "Public read scholarships" on public.scholarships;
create policy "Public read scholarships" on public.scholarships for select to anon, authenticated using (true);
drop policy if exists "Admins manage scholarships" on public.scholarships;
create policy "Admins manage scholarships" on public.scholarships for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Public read universities" on public.universities;
create policy "Public read universities" on public.universities for select to anon, authenticated using (true);
drop policy if exists "Admins manage universities" on public.universities;
create policy "Admins manage universities" on public.universities for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Public read scholarship sources" on public.scholarship_sources;
create policy "Public read scholarship sources" on public.scholarship_sources for select to anon, authenticated using (true);
drop policy if exists "Admins manage scholarship sources" on public.scholarship_sources;
create policy "Admins manage scholarship sources" on public.scholarship_sources for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Users manage own saved opportunities" on public.saved_opportunities;
create policy "Users manage own saved opportunities" on public.saved_opportunities for all to authenticated using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "Users manage own tasks" on public.application_tasks;
create policy "Users manage own tasks" on public.application_tasks for all to authenticated using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "Users manage own documents" on public.documents;
create policy "Users manage own documents" on public.documents for all to authenticated using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "Users manage own notifications" on public.notifications;
create policy "Users manage own notifications" on public.notifications for all to authenticated using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "Users read own admin role" on public.admin_roles;
create policy "Users read own admin role" on public.admin_roles for select to authenticated using (user_id = auth.uid() or public.is_admin());
-- No insert/update/delete policy for admin_roles: assign roles from Supabase SQL editor only.

-- Create a private Storage bucket manually in Supabase Storage named "private-application-documents".
-- Do not make the bucket public. Add storage.objects policies only after reviewing the deployment setup.
