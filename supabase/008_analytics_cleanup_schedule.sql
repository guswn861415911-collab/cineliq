begin;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule(
  'cineliq-analytics-cleanup',
  '*/5 * * * *',
  'select public.cineliq_cleanup_analytics();'
);

commit;
