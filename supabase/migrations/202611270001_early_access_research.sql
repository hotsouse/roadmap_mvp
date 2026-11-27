begin;

create schema if not exists roadmap_research;
revoke all on schema roadmap_research from public, anon, authenticated;

create table roadmap_research.participants (
  user_id uuid primary key references auth.users(id) on delete cascade,
  export_consent boolean not null default false,
  version text not null default 'early-access-v1'
);
create table roadmap_research.sessions (
  id uuid primary key,
  user_id uuid not null references roadmap_research.participants(user_id) on delete cascade,
  started_at timestamptz not null default clock_timestamp(),
  last_seen_at timestamptz not null default clock_timestamp(),
  counts jsonb not null default '{}',
  distinct_features integer not null default 0,
  distinct_modules integer not null default 0,
  active_seconds integer not null default 0 check (active_seconds between 0 and 28800),
  reached_bottom boolean not null default false,
  locale text not null check (locale in ('en','kk','ru')),
  version text not null,
  eligible_at timestamptz,
  offered_at timestamptz,
  trigger_type text check (trigger_type in ('page_bottom','distinct_modules','active_time','manual')),
  displayed_at timestamptz,
  postponed_at timestamptz,
  dismissed_at timestamptz
);
create index research_sessions_user on roadmap_research.sessions(user_id);
create table roadmap_research.feedback (
  user_id uuid primary key references roadmap_research.participants(user_id) on delete cascade,
  session_id uuid not null references roadmap_research.sessions(id) on delete cascade,
  completed_at timestamptz not null default clock_timestamp(),
  discovery text not null check (discovery in ('yes','partially','no')),
  usability smallint not null check (usability between 1 and 5),
  feature text not null check (feature in ('scholarship_search','personalized_matching','application_roadmap','document_checklist','none')),
  intention text not null check (intention in ('yes','maybe','no')),
  improvement text not null default '' check (length(improvement) <= 1000),
  locale text not null check (locale in ('en','kk','ru')),
  version text not null
);
create table roadmap_research.rewards (
  user_id uuid primary key references roadmap_research.feedback(user_id) on delete cascade,
  reward_type text not null default 'premium_trial_30_days' check (reward_type = 'premium_trial_30_days'),
  eligible_at timestamptz not null default clock_timestamp(),
  activated_at timestamptz,
  expires_at timestamptz,
  check ((activated_at is null and expires_at is null) or
    (activated_at is not null and expires_at is not null and expires_at > activated_at))
);
create table roadmap_research.settings (
  singleton boolean primary key default true check (singleton),
  premium_launch_at timestamptz
);
insert into roadmap_research.settings default values;
alter table roadmap_research.participants enable row level security;
alter table roadmap_research.sessions enable row level security;
alter table roadmap_research.feedback enable row level security;
alter table roadmap_research.rewards enable row level security;
alter table roadmap_research.settings enable row level security;

create function roadmap_research.actor() returns uuid
language plpgsql security definer set search_path = ''
as $$
declare actor_id uuid := auth.uid();
begin
  if not exists (
    select 1 from auth.users u where u.id = actor_id and u.email is not null and u.email_confirmed_at is not null
      and char_length(btrim(u.raw_user_meta_data->>'full_name')) between 2 and 120
      and jsonb_typeof(u.raw_user_meta_data->'full_name') = 'string'
  ) then
    raise exception 'Registered and verified account required' using errcode = '42501';
  end if;
  return actor_id;
end;
$$;

-- Roles, flags and launch state are operator-owned. User metadata is used only
-- for profile values and the user's own export-consent choice.
create view roadmap_research.real_users as
select u.id, u.created_at, btrim(u.raw_user_meta_data->>'full_name') as full_name, u.email,
  case when u.raw_user_meta_data->>'locale' in ('en','kk','ru') then u.raw_user_meta_data->>'locale' else 'en' end as locale,
  coalesce(u.raw_user_meta_data->'research_export' = 'true'::jsonb, false) as signup_export_consent
from auth.users u
where u.email_confirmed_at is not null
  and char_length(btrim(u.raw_user_meta_data->>'full_name')) between 2 and 120
  and jsonb_typeof(u.raw_user_meta_data->'full_name') = 'string'
  and coalesce(u.raw_app_meta_data->>'research_test_account', 'false') <> 'true'
  and coalesce(u.raw_app_meta_data->>'demo_account', 'false') <> 'true'
  and u.email !~* '(@example\.(com|org|net)$|\.invalid$|\.test$)'
  and not exists (select 1 from public.admin_roles a where a.user_id = u.id);

