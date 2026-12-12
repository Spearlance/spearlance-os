-- Synthetic pitch demo for Demo Construction Co (Dev only). Safe to run again: it first removes the pitches and the
-- placement this script made, then recreates everything in its seeded state. It never touches either expert's
-- approvals link, setup code or password.
--
--   Sam Sample: two pitches awaiting approval (one due in 3 days, one overdue), one submitted, one published (with a
--               synthetic media feature).
--   Alex Example: one matched (being prepared), one approved, one declined by the expert.
--
-- Everything is marked synthetic in its outlet name. Approvals are recorded through the same engine the portal uses
-- (ff_pitch_apply), as the expert, with the expert's own name. Run with the owner role (the engine is not callable
-- through the API).

DO $seed$
DECLARE
  c   constant uuid := '00000000-0000-0000-0000-0000000000c2';
  alex constant uuid := '5eed0000-0000-4000-8000-0000000004e2';
  sam  constant uuid := '5eed0000-0000-4000-8000-0000000004e3';
  o1 constant uuid := '5eed0000-0000-4000-8000-000000000601';
  o2 constant uuid := '5eed0000-0000-4000-8000-000000000602';
  o3 constant uuid := '5eed0000-0000-4000-8000-000000000603';
  o4 constant uuid := '5eed0000-0000-4000-8000-000000000604';
  o5 constant uuid := '5eed0000-0000-4000-8000-000000000605';
  o6 constant uuid := '5eed0000-0000-4000-8000-000000000606';
  p uuid;
