begin;

select cron.unschedule(jobid) from cron.job where jobname = 'cineliq-analytics-cleanup';

commit;
