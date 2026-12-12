-- Synthetic interview and knowledge demo for Demo Construction Co (Dev only). Safe to run again: it replaces only the
-- interviews and statements it owns (fixed ids 5eed0000-...-0701/0702 and the statements below). It never touches either
-- expert's approvals link, setup code or password.
--
-- Run it AFTER seed_pitches.sql (which recreates the pitches): it links statements to one of Sam Sample's pitch drafts.
--
--   Permission: an interview_recording permission for Sam Sample and Alex Example (added only where none is active).
--   Interviews: one each, with a clearly synthetic transcript of about 400 words.
--   Statements (10): Sam Sample has two usable, two waiting for him, one proposed and one he rejected; Alex Example has
--   two usable, one proposed and one the team rejected.
--   Pitch: Sam's first pitch draft (the one awaiting approval, due in 3 days) relies on one usable statement and one
--   statement that is still waiting for the expert, so the warning on the pitch panel can be seen.
--
-- The seed runs as the database owner with triggers off for this transaction only, so the confirmations it records carry
-- no real person's id (the statements say "(synthetic)" where a typed name is shown). Real work goes through the typed
-- functions, which enforce every rule; the tests prove that.

DO $seed$
DECLARE
  c    constant uuid := '00000000-0000-0000-0000-0000000000c2';
  alex constant uuid := '5eed0000-0000-4000-8000-0000000004e2';
  sam  constant uuid := '5eed0000-0000-4000-8000-0000000004e3';
  i1   constant uuid := '5eed0000-0000-4000-8000-000000000701';
  i2   constant uuid := '5eed0000-0000-4000-8000-000000000702';
  t1 text := E'Interviewer: Thanks for making time, Sam. Let us start with the most common question homeowners ask you. How much does a new roof really cost?\n'
    'Sam Sample: It depends on the size and the pitch, but for an average New Hampshire home a full replacement usually lands between fifteen and twenty-five thousand dollars. Material prices have moved about twelve percent this year, and roofing is where homeowners feel it first.\n'
    'Interviewer: What should a homeowner do before they sign anything?\n'
    'Sam Sample: Get two written quotes and ask what each one assumes about lumber and shingles. A cheaper quote that leaves out the underlayment is not cheaper. I always tell people to budget for the roof plus a ten percent cushion, because there is almost always some rotten decking under the old shingles.\n'
    'Interviewer: How long does the work take?\n'
    'Sam Sample: A typical house takes two to three days if the weather cooperates. We start at seven in the morning and the crew cleans the yard with a magnet sweep at the end of every day. Nails in the driveway are the thing customers remember.\n'
    'Interviewer: You have been doing this a long time.\n'
    'Sam Sample: Twenty-two years. I started on a crew when I was nineteen and bought the business from the owner in 2014. The first big storm after that taught me more than the ten years before it, because every roof on the street had a different failure and I got to see why.\n'
    'Interviewer: What is the biggest myth you hear?\n'
    'Sam Sample: That a roof lasts as long as the shingle warranty says. Ventilation decides how long a roof lasts. A well ventilated roof outlives a badly ventilated one by years, whatever the box says.\n'
    'Interviewer: Anything you will not discuss?\n'
    'Sam Sample: I do not talk about what any one customer paid. That stays between us and them. Keep that out of anything you write.\n'
    'Interviewer: Last question. What would you tell a homeowner who is nervous about hiring a roofer?\n'
    'Sam Sample: Ask to see the insurance certificate and call the last three customers. A good roofer will hand you the numbers before you finish asking. Synthetic transcript for demonstration only.';
  t2 text := E'Interviewer: Alex, you handle a lot of storm damage jobs. What happens in the first hour after a storm?\n'
    'Alex Example: The phone rings. Most people want a tarp on the roof before dark, and we can usually get a crew out the same day if the damage is limited to a few areas. Our rule is to stop the water first and talk about the repair second.\n'
    'Interviewer: What should a homeowner photograph for the insurance claim?\n'
    'Alex Example: Everything, before anyone touches it. Take wide shots of each side of the house, then close ups of the damage with something for scale. Date stamps matter. I tell people to keep the damaged shingles in a bag if they can, because adjusters sometimes want to see them.\n'
    'Interviewer: How long does a claim usually take?\n'
    'Alex Example: In my experience about three weeks from the first call to the first check, longer if the insurer sends an engineer. We have worked with more than forty homeowners through a claim in the last two years.\n'
    'Interviewer: Do you recommend a particular insurer?\n'
    'Alex Example: No, and I never will. I am not going to say anything about an insurance company by name. It is not my place.\n'
    'Interviewer: What is the most common mistake?\n'
    'Alex Example: Signing a contract before the insurer has approved the scope of work. Read the paperwork twice, and never sign over your claim to a contractor. That is a red flag.\n'
    'Interviewer: Anything else for homeowners in storm season?\n'
    'Alex Example: Clear the gutters in October, trim branches that hang over the roof, and know where your main water shutoff is. Synthetic transcript for demonstration only.';
  items jsonb;
  r record;
  v_hash text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SET LOCAL session_replication_role = replica;   -- this transaction only: no triggers, so no real person is named

  -- Clean slate for what this script owns.
  UPDATE public.expert_pitches SET knowledge_item_ids = NULL WHERE client_id = c AND knowledge_item_ids IS NOT NULL;
  DELETE FROM public.expert_knowledge_items WHERE client_id = c AND record_key LIKE 'zz-p11-seed-%';
  DELETE FROM public.expert_interviews WHERE client_id = c AND id IN (i1, i2);

  -- The recording permission (only where none is active).
  INSERT INTO public.expert_permissions (client_id, entity_id, permission_type, scope_note, status, granted_on, evidence_type)
  SELECT c, e, 'interview_recording', 'Synthetic: interviews may be recorded for the knowledge base.', 'granted', CURRENT_DATE - 20, 'email'
  FROM unnest(ARRAY[sam, alex]) e
  WHERE NOT EXISTS (SELECT 1 FROM public.expert_permissions p WHERE p.client_id = c AND p.entity_id = e AND p.permission_type = 'interview_recording' AND p.status = 'granted');

  INSERT INTO public.expert_interviews (id, client_id, entity_id, title, interview_date, interviewer_name, format, topics, status,
      transcript_text, transcript_source, transcript_status, notes, data_source, created_by_kind)
  VALUES
    (i1, c, sam, 'Interview about roof replacement costs (synthetic)', CURRENT_DATE - 14, 'Fiona (synthetic)', 'video', ARRAY['roof costs', 'quotes', 'ventilation'], 'completed',
     t1, 'pasted', 'ready', 'Synthetic. Staff only: he was relaxed once we moved off pricing.', 'synthetic', 'admin'),
    (i2, c, alex, 'Interview about storm damage claims (synthetic)', CURRENT_DATE - 9, 'Fiona (synthetic)', 'call', ARRAY['storm damage', 'insurance claims'], 'completed',
     t2, 'uploaded_file', 'ready', 'Synthetic. Staff only.', 'synthetic', 'admin');

  items := jsonb_build_array(
    -- Sam
    jsonb_build_object('key', 's1', 'ent', sam, 'iv', i1, 'type', 'fact', 'topic', 'quotes', 'sens', 'public', 'team', 'confirmed', 'expert', 'confirmed',
      'text', 'A typical roof replacement takes two to three days if the weather cooperates.', 'excerpt', 'A typical house takes two to three days if the weather cooperates.'),
    jsonb_build_object('key', 's2', 'ent', sam, 'iv', i1, 'type', 'process', 'topic', 'quotes', 'sens', 'public', 'team', 'confirmed', 'expert', 'confirmed',
      'text', 'Get two written quotes and ask what each assumes about lumber and shingles; a quote that leaves out the underlayment is not cheaper.',
      'excerpt', 'Get two written quotes and ask what each one assumes about lumber and shingles.'),
    jsonb_build_object('key', 's3', 'ent', sam, 'iv', i1, 'type', 'statistic', 'topic', 'roof costs', 'sens', 'public', 'team', 'confirmed', 'expert', 'awaiting',
      'text', 'Material prices have moved about 12% this year, and roofing is where homeowners feel it first.',
      'excerpt', 'Material prices have moved about twelve percent this year, and roofing is where homeowners feel it first.'),
    jsonb_build_object('key', 's4', 'ent', sam, 'iv', i1, 'type', 'opinion', 'topic', 'ventilation', 'sens', 'ask_first', 'team', 'confirmed', 'expert', 'awaiting',
      'text', 'Ventilation, not the shingle warranty, decides how long a roof lasts.',
      'excerpt', 'Ventilation decides how long a roof lasts.'),
    jsonb_build_object('key', 's5', 'ent', sam, 'iv', i1, 'type', 'story', 'topic', 'experience', 'sens', 'public', 'team', 'proposed', 'expert', 'not_asked',
      'text', 'Sam bought the business in 2014, and the first big storm after that taught him more than the ten years before it.',
      'excerpt', 'bought the business from the owner in 2014. The first big storm after that taught me more than the ten years before it'),
    jsonb_build_object('key', 's6', 'ent', sam, 'iv', i1, 'type', 'statistic', 'topic', 'roof costs', 'sens', 'public', 'team', 'confirmed', 'expert', 'rejected',
      'reason', 'I do not like quoting a price range in print; it changes too much.',
      'text', 'A full roof replacement on an average New Hampshire home usually costs between $15,000 and $25,000.',
      'excerpt', 'a full replacement usually lands between fifteen and twenty-five thousand dollars.'),
    -- Alex
    jsonb_build_object('key', 'a1', 'ent', alex, 'iv', i2, 'type', 'process', 'topic', 'storm damage', 'sens', 'public', 'team', 'confirmed', 'expert', 'confirmed',
      'text', 'After a storm, stop the water first and talk about the repair second: a tarp on the roof before dark.',
      'excerpt', 'Our rule is to stop the water first and talk about the repair second.'),
    jsonb_build_object('key', 'a2', 'ent', alex, 'iv', i2, 'type', 'fact', 'topic', 'insurance claims', 'sens', 'public', 'team', 'confirmed', 'expert', 'confirmed',
      'text', 'Never sign over your insurance claim to a contractor.',
      'excerpt', 'never sign over your claim to a contractor.'),
    jsonb_build_object('key', 'a3', 'ent', alex, 'iv', i2, 'type', 'statistic', 'topic', 'insurance claims', 'sens', 'public', 'team', 'proposed', 'expert', 'not_asked',
      'text', 'A claim usually takes about three weeks from the first call to the first check.',
      'excerpt', 'about three weeks from the first call to the first check'),
    jsonb_build_object('key', 'a4', 'ent', alex, 'iv', i2, 'type', 'opinion', 'topic', 'insurance claims', 'sens', 'never', 'team', 'rejected', 'expert', 'not_asked',
      'reason', 'Alex does not name insurers, ever.',
      'text', 'Alex recommends a particular insurance company.',
      'excerpt', 'I am not going to say anything about an insurance company by name.')
  );

  FOR r IN SELECT x FROM jsonb_array_elements(items) x LOOP
    v_hash := public.ff_knowledge_hash(r.x ->> 'text');
    INSERT INTO public.expert_knowledge_items (client_id, entity_id, interview_id, statement, topic, item_type, source_excerpt, sensitivity,
        team_status, team_confirmed_at, expert_status, expert_asked_at, expert_confirmed_at, expert_confirmed_name, reject_reason, rejected_by, rejected_at,
        proposed_by_kind, statement_hash, data_source, record_key)
    VALUES (c, (r.x ->> 'ent')::uuid, (r.x ->> 'iv')::uuid, r.x ->> 'text', r.x ->> 'topic', r.x ->> 'type', r.x ->> 'excerpt', r.x ->> 'sens',
        r.x ->> 'team',
        CASE WHEN r.x ->> 'team' IN ('confirmed') THEN now() - interval '5 days' END,
        r.x ->> 'expert',
        CASE WHEN r.x ->> 'expert' IN ('awaiting', 'confirmed', 'rejected') THEN now() - interval '4 days' END,
        CASE WHEN r.x ->> 'expert' = 'confirmed' THEN now() - interval '3 days' END,
        CASE WHEN r.x ->> 'expert' = 'confirmed' THEN CASE WHEN (r.x ->> 'ent')::uuid = sam THEN 'Sam Sample' ELSE 'Alex Example' END END,
        r.x ->> 'reason',
        CASE WHEN r.x ->> 'reason' IS NULL THEN NULL WHEN r.x ->> 'team' = 'rejected' THEN 'team' ELSE 'expert' END,
        CASE WHEN r.x ->> 'reason' IS NULL THEN NULL ELSE now() - interval '3 days' END,
        'agent', v_hash, 'synthetic', 'zz-p11-seed-' || (r.x ->> 'key'));
  END LOOP;

  -- Sam's first pitch relies on one usable and one waiting statement.
  UPDATE public.expert_pitches p SET knowledge_item_ids = ARRAY(
      SELECT k.id FROM public.expert_knowledge_items k WHERE k.client_id = c AND k.record_key IN ('zz-p11-seed-s1', 'zz-p11-seed-s3') ORDER BY k.record_key)
   WHERE p.client_id = c AND p.entity_id = sam
     AND p.opportunity_id = '5eed0000-0000-4000-8000-000000000601';
END
$seed$;
