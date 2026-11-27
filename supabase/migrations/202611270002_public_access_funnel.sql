begin;

create table roadmap_research.public_visits (
  id uuid primary key,
  created_at timestamptz not null default clock_timestamp(),
  stages jsonb not null default '{}',
  user_id uuid references auth.users(id) on delete cascade,
  linked_at timestamptz,
  registered_at timestamptz,
  resumed_at timestamptz
);
create index research_public_visits_user on roadmap_research.public_visits(user_id) where user_id is not null;
alter table roadmap_research.public_visits enable row level security;

-- No profile data, search text or IP address crosses this endpoint.
create function public.research_guest_funnel(p_visit uuid, p_stages text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  stages_now jsonb;
begin
  if p_visit is null or p_stages is null or cardinality(p_stages) not between 1 and 5
    or not ('visit' = any(p_stages)) or exists (
      select 1 from unnest(p_stages) stage
      where stage is null or stage not in ('visit','explore','attempt','modal','started')
    )
    or ('started' = any(p_stages) and not ('modal' = any(p_stages))) then
    raise exception 'Invalid public event';
  end if;
  select jsonb_object_agg(stage, clock_timestamp()) into stages_now from (
    select distinct unnest(p_stages) as stage
  ) as stages;
  insert into roadmap_research.public_visits as stored (id, stages) values (p_visit, stages_now)
  on conflict (id) do update set stages = excluded.stages || stored.stages
  where exists (select 1 from unnest(p_stages) as requested(stage) where not stored.stages ? requested.stage);
end;
$$;

create function public.research_link_funnel(p_visit uuid, p_resumed boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := roadmap_research.actor();
  registration timestamptz;
  event_at timestamptz := clock_timestamp();
begin
  if p_visit is null or p_resumed is null then raise exception 'Invalid visit'; end if;
  select u.email_confirmed_at into registration from auth.users u
  where u.id = actor_id and u.raw_user_meta_data->>'acquisition_visit' = p_visit::text
    and u.raw_user_meta_data->>'terms_version' = 'account-v1'
    and u.email_confirmed_at >= now() - interval '24 hours';
  -- Email confirmation can finish just before the guest's queued event reaches the database.
  if registration is not null then
    insert into roadmap_research.public_visits(id, stages)
    values (p_visit, jsonb_build_object('visit', registration, 'modal', registration, 'started', registration))
    on conflict (id) do nothing;
  end if;
  update roadmap_research.public_visits set
    user_id = actor_id,
    linked_at = coalesce(linked_at, event_at),
    registered_at = coalesce(registered_at, registration),
    resumed_at = case when p_resumed then coalesce(resumed_at, event_at) else resumed_at end
  where id = p_visit and (user_id is null or user_id = actor_id);
end;
$$;

create view roadmap_research.funnel_visits as
with visits as (
  select v.*, case when v.user_id is not null
    then lead(v.linked_at) over (partition by v.user_id order by v.linked_at, v.id) end as next_link
  from roadmap_research.public_visits v
  where v.user_id is null or exists (select 1 from roadmap_research.real_users real where real.id = v.user_id)
)
select v.*,
  exists (select 1 from roadmap_research.sessions s where s.user_id = v.user_id
    and s.started_at >= v.created_at and s.last_seen_at >= v.linked_at
    and (v.next_link is null or s.started_at < v.next_link) and s.distinct_features > 0) as meaningful,
  exists (select 1 from roadmap_research.feedback f where f.user_id = v.user_id
    and f.completed_at >= v.linked_at and (v.next_link is null or f.completed_at < v.next_link)) as survey_completed
from visits v;

create function public.research_funnel_analytics() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor_id uuid := roadmap_research.actor();
begin
  if not exists (select 1 from public.admin_roles where user_id = actor_id and role = 'admin') then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'visited', count(*), 'explored', count(*) filter (where stages ? 'explore'),
      'attempted', count(*) filter (where stages ? 'attempt'), 'modal', count(*) filter (where stages ? 'modal'),
      'started', count(*) filter (where stages ? 'started'), 'registered', count(*) filter (where registered_at is not null),
      'resumed', count(*) filter (where resumed_at is not null), 'meaningful', count(*) filter (where meaningful),
      'survey', count(*) filter (where survey_completed)
    ) from roadmap_research.funnel_visits
  );
end;
$$;

create function public.research_funnel_export() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_array(
    v.id, v.user_id, v.stages->>'visit', v.stages->>'explore', v.stages->>'attempt',
    v.stages->>'modal', v.stages->>'started', v.registered_at, v.resumed_at,
    v.meaningful::text, v.survey_completed::text
  ) order by v.created_at, v.id), '[]'::jsonb)
  from roadmap_research.funnel_visits v
  join roadmap_research.participants p on p.user_id = v.user_id and p.export_consent
$$;

revoke all on function public.research_guest_funnel(uuid,text[]), public.research_link_funnel(uuid,boolean),
  public.research_funnel_analytics(), public.research_funnel_export() from public, anon, authenticated;
grant execute on function public.research_guest_funnel(uuid,text[]) to anon, authenticated;
grant execute on function public.research_link_funnel(uuid,boolean), public.research_funnel_analytics() to authenticated;
grant execute on function public.research_funnel_export() to service_role;

commit;
