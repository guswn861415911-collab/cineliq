begin;

create table public.cineliq_member_profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  gender text check (gender is null or (gender = btrim(gender) and char_length(gender) between 1 and 40))
);
alter table public.cineliq_member_profiles enable row level security;
revoke all on public.cineliq_member_profiles from public, anon, authenticated;
grant select, insert, delete on public.cineliq_member_profiles to authenticated;
grant update (gender) on public.cineliq_member_profiles to authenticated;
create policy cineliq_profiles_read_own on public.cineliq_member_profiles
  for select to authenticated using ((select auth.uid()) = user_id);
create policy cineliq_profiles_insert_own on public.cineliq_member_profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy cineliq_profiles_update_own on public.cineliq_member_profiles
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy cineliq_profiles_delete_own on public.cineliq_member_profiles
  for delete to authenticated using ((select auth.uid()) = user_id);

create function public.cineliq_set_gender(p_gender text, p_expected_user_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if auth.uid() is null or p_expected_user_id is distinct from auth.uid() then
    raise exception 'Session changed' using errcode = '42501';
  end if;
  insert into public.cineliq_member_profiles (user_id, gender) values (auth.uid(), nullif(btrim(p_gender), ''))
    on conflict (user_id) do update set gender = excluded.gender;
end;
$$;
revoke all on function public.cineliq_set_gender(text, uuid) from public, anon, authenticated;
grant execute on function public.cineliq_set_gender(text, uuid) to authenticated;

create table public.cineliq_analytics_settings (
  singleton boolean primary key default true check (singleton),
  collection_enabled boolean not null default false,
  started_at timestamptz,
  time_zone text not null default 'Asia/Seoul' check (time_zone = 'Asia/Seoul'),
  check (not collection_enabled or started_at is not null)
);
insert into public.cineliq_analytics_settings (singleton) values (true);
create table public.cineliq_technique_catalog (
  technique_id text primary key check (technique_id ~ '^CAM-[0-9]{3}$')
);
create table public.cineliq_technique_totals (
  technique_id text primary key references public.cineliq_technique_catalog(technique_id),
  views_total bigint not null default 0 check (views_total >= 0)
);
create table public.cineliq_technique_daily_views (
  technique_id text not null references public.cineliq_technique_catalog(technique_id),
  view_date date not null,
  views bigint not null default 0 check (views >= 0),
  primary key (technique_id, view_date)
);
create index cineliq_daily_views_date_idx on public.cineliq_technique_daily_views (view_date, technique_id);
create table public.cineliq_view_dedupe (
  user_id uuid not null references auth.users(id) on delete cascade,
  technique_id text not null references public.cineliq_technique_catalog(technique_id),
  view_date date not null,
  primary key (user_id, technique_id, view_date)
);
create index cineliq_view_dedupe_date_idx on public.cineliq_view_dedupe (view_date);
create table public.cineliq_member_last_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_active_at timestamptz not null
);
create index cineliq_member_last_activity_time_idx on public.cineliq_member_last_activity (last_active_at desc);
create table public.cineliq_activity_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_date date not null,
  last_active_at timestamptz not null,
  primary key (user_id, activity_date)
);
create index cineliq_activity_daily_date_idx on public.cineliq_activity_daily (activity_date, user_id);
create index cineliq_favorites_technique_analytics_idx on public.cineliq_favorites (technique_id);

alter table public.cineliq_analytics_settings enable row level security;
alter table public.cineliq_technique_catalog enable row level security;
alter table public.cineliq_technique_totals enable row level security;
alter table public.cineliq_technique_daily_views enable row level security;
alter table public.cineliq_view_dedupe enable row level security;
alter table public.cineliq_member_last_activity enable row level security;
alter table public.cineliq_activity_daily enable row level security;
revoke all on table public.cineliq_analytics_settings, public.cineliq_technique_catalog,
  public.cineliq_technique_totals, public.cineliq_technique_daily_views,
  public.cineliq_view_dedupe, public.cineliq_member_last_activity, public.cineliq_activity_daily
  from public, anon, authenticated;

create function public.cineliq_is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.cineliq_admins where user_id = auth.uid()
  );
$$;
revoke all on function public.cineliq_is_admin() from public, anon, authenticated;
grant execute on function public.cineliq_is_admin() to authenticated;

