select table_schema, table_name, column_name, data_type
from information_schema.columns
where (table_schema = 'auth' and table_name = 'users' and column_name in ('id','created_at','raw_user_meta_data'))
   or (table_schema = 'public' and table_name in ('cineliq_admins','cineliq_settings','cineliq_favorites','cineliq_folders','cineliq_folder_items'))
order by table_schema, table_name, ordinal_position;

select namespace.nspname as schema_name, tables.relname as table_name, tables.relrowsecurity as rls_enabled
from pg_catalog.pg_class tables join pg_catalog.pg_namespace namespace on namespace.oid = tables.relnamespace
where namespace.nspname = 'public' and tables.relname in (
  'cineliq_admins','cineliq_settings','cineliq_favorites','cineliq_folders','cineliq_folder_items',
  'cineliq_member_profiles','cineliq_analytics_settings','cineliq_technique_catalog',
  'cineliq_technique_totals','cineliq_technique_daily_views','cineliq_view_dedupe',
  'cineliq_member_last_activity','cineliq_activity_daily'
) order by tables.relname;

select tables.relname as table_name, constraints.conname, pg_catalog.pg_get_constraintdef(constraints.oid) as definition
from pg_catalog.pg_constraint constraints
join pg_catalog.pg_class tables on tables.oid = constraints.conrelid
join pg_catalog.pg_namespace namespace on namespace.oid = tables.relnamespace
where namespace.nspname = 'public' and tables.relname in ('cineliq_favorites','cineliq_folders','cineliq_folder_items')
order by tables.relname, constraints.conname;

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_catalog.pg_policies where schemaname = 'public'
and tablename in ('cineliq_admins','cineliq_favorites','cineliq_folders','cineliq_folder_items')
order by tablename, policyname;

select functions.proname, pg_catalog.pg_get_function_identity_arguments(functions.oid) as arguments,
  functions.prosecdef as security_definer, functions.proconfig, functions.proacl
from pg_catalog.pg_proc functions join pg_catalog.pg_namespace namespace on namespace.oid = functions.pronamespace
where namespace.nspname = 'public' and functions.proname in (
  'cineliq_can_write','cineliq_is_admin','cineliq_admin_members','cineliq_admin_overview',
  'cineliq_set_gender','cineliq_public_technique_stats','cineliq_record_activity','cineliq_cleanup_analytics'
) order by functions.proname;

select 'favorites' as relation, count(*) as rows from public.cineliq_favorites
union all select 'folders', count(*) from public.cineliq_folders
union all select 'folder_items', count(*) from public.cineliq_folder_items;

select extname from pg_catalog.pg_extension where extname = 'pg_cron';
