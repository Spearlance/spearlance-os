-- Phase 6 synthetic seed for Dev ONLY (project zlljsdaxsggkasvympku).
-- AI Visibility demo data for Demo Construction Co
-- (00000000-0000-0000-0000-0000000000c2), a made-up client in Concord NH.
-- Every question, answer summary, brand, URL (.invalid), count and cost below
-- is invented by this script. Nothing here came from an AI platform or a data
-- provider, and nothing was sent to one. No money was spent.
-- Four months (2026-08 to 2026-11), four platforms (chatgpt, google_ai,
-- perplexity, gemini), six tracked questions, the three competitors from the
-- Phase 4 seed. The client's mention rate is made to rise over the months so
-- the trend has a shape; the figures are arbitrary, not a claim about anyone.
-- Safe to re-run: fixed keys and ON CONFLICT DO NOTHING (rows already present
-- are left alone). Never run against production.
-- The seed writes rows directly, as the database owner, and skips the typed
-- functions (they need a signed-in caller). The rows satisfy the same checks.

BEGIN;

DO $$ BEGIN
  IF (SELECT count(*) FROM public.fulfillment_modules) <> 7
     OR NOT EXISTS (SELECT 1 FROM public.clients WHERE id = '00000000-0000-0000-0000-0000000000c2' AND name = 'Demo Construction Co')
     OR to_regclass('public.ai_query_observations') IS NULL THEN
    RAISE EXCEPTION 'This does not look like the Dev database with migration 20261212110000. Nothing was written.';
  END IF;
END $$;

-- ---- Module switch (ai_visibility is already available in the catalogue) ---
INSERT INTO public.client_fulfillment_modules (client_id, module_key, state, notes) VALUES
  ('00000000-0000-0000-0000-0000000000c2', 'ai_visibility', 'active', 'Switched on by the Phase 6 synthetic seed.')
ON CONFLICT (client_id, module_key) DO UPDATE SET state = 'active'
  WHERE public.client_fulfillment_modules.state <> 'active';

-- ---- Prompt set and tracked questions -----------------------------------------
INSERT INTO public.ai_prompt_sets (id, client_id, record_key, name, prompt_set_version, description, locale, target_market, status,
  data_source, first_discovered_on, verification_status) VALUES
  ('5eed0000-0000-4000-8000-000000000a01', '00000000-0000-0000-0000-0000000000c2', 'seed-ai-set-core', 'Core buyer questions (synthetic)', '1',
   'Six questions a homeowner in Concord NH might ask an AI assistant.', 'en-US', 'Concord, NH', 'active', 'synthetic', '2026-08-01', 'needs_review')
ON CONFLICT DO NOTHING;

INSERT INTO public.ai_tracked_questions (id, client_id, record_key, prompt_text, locale, target_market, prompt_set_id, buyer_question_id,
  status, data_source, first_discovered_on, verification_status)
SELECT v.id::uuid, '00000000-0000-0000-0000-0000000000c2', v.rk, v.txt, 'en-US', 'Concord, NH',
       '5eed0000-0000-4000-8000-000000000a01',
       (SELECT b.id FROM public.buyer_questions b WHERE b.id = v.bq::uuid AND b.client_id = '00000000-0000-0000-0000-0000000000c2'),
       'active', 'synthetic', '2026-08-01', 'needs_review'
FROM (VALUES
  ('5eed0000-0000-4000-8000-000000000a11', 'seed-ai-q-1', 'Who are the best roofing contractors in Concord NH?',           '5eed0000-0000-4000-8000-0000000000d7'),
  ('5eed0000-0000-4000-8000-000000000a12', 'seed-ai-q-2', 'How much does a roof replacement cost in Concord NH?',          '5eed0000-0000-4000-8000-0000000000da'),
  ('5eed0000-0000-4000-8000-000000000a13', 'seed-ai-q-3', 'How do I know if my roof needs to be replaced?',                '5eed0000-0000-4000-8000-0000000000d1'),
  ('5eed0000-0000-4000-8000-000000000a14', 'seed-ai-q-4', 'Is a metal roof better than shingles?',                         '5eed0000-0000-4000-8000-0000000000d5'),
  ('5eed0000-0000-4000-8000-000000000a15', 'seed-ai-q-5', 'Is my kitchen layout worth changing or should I just replace cabinets?', '5eed0000-0000-4000-8000-0000000000d3'),
  ('5eed0000-0000-4000-8000-000000000a16', 'seed-ai-q-6', 'What should I ask a contractor before hiring them?',          '5eed0000-0000-4000-8000-0000000000d8')
) AS v (id, rk, txt, bq)
ON CONFLICT DO NOTHING;

