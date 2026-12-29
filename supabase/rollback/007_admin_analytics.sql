begin;

do $$
begin
  if exists (select 1 from public.cineliq_member_profiles)
    or exists (select 1 from public.cineliq_view_dedupe)
    or exists (select 1 from public.cineliq_member_last_activity)
    or exists (select 1 from public.cineliq_activity_daily)
    or exists (select 1 from public.cineliq_technique_totals)
    or exists (select 1 from public.cineliq_technique_daily_views) then
    raise exception 'Collected data exists; disable collection and preserve tables. Separate backup and deletion approval required.';
  end if;
end;
$$;

drop function public.cineliq_set_gender(text, uuid);
drop function public.cineliq_record_activity(text);
drop function public.cineliq_public_technique_stats();
drop function public.cineliq_admin_overview();
drop function public.cineliq_admin_members(text, integer, integer);
drop function public.cineliq_cleanup_analytics();
drop function public.cineliq_is_admin();
drop index public.cineliq_favorites_technique_analytics_idx;
drop table public.cineliq_activity_daily;
drop table public.cineliq_member_last_activity;
drop table public.cineliq_view_dedupe;
drop table public.cineliq_technique_daily_views;
drop table public.cineliq_technique_totals;
drop table public.cineliq_technique_catalog;
drop table public.cineliq_analytics_settings;
drop table public.cineliq_member_profiles;

commit;
