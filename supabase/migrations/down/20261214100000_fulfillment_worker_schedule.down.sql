-- Stops the scheduled Fulfillment worker. The worker can still be run by an admin.
select cron.unschedule('fulfillment-worker-run') where exists (select 1 from cron.job where jobname = 'fulfillment-worker-run');