create function public.cineliq_record_activity(p_technique_id text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  current_time_value timestamptz := now();
  current_day date := (now() at time zone 'Asia/Seoul')::date;
  previous_time timestamptz;
  inserted_count integer := 0;
begin
  if caller is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users where id = caller) then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.cineliq_analytics_settings where singleton and collection_enabled) then
    return jsonb_build_object('enabled', false, 'recorded', false);
  end if;
  if p_technique_id is not null and not exists (
    select 1 from public.cineliq_technique_catalog where technique_id = p_technique_id
  ) then raise exception 'Unknown technique' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(caller::text, 773));
  select last_active_at into previous_time from public.cineliq_member_last_activity where user_id = caller;
  if previous_time is null or previous_time <= current_time_value - interval '5 minutes'
     or (previous_time at time zone 'Asia/Seoul')::date <> current_day then
    insert into public.cineliq_member_last_activity values (caller, current_time_value)
      on conflict (user_id) do update set last_active_at = excluded.last_active_at;
    insert into public.cineliq_activity_daily values (caller, current_day, current_time_value)
      on conflict (user_id, activity_date) do update set last_active_at = excluded.last_active_at;
  end if;
  if p_technique_id is not null then
    insert into public.cineliq_view_dedupe values (caller, p_technique_id, current_day) on conflict do nothing;
    get diagnostics inserted_count = row_count;
    if inserted_count = 1 then
      insert into public.cineliq_technique_totals values (p_technique_id, 1)
        on conflict (technique_id) do update set views_total = public.cineliq_technique_totals.views_total + 1;
      insert into public.cineliq_technique_daily_views values (p_technique_id, current_day, 1)
        on conflict (technique_id, view_date) do update set views = public.cineliq_technique_daily_views.views + 1;
    end if;
  end if;
  return jsonb_build_object('enabled', true, 'recorded', inserted_count = 1);
end;
$$;
revoke all on function public.cineliq_record_activity(text) from public, anon, authenticated;
grant execute on function public.cineliq_record_activity(text) to authenticated;

create function public.cineliq_public_technique_stats()
returns jsonb language sql stable security definer set search_path = ''
as $$
  with dates as (select (now() at time zone 'Asia/Seoul')::date as today),
  recent as (
    select technique_id,
      sum(views) filter (where view_date >= dates.today - 6) as views_7d,
      sum(views) as views_30d
    from public.cineliq_technique_daily_views cross join dates
    where view_date between dates.today - 29 and dates.today group by technique_id
  ), bookmarks as (
    select technique_id, count(*) as bookmarks from public.cineliq_favorites group by technique_id
  )
  select jsonb_build_object('started_at', settings.started_at, 'enabled', settings.collection_enabled,
    'as_of', now(), 'time_zone', settings.time_zone,
    'techniques', coalesce((select jsonb_agg(jsonb_build_object(
      'technique_id', catalog.technique_id,
      'views_total', case when settings.started_at is not null then coalesce(totals.views_total, 0) end,
      'views_7d', case when settings.started_at is not null then coalesce(recent.views_7d, 0) end,
      'views_30d', case when settings.started_at is not null then coalesce(recent.views_30d, 0) end,
      'bookmarks', coalesce(bookmarks.bookmarks, 0)) order by catalog.technique_id)
      from public.cineliq_technique_catalog catalog
      left join public.cineliq_technique_totals totals using (technique_id)
      left join recent using (technique_id) left join bookmarks using (technique_id)), '[]'::jsonb))
  from public.cineliq_analytics_settings settings where singleton;
$$;
revoke all on function public.cineliq_public_technique_stats() from public, anon, authenticated;
grant execute on function public.cineliq_public_technique_stats() to anon, authenticated;

create function public.cineliq_admin_overview()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  settings public.cineliq_analytics_settings;
  result jsonb;