-- ---- Runs: one per month, with units and a zero cost (nothing was spent) ----------
INSERT INTO public.ai_visibility_runs (id, client_id, run_key, source, unit_type, unit_count, cost_amount, cost_currency, run_status, started_at, finished_at, notes)
SELECT ('5eed0000-0000-4000-8000-000000000b0' || m)::uuid, '00000000-0000-0000-0000-0000000000c2', 'seed-ai-run-2026-0' || (7 + m),
       'seed-synthetic', 'query', 24, 0, 'USD', 'recorded',
       (DATE '2026-07-01' + make_interval(months => m) + interval '14 days'), (DATE '2026-07-01' + make_interval(months => m) + interval '14 days 1 hour'),
       'Synthetic. No platform was asked and no cost was incurred.'
FROM generate_series(1, 4) AS m
ON CONFLICT DO NOTHING;

-- ---- Observations, mentions and citations -------------------------------------------
DO $$
DECLARE
  c constant uuid := '00000000-0000-0000-0000-0000000000c2';
  v_q record; v_p record; m integer;
  v_month date; v_date date; v_key text; v_obs uuid; v_h bigint; v_run uuid;
  v_p_mention integer; v_mention boolean; v_status text; v_pos integer; v_rec boolean; v_prom text; v_sent text;
  v_cit integer; v_n integer; v_client_cit integer; v_total integer; v_rows integer;
  v_pages text[] := ARRAY['5eed0000-0000-4000-8000-0000000000a2', '5eed0000-0000-4000-8000-0000000000a5', '5eed0000-0000-4000-8000-0000000000a6',
                          '5eed0000-0000-4000-8000-0000000000a3', '5eed0000-0000-4000-8000-0000000000a7'];
  v_page uuid; v_url text; v_comp uuid; v_k integer;
  v_comps uuid[] := ARRAY['5eed0000-0000-4000-8000-0000000004b1', '5eed0000-0000-4000-8000-0000000004b2', '5eed0000-0000-4000-8000-0000000004b3']::uuid[];
  v_comp_names text[] := ARRAY['Granite Peak Roofing', 'Capital City Remodel', 'HomeFix Directory'];
  v_comp_domains text[] := ARRAY['granite-peak-roofing.invalid', 'capital-city-remodel.invalid', 'homefix-directory.invalid'];
  v_comp_pct integer[] := ARRAY[55, 35, 28];
  v_others text[] := ARRAY['forum.invalid', 'reviews-hub.invalid', 'diy-answers.invalid', 'local-news.invalid'];
  v_pos_next integer;