create function roadmap_research.reward(p_actor uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'available_to_activate', r.activated_at is null and exists (
      select 1 from roadmap_research.settings where premium_launch_at <= now()
    ),
    'reward_type', r.reward_type, 'eligible_at', r.eligible_at, 'activated_at', r.activated_at, 'expires_at', r.expires_at,
    'status', case when r.activated_at is null then 'pending_launch'
      when r.expires_at <= now() then 'expired' else 'active' end
  ) from roadmap_research.rewards r where r.user_id = p_actor
$$;

create function public.research_status() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor_id uuid := roadmap_research.actor();
begin
  insert into roadmap_research.participants (user_id, export_consent)
  select actor_id, coalesce(raw_user_meta_data->'research_export' = 'true'::jsonb, false)
  from auth.users where id = actor_id on conflict (user_id) do nothing;
  return jsonb_build_object(
    'submitted', exists (select 1 from roadmap_research.feedback where user_id = actor_id),
    'reward', roadmap_research.reward(actor_id),
    'export_consent', (select export_consent from roadmap_research.participants where user_id = actor_id),
    'is_admin', exists (select 1 from public.admin_roles where user_id = actor_id and role = 'admin')
  );
end;
$$;

create function public.research_set_export(p_consent boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare actor_id uuid := roadmap_research.actor();
begin
  if p_consent is null then raise exception 'Invalid consent'; end if;
  insert into roadmap_research.participants (user_id, export_consent) values (actor_id, p_consent)
  on conflict (user_id) do update set export_consent = excluded.export_consent;
end;
$$;

create function roadmap_research.activity_trigger(p_distinct integer, p_seconds integer, p_bottom boolean) returns text
language sql immutable set search_path = ''
as $$
  select case when p_distinct >= 3 then 'distinct_modules'
    when p_distinct > 0 and p_seconds >= 180 then 'active_time'
    when p_distinct > 0 and p_bottom then 'page_bottom' end
$$;

create function public.research_activity(
  p_session uuid, p_counts jsonb, p_seconds integer, p_locale text, p_bottom boolean, p_version text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := roadmap_research.actor();
  stored roadmap_research.sessions;
  merged jsonb;
  module_count integer;
  feature_count integer;
begin
  if p_session is null or p_locale is null or p_locale not in ('en','kk','ru') or p_version is distinct from 'early-access-v1'
    or p_seconds is null or p_seconds < 0 or p_bottom is null
    or jsonb_typeof(p_counts) is distinct from 'object' then
    raise exception 'Invalid activity';
  end if;
  if exists (select 1 from jsonb_each(p_counts) as entry(feature, amount)
    where feature not in ('scholarship_search','opportunity_requirements','personalized_matching','saved_opportunity',
      'application_roadmap','document_checklist','application_assistant') or amount::text !~ '^[1-9][0-9]{0,5}$') then
    raise exception 'Invalid feature counters';
  end if;
  if p_counts = '{}' then return; end if;

  perform public.research_status();
  insert into roadmap_research.sessions(id, user_id, locale, version)
  values (p_session, actor_id, p_locale, p_version) on conflict (id) do nothing;
  select * into stored from roadmap_research.sessions where id = p_session and user_id = actor_id for update;
  if not found then raise exception 'Invalid session'; end if;
  select coalesce(jsonb_object_agg(feature, total), '{}'), count(*),
    count(distinct case when feature in ('scholarship_search','opportunity_requirements') then 'scholarships' else feature end)
    into merged, feature_count, module_count
  from (
    select feature, max(amount::integer) as total
    from (
      select * from jsonb_each_text(stored.counts)
      union all
      select * from jsonb_each_text(p_counts)
    ) as counters(feature, amount)
    group by feature
  ) as totals;

  update roadmap_research.sessions set
    counts = merged, distinct_features = feature_count, distinct_modules = module_count,
    active_seconds = greatest(active_seconds, least(p_seconds, 28800)),
    reached_bottom = reached_bottom or p_bottom, locale = p_locale, last_seen_at = clock_timestamp(),
    eligible_at = coalesce(eligible_at, case when roadmap_research.activity_trigger(
      module_count, greatest(active_seconds, least(p_seconds, 28800)), reached_bottom or p_bottom
    ) is not null then clock_timestamp() end)
  where id = p_session;
end;
$$;

create function public.research_offer(p_session uuid, p_trigger text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := roadmap_research.actor();
  session_row roadmap_research.sessions;
  previous_count integer;
  previous_at timestamptz;
  actual_trigger text;
begin
  perform 1 from roadmap_research.participants where user_id = actor_id for update;
  if exists (select 1 from roadmap_research.feedback where user_id = actor_id) then return false; end if;
  select * into session_row from roadmap_research.sessions where id = p_session and user_id = actor_id for update;
  if not found or session_row.distinct_modules = 0 then return false; end if;
  if p_trigger = 'manual' then actual_trigger := 'manual';
  else
    actual_trigger := roadmap_research.activity_trigger(
      session_row.distinct_modules, session_row.active_seconds, session_row.reached_bottom
    );
    if actual_trigger is null or session_row.offered_at is not null then return false; end if;
    select count(*), max(offered_at) into previous_count, previous_at
    from roadmap_research.sessions where user_id = actor_id and offered_at is not null;
    if previous_count >= 2 or previous_at > clock_timestamp() - interval '24 hours' then return false; end if;
  end if;

  update roadmap_research.sessions set
    eligible_at = coalesce(eligible_at, clock_timestamp()),
    offered_at = coalesce(offered_at, clock_timestamp()),
    trigger_type = coalesce(trigger_type, actual_trigger)
  where id = p_session;
  return true;
end;
$$;

create function public.research_shown(p_session uuid) returns void
language sql security definer set search_path = ''
as $$
  update roadmap_research.sessions set displayed_at = clock_timestamp()
  where id = p_session and user_id = roadmap_research.actor()
    and offered_at is not null and displayed_at is null
$$;

create function public.research_outcome(p_session uuid, p_outcome text) returns void
language plpgsql security definer set search_path = ''
as $$
declare actor_id uuid := roadmap_research.actor();
begin
  if p_outcome is null or p_outcome not in ('dismissed','postponed') then raise exception 'Invalid outcome'; end if;
  update roadmap_research.sessions set
    displayed_at = coalesce(displayed_at, clock_timestamp()),
    dismissed_at = case when p_outcome = 'dismissed' then coalesce(dismissed_at, clock_timestamp()) else dismissed_at end,
    postponed_at = case when p_outcome = 'postponed' then coalesce(postponed_at, clock_timestamp()) else postponed_at end
  where id = p_session and user_id = actor_id and offered_at is not null;
end;
$$;

create function public.research_submit(p_session uuid, p_answers jsonb, p_locale text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := roadmap_research.actor();
  session_row roadmap_research.sessions;
  saved_reward jsonb;
begin
  perform 1 from roadmap_research.participants where user_id = actor_id for update;
  saved_reward := roadmap_research.reward(actor_id);
  if saved_reward is not null then return saved_reward; end if;

  select * into session_row from roadmap_research.sessions where id = p_session and user_id = actor_id;
  if not found or session_row.offered_at is null then raise exception 'Survey unavailable'; end if;
  if jsonb_typeof(p_answers) is distinct from 'object'
    or coalesce(p_answers->>'discovery','') not in ('yes','partially','no')
    or coalesce(p_answers->>'usability','') !~ '^[1-5]$'
    or coalesce(p_answers->>'feature','') not in ('scholarship_search','personalized_matching','application_roadmap','document_checklist','none')
    or coalesce(p_answers->>'intention','') not in ('yes','maybe','no')
    or (p_answers ? 'improvement' and jsonb_typeof(p_answers->'improvement') <> 'string')
    or coalesce(char_length(p_answers->>'improvement'),0) > 1000
    or p_locale is null or p_locale not in ('en','kk','ru') then
    raise exception 'Invalid answers';
  end if;

  update roadmap_research.sessions set displayed_at = coalesce(displayed_at, clock_timestamp()) where id = p_session;
  insert into roadmap_research.feedback (user_id, session_id, discovery, usability, feature, intention, improvement, locale, version)
    values (actor_id, p_session, p_answers->>'discovery', (p_answers->>'usability')::smallint,
      p_answers->>'feature', p_answers->>'intention', coalesce(p_answers->>'improvement',''), p_locale, session_row.version);
  insert into roadmap_research.rewards (user_id) values (actor_id);
  return roadmap_research.reward(actor_id);
end;
$$;

-- Call this in the future Premium redemption flow after the launch operator enables Premium.
-- The returned entitlement must be checked server-side before granting Premium access.
create function public.redeem_early_access_reward() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor_id uuid := roadmap_research.actor();
  activation_time timestamptz := clock_timestamp();
begin
  if not exists (select 1 from roadmap_research.settings where premium_launch_at <= activation_time) then
    return roadmap_research.reward(actor_id);
  end if;
  update roadmap_research.rewards set activated_at = activation_time, expires_at = activation_time + interval '720 hours'
  where user_id = actor_id and activated_at is null;
  return roadmap_research.reward(actor_id);
end;
$$;

create function public.research_analytics() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor_id uuid := roadmap_research.actor();
begin
  if not exists (select 1 from public.admin_roles where user_id = actor_id and role = 'admin') then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  return (
    with real as (select id from roadmap_research.real_users),
    sessions as (select s.* from roadmap_research.sessions s join real r on r.id = s.user_id),
    feedback as (select f.* from roadmap_research.feedback f join real r on r.id = f.user_id),
    usage_totals as (
      select user_id, sum(active_seconds) as seconds from sessions where distinct_features > 0 group by user_id
    ),
    feature_counts as (
      select feature, sum(n::integer) as uses, count(distinct user_id) as users
      from sessions cross join lateral jsonb_each_text(counts) as counts(feature, n) group by feature
    )
    select jsonb_build_object(
      'registered', (select count(*) from real), 'tested', (select count(*) from usage_totals),
      'eligible', (select count(distinct user_id) from sessions where eligible_at is not null),
      'displayed', (select count(distinct user_id) from sessions where displayed_at is not null),
      'completed', (select count(*) from feedback),
      'average_seconds', coalesce((select round(avg(seconds)) from usage_totals), 0),
      'average_score', (select round(avg(usability), 2) from feedback),
      'discovery_yes', (select count(*) from feedback where discovery = 'yes'),
      'intention_yes', (select count(*) from feedback where intention = 'yes'),
      'postponed', (select count(distinct user_id) from sessions where postponed_at is not null),
      'dismissed', (select count(distinct user_id) from sessions where dismissed_at is not null),
      'features', coalesce((select jsonb_agg(to_jsonb(f) order by uses desc, feature) from feature_counts f), '[]'::jsonb),
      'improvements', coalesce((select jsonb_agg(to_jsonb(g) order by mentions desc, improvement)
        from (select btrim(improvement) as improvement, count(*) as mentions from feedback
          where btrim(improvement) <> '' group by btrim(improvement) order by mentions desc, improvement limit 50) g), '[]'::jsonb)
    )
  );
end;
$$;

create function public.research_export_snapshot() returns jsonb
language sql stable security definer set search_path = ''
as $$
  with participants as (
    select u.*, coalesce(p.version, 'early-access-v1') as version from roadmap_research.real_users u
    left join roadmap_research.participants p on p.user_id = u.id
    where coalesce(p.export_consent, u.signup_export_consent)
  )
  select jsonb_build_object(
    'users', coalesce((select jsonb_agg(jsonb_build_array(id,full_name,email,created_at,locale,version) order by id)
      from participants), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(jsonb_build_array(
        s.user_id,s.id,s.started_at,s.last_seen_at,s.counts::text,s.distinct_features,s.distinct_modules,s.active_seconds,
        s.eligible_at,s.trigger_type,s.displayed_at,s.postponed_at,s.dismissed_at,s.locale,s.version
      ) order by s.started_at,s.id)
      from roadmap_research.sessions s join participants p on p.id = s.user_id), '[]'::jsonb),
    'feedback', coalesce((select jsonb_agg(jsonb_build_array(
        f.user_id,f.session_id,f.completed_at,f.discovery,f.usability,f.feature,f.intention,f.improvement,
        r.reward_type,r.eligible_at,r.activated_at,r.expires_at,roadmap_research.reward(f.user_id)->>'status',f.locale,f.version
      ) order by f.completed_at,f.user_id)
      from roadmap_research.feedback f join participants p on p.id = f.user_id
      join roadmap_research.rewards r on r.user_id = f.user_id), '[]'::jsonb)
  )
$$;

create table roadmap_research.export_lock (
  singleton boolean primary key default true check (singleton),
  lease uuid,
  expires_at timestamptz
);
insert into roadmap_research.export_lock default values;
alter table roadmap_research.export_lock enable row level security;

create function public.research_export_lease() returns uuid
language sql security definer set search_path = ''
as $$
  update roadmap_research.export_lock
    set lease = gen_random_uuid(), expires_at = clock_timestamp() + interval '10 minutes'
    where singleton and (lease is null or expires_at <= clock_timestamp())
    returning lease
$$;

create function public.research_export_release(p_lease uuid) returns void
language sql security definer set search_path = ''
as $$
  update roadmap_research.export_lock set lease = null, expires_at = null where lease = p_lease
$$;

revoke all on function
  public.research_status(), public.research_set_export(boolean),
  public.research_activity(uuid,jsonb,integer,text,boolean,text), public.research_offer(uuid,text),
  public.research_shown(uuid), public.research_outcome(uuid,text), public.research_submit(uuid,jsonb,text),
  public.redeem_early_access_reward(), public.research_analytics(), public.research_export_snapshot(),
  public.research_export_lease(), public.research_export_release(uuid)
from public, anon, authenticated;
grant execute on function
  public.research_status(), public.research_set_export(boolean),
  public.research_activity(uuid,jsonb,integer,text,boolean,text), public.research_offer(uuid,text),
  public.research_shown(uuid), public.research_outcome(uuid,text), public.research_submit(uuid,jsonb,text),
  public.redeem_early_access_reward(), public.research_analytics()
to authenticated;
grant execute on function public.research_export_snapshot(), public.research_export_lease(),
  public.research_export_release(uuid) to service_role;

commit;
