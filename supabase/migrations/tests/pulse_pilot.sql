-- Dev only. Uses an unenrolled demo client and one existing admin identity.
-- Only Pulse rows are written and the transaction is always rolled back.
begin;
set local plpgsql.check_asserts = on;
do $test$
declare
  demo uuid;
  admin_id uuid;
  report_id uuid;
  request_id uuid;
  revoked_id uuid;
  report_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  new_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  request_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  expired_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  revoked_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  report jsonb := '{"name":"Demo","feed":["Synthetic update"]}';
  request jsonb := '{"name":"Demo","question":"Which day?","assignee":"Test expert"}';
  candidate text;
begin
  select c.id into strict demo from public.clients c
    where c.name = 'ABC Company' and not exists (
      select 1 from public.pulse_workspaces w where w.client_id = c.id
    );
  select user_id into strict admin_id from public.user_roles where role = 'admin' limit 1;
  insert into public.pulse_workspaces(client_id) values (demo);
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;
  update public.pulse_workspaces set revision = revision + 1, settings = '{"private":"staff only"}'
    where client_id = demo and revision = 0;
  assert found, 'admin can update the demo workspace';
  update public.pulse_workspaces set revision = 2 where client_id = demo and revision = 0;
  assert not found, 'stale workspace revision must not match';
  insert into public.pulse_links(client_id, kind, token_hash, snapshot)
    values (demo, 'report', encode(sha256(convert_to(report_token,'UTF8')),'hex'), report)
    returning id into report_id;
  begin
    insert into public.pulse_links(client_id, kind, token_hash, snapshot)
      values (demo, 'report', encode(sha256(convert_to(new_token,'UTF8')),'hex'), report);
    assert false, 'duplicate active report';
  exception when unique_violation then null;
  end;
  foreach candidate in array array[request_token, expired_token, revoked_token] loop
    insert into public.pulse_links(client_id, kind, token_hash, snapshot, expires_at)
      values (demo, 'request', encode(sha256(convert_to(candidate,'UTF8')),'hex'),
        request || '{"private":"must not be returned"}'::jsonb,
        now() + case when candidate = expired_token then interval '-1 minute' else interval '1 day' end)
      returning id into revoked_id;
    if candidate = request_token then request_id := revoked_id; end if;
  end loop;
  update public.pulse_links set revoked = true where id = revoked_id;
  assert found, 'admin request revocation';
  assert public.pulse_replace_report(gen_random_uuid(), report_id, '{}', null) is false, 'wrong client';
  assert public.pulse_replace_report(demo, request_id, '{}', null) is false, 'request cannot become report';

  -- No admin role for this simulated signed-in visitor.
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  assert not exists (select 1 from public.pulse_workspaces where client_id = demo), 'workspace RLS';
  assert not exists (select 1 from public.pulse_links where client_id = demo), 'link RLS';
  update public.pulse_workspaces set settings = '{}' where client_id = demo;
  assert not found, 'non-admin edit';
  update public.pulse_links set revoked = true where id = report_id;
  assert not found, 'non-admin revocation';
  assert public.pulse_replace_report(demo, report_id, '{}', null) is false, 'non-admin replace';
  begin
    insert into public.pulse_links(client_id, kind, token_hash, snapshot, expires_at)
      values (demo, 'request', encode(sha256(convert_to(new_token,'UTF8')),'hex'), request, now()+interval '1 day');
    assert false, 'non-admin created a request';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin
    perform 1 from public.pulse_workspaces where client_id = demo;
    assert false, 'anonymous workspace select';
  exception when insufficient_privilege then null;
  end;
  begin
    perform answer from public.pulse_links where client_id = demo;
    assert false, 'anonymous answers select';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.pulse_replace_report(demo, report_id, '{}', null);
    assert false, 'anonymous report replacement';
  exception when insufficient_privilege then null;
  end;
  assert public.pulse_open(report_token,'report') is not distinct from report, 'approved report only';
  assert public.pulse_open(report_token,'request') is null, 'report cannot read request';
  assert public.pulse_answer(report_token,'No') is false, 'report cannot reply';
  assert public.pulse_open(request_token,'report') is null, 'request cannot read report';
  assert public.pulse_open(request_token,'request') is not distinct from request, 'request allowlist';
  foreach candidate in array array[expired_token, revoked_token, new_token, 'invalid', null] loop
    assert public.pulse_open(candidate,'request') is null, 'expired, revoked or invalid request opened';
    assert public.pulse_answer(candidate,'No') is false, 'expired, revoked or invalid reply accepted';
  end loop;
  assert public.pulse_answer(request_token,E' \t\n') is false, 'blank answer';
  assert public.pulse_answer(request_token,repeat('x',4001)) is false, 'oversize answer';
  assert public.pulse_answer(request_token,' Friday ') is true, 'first reply';
  assert public.pulse_answer(request_token,'Sunday') is false, 'replay';
  assert public.pulse_open(request_token,'request') is null, 'spent token';
  assert public.pulse_open(report_token,'report') is not distinct from report, 'answer kept private';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  assert exists (select 1 from public.pulse_links where id = request_id
    and answer = 'Friday' and answered_at is not null), 'original answer visible to staff';
  begin
    update public.pulse_links set answer = 'Sunday' where id = request_id;
    assert false, 'staff cannot overwrite replies';
  exception when insufficient_privilege then null;
  end;
  assert public.pulse_replace_report(demo, report_id, '{"name":"Updated"}', null) is true, 'refresh';
  assert public.pulse_open(report_token,'report') = '{"name":"Updated"}'::jsonb, 'refresh keeps token';
  assert public.pulse_replace_report(demo, report_id, report,
    encode(sha256(convert_to(new_token,'UTF8')),'hex')) is true, 'rotation';
  assert public.pulse_open(report_token,'report') is null, 'old token revoked on rotation';
  assert public.pulse_open(new_token,'report') is not distinct from report, 'new token works';
  update public.pulse_links set revoked = true where id = report_id;
  assert found, 'admin report revocation';
  assert public.pulse_open(new_token,'report') is null, 'revoked report unavailable';
  assert public.pulse_replace_report(demo, report_id, report, null) is false, 'revocation final';
  reset role;
end;
$test$;
select 'Pulse checks passed' as result;
rollback;