BEGIN
  FOR m IN 1..4 LOOP
    v_month := DATE '2026-07-01' + make_interval(months => m);
    v_run := ('5eed0000-0000-4000-8000-000000000b0' || m)::uuid;
    -- Rising share of answers that name the client: 22, 34, 46, 58 percent.
    v_p_mention := 10 + 12 * m;
    FOR v_q IN SELECT id, prompt_text, record_key FROM public.ai_tracked_questions WHERE client_id = c AND record_key LIKE 'seed-ai-q-%' ORDER BY record_key LOOP
      FOR v_p IN SELECT id, platform_key FROM public.ai_platforms WHERE platform_key IN ('chatgpt', 'google_ai', 'perplexity', 'gemini') AND model_key = 'default' ORDER BY platform_key LOOP
        v_key := 'seed-ai-obs-' || v_q.record_key || '-' || v_p.platform_key || '-' || to_char(v_month, 'YYYYMM');
        v_h := abs(hashtextextended(v_key, 11));
        v_date := v_month + ((v_h % 24) + 2)::integer;
        v_status := CASE WHEN v_h % 37 = 0 THEN 'failed' WHEN v_h % 53 = 0 THEN 'empty' ELSE 'ok' END;
        v_mention := v_status = 'ok' AND (abs(hashtextextended(v_key, 13)) % 100) < v_p_mention + CASE v_p.platform_key WHEN 'perplexity' THEN 8 WHEN 'gemini' THEN -6 ELSE 0 END;
        v_pos := CASE WHEN v_mention THEN 1 + (abs(hashtextextended(v_key, 17)) % 3)::integer END;
        v_rec := v_mention AND v_pos = 1 AND (abs(hashtextextended(v_key, 19)) % 3) = 0;
        v_prom := CASE WHEN v_status <> 'ok' THEN NULL WHEN NOT v_mention THEN 'absent' WHEN v_pos = 1 THEN 'primary' WHEN v_pos = 2 THEN 'listed' ELSE 'passing' END;
        v_sent := CASE WHEN NOT v_mention THEN NULL WHEN (abs(hashtextextended(v_key, 23)) % 10) < 6 THEN 'positive' ELSE 'neutral' END;
        v_obs := gen_random_uuid();

        -- Citations first (in memory), so the observation row carries its final counts.
        CREATE TEMP TABLE IF NOT EXISTS seed_cit (url text, dom text, ttl text, client boolean, page uuid, comp uuid) ON COMMIT DROP;
        TRUNCATE seed_cit;
        IF v_status = 'ok' THEN
          v_cit := 2 + (abs(hashtextextended(v_key, 29)) % 3)::integer;
          -- The client's own page is cited more often as the months pass.
          IF (abs(hashtextextended(v_key, 31)) % 100) < (v_p_mention + 8) THEN
            v_page := v_pages[1 + (abs(hashtextextended(v_key, 37)) % 5)::integer]::uuid;
            SELECT w.url INTO v_url FROM public.website_pages w WHERE w.id = v_page AND w.client_id = c;
            IF v_url IS NOT NULL THEN
              INSERT INTO seed_cit VALUES (v_url, 'demo-construction.invalid', 'Demo Construction Co (synthetic page)', true, v_page, NULL);
            END IF;
          END IF;
          FOR v_k IN 1..3 LOOP
            IF (abs(hashtextextended(v_key, 40 + v_k)) % 100) < v_comp_pct[v_k] / 2 THEN
              INSERT INTO seed_cit VALUES ('https://' || v_comp_domains[v_k] || '/guide-' || (1 + (abs(hashtextextended(v_key, 50 + v_k)) % 4)),
                v_comp_domains[v_k], v_comp_names[v_k] || ' (synthetic page)', false, NULL, v_comps[v_k]);
            END IF;
          END LOOP;
          WHILE (SELECT count(*) FROM seed_cit) < LEAST(v_cit, 4) LOOP
            v_k := 1 + (abs(hashtextextended(v_key || (SELECT count(*) FROM seed_cit), 61)) % 4)::integer;
            INSERT INTO seed_cit VALUES ('https://' || v_others[v_k] || '/thread-' || (1 + (abs(hashtextextended(v_key, 70 + v_k)) % 9)),
              v_others[v_k], 'Other source (synthetic)', false, NULL, NULL)
            ON CONFLICT DO NOTHING;
            EXIT WHEN (SELECT count(*) FROM seed_cit) >= 4;
          END LOOP;
        END IF;
        -- Keep the table's rows unique by URL.
        DELETE FROM seed_cit a USING seed_cit b WHERE a.ctid > b.ctid AND a.url = b.url;
        SELECT count(*) FILTER (WHERE client), count(*) INTO v_client_cit, v_total FROM seed_cit;

        INSERT INTO public.ai_query_observations (id, client_id, record_key, tracked_question_id, platform_id, run_id, ai_platform, ai_model,
          ai_prompt, target_market, locale, snapshot_date, observed_at, response_status, ai_response, ai_named_brands, client_mention,
          cited_in_answer, client_recommended, client_citation_count, total_citation_count, brand_position, prominence, sentiment,
          data_source, first_discovered_on, verification_status)
        VALUES (v_obs, c, v_key, v_q.id, v_p.id, v_run, v_p.platform_key, 'default', v_q.prompt_text, 'Concord, NH', 'en-US', v_date,
          v_date + time '10:00' + make_interval(mins => (v_h % 300)::integer), v_status,
          CASE WHEN v_status = 'ok' THEN 'Synthetic summary of an answer to: ' || v_q.prompt_text ||
            CASE WHEN v_mention THEN ' It names Demo Construction Co' || CASE WHEN v_rec THEN ' as a recommended option.' ELSE '.' END ELSE ' It does not name Demo Construction Co.' END END,
          NULL, v_mention, v_client_cit > 0, v_rec, v_client_cit, v_total, v_pos, v_prom, v_sent, 'synthetic', v_date, 'needs_review')
        ON CONFLICT (client_id, record_key) DO NOTHING;
        GET DIAGNOSTICS v_rows = ROW_COUNT;

        IF v_rows = 1 AND v_status = 'ok' THEN
          v_pos_next := 1;
          IF v_mention THEN
            INSERT INTO public.ai_brand_mentions (client_id, observation_id, record_key, mentioned_name, client_mention, mention_position,
              is_recommendation, sentiment, data_source, first_discovered_on, verification_status)
            VALUES (c, v_obs, v_key || '#m#client', 'Demo Construction Co', true, v_pos, v_rec, v_sent, 'synthetic', v_date, 'needs_review');
          END IF;
          FOR v_k IN 1..3 LOOP
            IF (abs(hashtextextended(v_key, 80 + v_k)) % 100) < v_comp_pct[v_k] THEN
              INSERT INTO public.ai_brand_mentions (client_id, observation_id, record_key, mentioned_name, client_mention, competitor_id,
                mention_position, is_recommendation, sentiment, data_source, first_discovered_on, verification_status)
              VALUES (c, v_obs, v_key || '#m#comp' || v_k, v_comp_names[v_k], false, v_comps[v_k],
                LEAST(50, 1 + (abs(hashtextextended(v_key, 90 + v_k)) % 4)::integer), (abs(hashtextextended(v_key, 95 + v_k)) % 5) = 0,
                'neutral', 'synthetic', v_date, 'needs_review');
            END IF;
          END LOOP;
          IF (abs(hashtextextended(v_key, 99)) % 100) < 20 THEN
            INSERT INTO public.ai_brand_mentions (client_id, observation_id, record_key, mentioned_name, client_mention, mention_position,
              data_source, first_discovered_on, verification_status)
            VALUES (c, v_obs, v_key || '#m#other', 'Generic Home Pros', false, 4, 'synthetic', v_date, 'needs_review');
          END IF;
          v_n := 0;
          FOR v_url, v_comp, v_page IN SELECT url, comp, page FROM seed_cit ORDER BY client DESC, url LOOP
            v_n := v_n + 1;
            INSERT INTO public.ai_citations (client_id, observation_id, record_key, cited_url, cited_domain, cited_title, citation_position,
              client_citation, page_id, competitor_id, data_source, first_discovered_on, verification_status)
            SELECT c, v_obs, v_key || '#c#' || v_n, s.url, s.dom, s.ttl, v_n, s.client, s.page, s.comp, 'synthetic', v_date, 'needs_review'
              FROM seed_cit s WHERE s.url = v_url;
          END LOOP;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END $$;