begin
  if not public.cineliq_is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  select * into settings from public.cineliq_analytics_settings where singleton;
  select jsonb_build_object(
    'members_total', count(*),
    'members_today', count(*) filter (where created_at >= today::timestamp at time zone 'Asia/Seoul'),
    'members_7d', count(*) filter (where created_at >= (today - 6)::timestamp at time zone 'Asia/Seoul'),
    'members_30d', count(*) filter (where created_at >= (today - 29)::timestamp at time zone 'Asia/Seoul')
  ) into result from auth.users;
  return result || jsonb_build_object(
    'started_at', settings.started_at, 'enabled', settings.collection_enabled, 'as_of', now(),
    'active_7d', case when settings.started_at is not null then (
      select count(distinct user_id) from public.cineliq_activity_daily where activity_date between today - 6 and today) end,
    'active_30d', case when settings.started_at is not null then (
      select count(distinct user_id) from public.cineliq_activity_daily where activity_date between today - 29 and today) end,
    'views_total', case when settings.started_at is not null then (
      select coalesce(sum(views_total), 0) from public.cineliq_technique_totals) end,
    'daily', (select jsonb_agg(jsonb_build_object('date', days.day,
      'signups', (select count(*) from auth.users where created_at >= days.day::timestamp at time zone 'Asia/Seoul'
        and created_at < (days.day + 1)::timestamp at time zone 'Asia/Seoul'),
      'active', case when settings.started_at is not null and days.day >= (settings.started_at at time zone 'Asia/Seoul')::date
        then (select count(*) from public.cineliq_activity_daily where activity_date = days.day) end)
      order by days.day) from (select today - day_offset as day from generate_series(0,29) as day_offset) days),
    'top_views', case when settings.started_at is not null then coalesce((select jsonb_agg(to_jsonb(top_rows))
      from (select technique_id, views_total as count from public.cineliq_technique_totals
        where views_total > 0 order by views_total desc, technique_id limit 10) top_rows), '[]'::jsonb) else null end,
    'top_bookmarks', coalesce((select jsonb_agg(to_jsonb(top_rows)) from (
      select favorites.technique_id, count(*) as count from public.cineliq_favorites favorites
      join public.cineliq_technique_catalog catalog using (technique_id)
      group by favorites.technique_id order by count(*) desc, favorites.technique_id limit 10
    ) top_rows), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.cineliq_admin_overview() from public, anon, authenticated;
grant execute on function public.cineliq_admin_overview() to authenticated;

create function public.cineliq_admin_members(p_search text default '', p_page integer default 0, p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  member_rows jsonb;
begin
  if not public.cineliq_is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_search is null or char_length(p_search) > 80 or p_page is null or p_page not between 0 and 10000
     or p_limit is null or p_limit not between 1 and 50 then
    raise exception 'Invalid member page' using errcode = '22023';
  end if;
  with names as (
    select users.id, coalesce(nullif(btrim(left(users.raw_user_meta_data ->> 'display_name', 80)), ''),
      nullif(btrim(left(users.raw_user_meta_data ->> 'full_name', 80)), ''),
      nullif(btrim(left(users.raw_user_meta_data ->> 'name', 80)), ''), '이름 미입력') as display_name
    from auth.users users
  ), page_rows as (
    select names.display_name, profiles.gender from names
    left join public.cineliq_member_profiles profiles on profiles.user_id = names.id
    where strpos(lower(names.display_name), lower(btrim(p_search))) > 0
    order by names.display_name, names.id limit p_limit + 1 offset p_page * p_limit
  ) select coalesce(jsonb_agg(jsonb_build_object('display_name', display_name, 'gender', gender)), '[]'::jsonb)
    into member_rows from page_rows;
  return jsonb_build_object('members', (select coalesce(jsonb_agg(value order by ordinal), '[]'::jsonb)
    from jsonb_array_elements(member_rows) with ordinality as rows(value, ordinal) where ordinal <= p_limit),
    'has_more', jsonb_array_length(member_rows) > p_limit);
end;
$$;
revoke all on function public.cineliq_admin_members(text, integer, integer) from public, anon, authenticated;
grant execute on function public.cineliq_admin_members(text, integer, integer) to authenticated;

create function public.cineliq_cleanup_analytics()
returns void language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.cineliq_view_dedupe where view_date < (now() at time zone 'Asia/Seoul')::date - 1;
  delete from public.cineliq_activity_daily where activity_date < (now() at time zone 'Asia/Seoul')::date - 89;
end;
$$;
revoke all on function public.cineliq_cleanup_analytics() from public, anon, authenticated;
grant execute on function public.cineliq_cleanup_analytics() to service_role;

insert into public.cineliq_technique_catalog (technique_id) values
('CAM-001'),
('CAM-002'),
('CAM-003'),
('CAM-004'),
('CAM-005'),
('CAM-006'),
('CAM-007'),
('CAM-008'),
('CAM-009'),
('CAM-010'),
('CAM-011'),
('CAM-012'),
('CAM-013'),
('CAM-014'),
('CAM-015'),
('CAM-016'),
('CAM-017'),
('CAM-018'),
('CAM-019'),
('CAM-020'),
('CAM-021'),
('CAM-022'),
('CAM-023'),
('CAM-024'),
('CAM-025'),
('CAM-026'),
('CAM-027'),
('CAM-028'),
('CAM-029'),
('CAM-030'),
('CAM-031'),
('CAM-032'),
('CAM-033'),
('CAM-034'),
('CAM-035'),
('CAM-036'),
('CAM-037'),
('CAM-038'),
('CAM-039'),
('CAM-040'),
('CAM-041'),
('CAM-042'),
('CAM-043'),
('CAM-044'),
('CAM-045'),
('CAM-046'),
('CAM-047'),
('CAM-048'),
('CAM-049'),
('CAM-050'),
('CAM-051'),
('CAM-052'),
('CAM-053'),
('CAM-054'),
('CAM-055'),
('CAM-056'),
('CAM-057'),
('CAM-058'),
('CAM-059'),
('CAM-060'),
('CAM-061'),
('CAM-062'),
('CAM-063'),
('CAM-064'),
('CAM-065'),
('CAM-066'),
('CAM-067'),
('CAM-068'),
('CAM-069'),
('CAM-070'),
('CAM-071'),
('CAM-072'),
('CAM-073'),
('CAM-074'),
('CAM-075'),
('CAM-076'),
('CAM-077'),
('CAM-078'),
('CAM-079'),
('CAM-080'),
('CAM-081'),
('CAM-082'),
('CAM-083'),
('CAM-084'),
('CAM-085'),
('CAM-086'),
('CAM-087'),
('CAM-088'),
('CAM-089'),
('CAM-090'),
('CAM-091'),
('CAM-092'),
('CAM-093'),
('CAM-094'),
('CAM-095'),
('CAM-096'),
('CAM-097'),
('CAM-098'),
('CAM-099'),
('CAM-100'),
('CAM-101'),
('CAM-102'),
('CAM-103'),
('CAM-104'),
('CAM-105'),
('CAM-106'),
('CAM-107'),
('CAM-108'),
('CAM-109'),
('CAM-110'),
('CAM-111'),
('CAM-112'),
('CAM-113'),
('CAM-114'),
('CAM-115'),
('CAM-116'),
('CAM-117'),
('CAM-118'),
('CAM-119'),
('CAM-120'),
('CAM-121'),
('CAM-122'),
('CAM-123'),
('CAM-124'),
('CAM-125'),
('CAM-126'),
('CAM-127'),
('CAM-128'),
('CAM-129'),
('CAM-130'),
('CAM-131'),
('CAM-132'),
('CAM-133'),
('CAM-134'),
('CAM-135'),
('CAM-136'),
('CAM-137'),
('CAM-138'),
('CAM-139'),
('CAM-140'),
('CAM-141'),
('CAM-142'),
('CAM-143'),
('CAM-144'),
('CAM-145'),
('CAM-146'),
('CAM-147'),
('CAM-148'),
('CAM-149'),
('CAM-150'),
('CAM-151'),
('CAM-152'),
('CAM-153'),
('CAM-154'),
('CAM-155'),
('CAM-156'),
('CAM-157'),
('CAM-158'),
('CAM-159'),
('CAM-160'),
('CAM-161'),
('CAM-162'),
('CAM-163'),
('CAM-164'),
('CAM-165'),
('CAM-166'),
('CAM-167'),
('CAM-168'),
('CAM-169'),
('CAM-170'),
('CAM-171'),
('CAM-172'),
('CAM-173'),
('CAM-174'),
('CAM-175'),
('CAM-176'),
('CAM-177'),
('CAM-178'),
('CAM-179'),
('CAM-180'),
('CAM-181'),
('CAM-182'),
('CAM-183'),
('CAM-184'),
('CAM-185'),
('CAM-186'),
('CAM-187'),
('CAM-188'),
('CAM-189'),
('CAM-190'),
('CAM-191'),
('CAM-192'),
('CAM-193'),
('CAM-194'),
('CAM-195'),
('CAM-196'),
('CAM-197'),
('CAM-198'),
('CAM-199'),
('CAM-200'),
('CAM-201'),
('CAM-202'),
('CAM-203'),
('CAM-204'),
('CAM-205'),
('CAM-206'),
('CAM-207'),
('CAM-208'),
('CAM-209'),
('CAM-210'),
('CAM-211'),
('CAM-212'),
('CAM-213'),
('CAM-214'),
('CAM-215'),
('CAM-216'),
('CAM-217'),
('CAM-218'),
('CAM-219'),
('CAM-220'),
('CAM-221'),
('CAM-222'),
('CAM-223'),
('CAM-224'),
('CAM-225'),
('CAM-226'),
('CAM-227'),
('CAM-228'),
('CAM-229'),
('CAM-230'),
('CAM-231'),
('CAM-232'),
('CAM-233'),
('CAM-234'),
('CAM-235'),
('CAM-236'),
('CAM-237'),
('CAM-238'),
('CAM-239'),
('CAM-240'),
('CAM-241'),
('CAM-242'),
('CAM-243'),
('CAM-244'),
('CAM-245'),
('CAM-246'),
('CAM-247'),
('CAM-248'),
('CAM-249'),
('CAM-250'),
('CAM-251'),
('CAM-252'),
('CAM-253'),
('CAM-254'),
('CAM-255'),
('CAM-256'),
('CAM-257'),
('CAM-258'),
('CAM-259'),
('CAM-260'),
('CAM-261'),
('CAM-262'),
('CAM-263'),
('CAM-264'),
('CAM-265'),
('CAM-266'),
('CAM-267'),
('CAM-268'),
('CAM-269'),
('CAM-270'),
('CAM-271'),
('CAM-272'),
('CAM-273'),
('CAM-274'),
('CAM-275'),
('CAM-276'),
('CAM-277'),
('CAM-278'),
('CAM-279'),
('CAM-280'),
('CAM-281'),
('CAM-282'),
('CAM-283'),
('CAM-284'),
('CAM-285'),
('CAM-286'),
('CAM-287'),
('CAM-288'),
('CAM-289'),
('CAM-290'),
('CAM-291'),
('CAM-292'),
('CAM-293'),
('CAM-294'),
('CAM-295'),
('CAM-296'),
('CAM-297'),
('CAM-298'),
('CAM-299'),
('CAM-300'),
('CAM-301'),
('CAM-302'),
('CAM-303'),
('CAM-304'),
('CAM-305'),
('CAM-306'),
('CAM-307'),
('CAM-308'),
('CAM-309'),
('CAM-310'),
('CAM-311'),
('CAM-312'),
('CAM-313'),
('CAM-314'),
('CAM-315'),
('CAM-316'),
('CAM-317'),
('CAM-318'),
('CAM-319'),
('CAM-320'),
('CAM-321'),
('CAM-322'),
('CAM-323'),
('CAM-324'),
('CAM-325'),
('CAM-326'),
('CAM-327'),
('CAM-328'),
('CAM-329'),
('CAM-330'),
('CAM-331'),
('CAM-332'),
('CAM-333'),
('CAM-334'),
('CAM-335'),
('CAM-336'),
('CAM-337'),
('CAM-338'),
('CAM-339'),
('CAM-340'),
('CAM-341'),
('CAM-342'),
('CAM-343'),
('CAM-344'),
('CAM-345'),
('CAM-346'),
('CAM-347'),
('CAM-348'),
('CAM-349'),
('CAM-350'),
('CAM-351'),
('CAM-352'),
('CAM-353'),
('CAM-354'),
('CAM-355'),
('CAM-356'),
('CAM-357'),
('CAM-358'),
('CAM-359'),
('CAM-360'),
('CAM-361'),
('CAM-362'),
('CAM-363'),
('CAM-364'),
('CAM-365'),
('CAM-366'),
('CAM-367'),
('CAM-368'),
('CAM-369'),
('CAM-370'),
('CAM-371'),
('CAM-372'),
('CAM-373'),
('CAM-374'),
('CAM-375'),
('CAM-376'),
('CAM-377'),
('CAM-378'),
('CAM-379'),
('CAM-380'),
('CAM-381'),
('CAM-382'),
('CAM-383'),
('CAM-384'),
('CAM-385'),
('CAM-386'),
('CAM-387'),
('CAM-388'),
('CAM-389'),
('CAM-390'),
('CAM-391'),
('CAM-392'),
('CAM-393'),
('CAM-394'),
('CAM-395'),
('CAM-396'),
('CAM-397'),
('CAM-398'),
('CAM-399'),
('CAM-400'),
('CAM-401'),
('CAM-402'),
('CAM-403'),
('CAM-404'),
('CAM-405'),
('CAM-406'),
('CAM-407'),
('CAM-408'),
('CAM-409'),
('CAM-410'),
('CAM-411'),
('CAM-412'),
('CAM-413'),
('CAM-414');

commit;