BEGIN
  -- No signed-in user: audit rows are labelled "system" (or "expert" where the engine acts as the expert).
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- Clean slate for what this script owns.
  DELETE FROM public.media_features WHERE client_id = c AND record_key LIKE 'pitch:%'
     AND pitch_id IN (SELECT id FROM public.expert_pitches WHERE client_id = c AND opportunity_id IN (o1, o2, o3, o4, o5, o6));
  DELETE FROM public.expert_pitches WHERE client_id = c AND opportunity_id IN (o1, o2, o3, o4, o5, o6);

  INSERT INTO public.authority_opportunities (id, client_id, opportunity_type, title, record_key, opportunity_stage, provider, provider_result_id,
      opportunity_kind, outlet, request_summary, request_detail, internal_notes, source_link, opportunity_deadline, data_source)
  VALUES
    (o1, c, 'media_feature', 'Rising material costs for homeowners (synthetic)', 'zz-p10-seed-1', 'qualified', 'featured', 'SYN-FEAT-1001', 'media_query',
     'NH Builders Review (synthetic)', 'A reporter wants a contractor''s view on how rising material costs change what a roof replacement costs.',
     E'Three questions:\n1. What has changed in material prices this year?\n2. How should a homeowner budget for a roof?\n3. What can they do to save without cutting corners?\n\nPlease keep the reply under 150 words.',
     'Synthetic. Staff only: this outlet pays nothing; good fit for the local-authority goal.', 'https://example.com/synthetic/nh-builders-review/query-1001', CURRENT_DATE + 3, 'synthetic'),
    (o2, c, 'media_feature', 'Winter roof safety tips (synthetic)', 'zz-p10-seed-2', 'qualified', 'featured', 'SYN-FEAT-1002', 'media_query',
     'Granite State Home Weekly (synthetic)', 'A home magazine is collecting short safety tips from local roofers for its winter issue.',
     'One question: what is the one thing every homeowner should do before the first heavy snow? Reply in about 100 words.',
     'Synthetic. The deadline has passed; keep it to show how an overdue request looks.', 'https://example.com/synthetic/granite-state-home-weekly/winter-tips', CURRENT_DATE - 2, 'synthetic'),
    (o3, c, 'media_feature', 'Guest on a podcast about running a trade business (synthetic)', 'zz-p10-seed-3', 'qualified', 'manual', NULL, 'podcast',
     'The Job Site Podcast (synthetic)', 'A podcast for tradespeople wants a guest to talk about training apprentices.',
     'About 30 minutes, recorded remotely. Topics: hiring, training and keeping apprentices.', 'Synthetic. Found by hand.', 'https://example.com/synthetic/job-site-podcast', NULL, 'synthetic'),
    (o4, c, 'media_feature', 'Guest article on storm preparation (synthetic)', 'zz-p10-seed-4', 'qualified', 'manual', NULL, 'byline',
     'Concord Contractor Journal (synthetic)', 'A trade journal is looking for a 600-word article on storm preparation for older homes.',
     'Practical advice for owners of homes built before 1980.', 'Synthetic.', NULL, CURRENT_DATE + 20, 'synthetic'),
    (o5, c, 'media_feature', 'Local business columns: the cost of winter repairs (synthetic)', 'zz-p10-seed-5', 'qualified', 'featured', 'SYN-FEAT-1005', 'media_query',
     'Seacoast Business Daily (synthetic)', 'A business paper wants a quote on why winter repairs cost more.',
     'One question about labor and materials in winter.', 'Synthetic. Published; used in the demo to show a finished placement.', 'https://example.com/synthetic/seacoast-business-daily/winter-repairs', NULL, 'synthetic'),
    (o6, c, 'media_feature', 'Panel on jobsite safety (synthetic)', 'zz-p10-seed-6', 'qualified', 'review_mining', NULL, 'speaking',
     'Safety Week Panel (synthetic)', 'A regional safety week is looking for a panelist on jobsite safety for small crews.',
     'Half a day, in person, in Manchester NH.', 'Synthetic.', NULL, NULL, 'synthetic')
  ON CONFLICT (client_id, record_key) DO UPDATE SET
    opportunity_stage = 'qualified', provider = EXCLUDED.provider, provider_result_id = EXCLUDED.provider_result_id,
    opportunity_kind = EXCLUDED.opportunity_kind, outlet = EXCLUDED.outlet, request_summary = EXCLUDED.request_summary,
    request_detail = EXCLUDED.request_detail, internal_notes = EXCLUDED.internal_notes, source_link = EXCLUDED.source_link,
    opportunity_deadline = EXCLUDED.opportunity_deadline, title = EXCLUDED.title;

  -- Sam: awaiting approval, due in 3 days
  INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id, match_score, match_rationale, data_source, record_key)
  VALUES (c, o1, sam, 92, 'You have replaced hundreds of roofs and talk to homeowners about budgets every week.', 'agent', 'pitch:' || o1 || ':' || sam) RETURNING id INTO p;
  PERFORM public.ff_pitch_apply(c, p, 'save_draft', 'agent', jsonb_build_object('draft_text',
    E'Material prices have moved about 12% this year, and roofing is where homeowners feel it first. My advice is to budget for the roof and a 10% cushion, get two written quotes, and ask what the quote assumes about lumber and shingles. A cheaper quote that leaves out the underlayment is not cheaper.'));
  PERFORM public.ff_pitch_apply(c, p, 'request_approval', 'agent');

  -- Sam: awaiting approval, overdue
  INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id, match_score, match_rationale, data_source, record_key)
  VALUES (c, o2, sam, 80, 'Ice dams and snow load are the first things you explain to a new customer.', 'agent', 'pitch:' || o2 || ':' || sam) RETURNING id INTO p;
  PERFORM public.ff_pitch_apply(c, p, 'save_draft', 'agent', jsonb_build_object('draft_text',
    E'Before the first heavy snow, clear your gutters and look at your attic. If the attic is warm, the snow on your roof melts from underneath and refreezes at the edge. That is how ice dams start, and it is cheaper to fix the insulation than the ceiling.'));
  PERFORM public.ff_pitch_apply(c, p, 'request_approval', 'agent');

  -- Sam: submitted
  INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id, match_score, match_rationale, data_source, record_key)
  VALUES (c, o4, sam, 74, 'You have written about storm damage for your own customers.', 'agent', 'pitch:' || o4 || ':' || sam) RETURNING id INTO p;
  PERFORM public.ff_pitch_apply(c, p, 'save_draft', 'agent', jsonb_build_object('draft_text',
    E'Homes built before 1980 often have no roof deck ventilation and thin sheathing. Before storm season, check the flashing at every chimney and vent, and replace any shingle that has lifted at the edges.'));
  PERFORM public.ff_pitch_apply(c, p, 'request_approval', 'agent');
  PERFORM public.ff_pitch_apply(c, p, 'approve_expert', 'expert', jsonb_build_object('typed_name', 'Sam Sample',
    'shown_text', (SELECT draft_text FROM public.expert_pitches WHERE id = p)));
  PERFORM public.ff_pitch_apply(c, p, 'submit', 'agent', '{"submission_channel":"email","provider_submission_id":"SYN-SUB-4001"}');

  -- Sam: published
  INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id, match_score, match_rationale, data_source, record_key)
  VALUES (c, o5, sam, 88, 'You price winter jobs every year and can explain why they cost more.', 'agent', 'pitch:' || o5 || ':' || sam) RETURNING id INTO p;
  PERFORM public.ff_pitch_apply(c, p, 'save_draft', 'agent', jsonb_build_object('draft_text',
    E'Winter repairs cost more because crews work slower in the cold, materials need to be kept warm and the days are short. Expect to pay 15 to 20 percent more than in summer, and plan non-urgent work for spring.'));
  PERFORM public.ff_pitch_apply(c, p, 'request_approval', 'agent');
  PERFORM public.ff_pitch_apply(c, p, 'approve_expert', 'expert', jsonb_build_object('typed_name', 'Sam Sample',
    'shown_text', (SELECT draft_text FROM public.expert_pitches WHERE id = p)));
  PERFORM public.ff_pitch_apply(c, p, 'submit', 'agent', '{"submission_channel":"featured","provider_submission_id":"SYN-SUB-5001"}');
  PERFORM public.ff_pitch_apply(c, p, 'outcome', 'agent', '{"outcome":"selected"}');
  PERFORM public.ff_pitch_apply(c, p, 'outcome', 'agent', '{"outcome":"published","placement_url":"https://example.com/synthetic/seacoast-business-daily/winter-repairs-story","coverage_type":"expert_quote"}');

  -- Alex: matched (being prepared)
  INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id, match_score, match_rationale, data_source, record_key)
  VALUES (c, o1, alex, 70, 'You run the crew that does the work you would be quoted on.', 'agent', 'pitch:' || o1 || ':' || alex);

  -- Alex: approved (waiting to be submitted)
  INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id, match_score, match_rationale, data_source, record_key)
  VALUES (c, o3, alex, 85, 'You train apprentices on every job.', 'agent', 'pitch:' || o3 || ':' || alex) RETURNING id INTO p;
  PERFORM public.ff_pitch_apply(c, p, 'save_draft', 'agent', jsonb_build_object('draft_text',
    E'I started training apprentices because I could not hire experienced roofers. The first month is all ladder safety and tool care. After that I pair each apprentice with one crew lead and one job, and I do not move them until they can explain what they did and why.'));
  PERFORM public.ff_pitch_apply(c, p, 'request_approval', 'agent');
  PERFORM public.ff_pitch_apply(c, p, 'approve_expert', 'expert', jsonb_build_object('typed_name', 'Alex Example',
    'shown_text', (SELECT draft_text FROM public.expert_pitches WHERE id = p)));

  -- Alex: declined by the expert
  INSERT INTO public.expert_pitches (client_id, opportunity_id, entity_id, match_score, match_rationale, data_source, record_key)
  VALUES (c, o6, alex, 55, 'You hold the safety certifications the panel asks for.', 'agent', 'pitch:' || o6 || ':' || alex) RETURNING id INTO p;
  PERFORM public.ff_pitch_apply(c, p, 'save_draft', 'agent', jsonb_build_object('draft_text', 'I would join the panel and talk about toolbox talks for small crews.'));
  PERFORM public.ff_pitch_apply(c, p, 'request_approval', 'agent');
  PERFORM public.ff_pitch_apply(c, p, 'decline_expert', 'expert', '{"reason":"I am away that week."}');
END
$seed$;