-- ---- Monthly reports, computed from the rows above (the app does the same) ------------
INSERT INTO public.ai_visibility_reports (client_id, record_key, reporting_month, ai_platform, prompt_set_version, measurement_scope,
  prompts_tested, valid_responses, failed_responses, brand_mentions, explicit_recommendations, website_citations, total_citations,
  mention_rate, citation_share, average_position, competitor_shares, report_status, computed_at, data_source, first_discovered_on, verification_status)
SELECT c.id, 'ai-report:' || to_char(m.month, 'YYYY-MM') || ':all', m.month, 'all', '1', 'Synthetic: 6 questions on 4 platforms, one check each per month.',
       (f ->> 'prompts_tested')::integer, (f ->> 'valid_responses')::integer, (f ->> 'failed_responses')::integer, (f ->> 'brand_mentions')::integer,
       (f ->> 'explicit_recommendations')::integer, (f ->> 'website_citations')::integer, (f ->> 'total_citations')::integer,
       (f ->> 'mention_rate')::numeric, (f ->> 'citation_share')::numeric, (f ->> 'average_position')::numeric,
       public.ff_ai_entity_shares(c.id, m.month, (m.month + interval '1 month' - interval '1 day')::date, 'all'),
       m.status, now(), 'synthetic', m.month, 'needs_review'
  FROM (SELECT '00000000-0000-0000-0000-0000000000c2'::uuid AS id) c
  CROSS JOIN (VALUES (DATE '2026-08-01', 'final'), (DATE '2026-09-01', 'reviewed'), (DATE '2026-10-01', 'draft'), (DATE '2026-11-01', 'draft')) AS m (month, status)
  CROSS JOIN LATERAL (SELECT public.ff_ai_figures(c.id, m.month, (m.month + interval '1 month' - interval '1 day')::date, 'all') AS f) x
ON CONFLICT DO NOTHING;

COMMIT;
