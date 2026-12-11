-- Runs the Fulfillment outbox worker every two minutes: queued task creations,
-- edits, assignments, comments and closes are sent to ClickUp, and status,
-- assignees, due date and comments are read back for tasks that are due.
--
-- Auth via Supabase Vault (see 20260725110000_windsor_sync_cron.sql). The
-- worker accepts this project's own service role key as the schedule. Vault
-- secrets 'project_url' and 'service_role_key' must exist on the project.
-- With no CLICKUP_API_TOKEN on the project the worker sends nothing and rows wait.
--
-- Safe to re-run: the job is replaced. To stop it: select cron.unschedule('fulfillment-worker-run');
select cron.unschedule('fulfillment-worker-run') where exists (select 1 from cron.job where jobname = 'fulfillment-worker-run');

select cron.schedule(
  'fulfillment-worker-run',
  '*/2 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/fulfillment-worker',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"limit": 25, "read_back": true}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
