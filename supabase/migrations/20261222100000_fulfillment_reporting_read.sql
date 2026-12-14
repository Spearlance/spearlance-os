-- Reporting read for the agent and for people using the Fulfillment service.
--
-- The Reporting page (leads funnel, Search Console, Google Ads, metrics such as
-- website calls) lives in the `reporting` schema, which the app-wide read
-- (ff_app_areas) does not reach. This adds ONE read: a summary of a client's
-- reporting numbers for a date range. No new tables. Nothing here writes.
--
-- What keeps it bounded:
--   * One client per call, and only a client the caller may access
--     (can_access_fulfillment), the same check as every other Fulfillment read.
--   * Counts and totals only. No lead names, emails, phone numbers or messages.
--   * Lead counts come from reporting.v_lead_funnel, the same view the Reporting
--     page uses, so the agent and the page give the same numbers.

CREATE OR REPLACE FUNCTION public.fulfillment_get_reporting_summary(
  _client_id uuid, _from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $fn$
DECLARE
  v_to date := COALESCE(_to, (now() AT TIME ZONE 'utc')::date);
  v_from date := COALESCE(_from, COALESCE(_to, (now() AT TIME ZONE 'utc')::date) - 30);
  v_leads jsonb; v_gsc jsonb; v_ads jsonb; v_metrics jsonb; v_accounts jsonb;
BEGIN
  IF public.fulfillment_caller_kind() IS NULL OR _client_id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;
  IF v_from > v_to THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'The first day is after the last day.');
  END IF;
  IF v_to - v_from > 400 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Ask for at most 400 days at a time.');
  END IF;

  -- Leads: the Reporting page's funnel view. Spam is counted apart and is in no other number.
  SELECT jsonb_build_object(
      'total', COALESCE(sum(f.total_count), 0),
      'new', COALESCE(sum(f.new_count), 0),
      'mql', COALESCE(sum(f.mql_count), 0),
      'sql', COALESCE(sum(f.sql_count), 0),
      'sales', COALESCE(sum(f.sale_count), 0),
      'sales_value', COALESCE(sum(f.sale_value), 0),
      'disqualified', COALESCE(sum(f.disqualified_count), 0),
      'reached_mql', COALESCE(sum(f.reached_mql_count), 0),
      'reached_sql', COALESCE(sum(f.reached_sql_count), 0),
      'spam_excluded', COALESCE(sum(f.spam_count), 0),
      'by_channel', COALESCE((SELECT jsonb_agg(c ORDER BY (c ->> 'total')::numeric DESC) FROM (
          SELECT jsonb_build_object('channel', COALESCE(g.channel, 'not set'), 'total', sum(g.total_count), 'sql', sum(g.reached_sql_count), 'sales', sum(g.sale_count)) AS c
            FROM reporting.v_lead_funnel g
           WHERE g.client_id = _client_id AND g.lead_date BETWEEN v_from AND v_to
           GROUP BY g.channel HAVING sum(g.total_count) > 0) s), '[]'::jsonb),
      'by_source', COALESCE((SELECT jsonb_agg(c ORDER BY (c ->> 'total')::numeric DESC) FROM (
          SELECT jsonb_build_object('source', g.source, 'total', sum(g.total_count)) AS c
            FROM reporting.v_lead_funnel g
           WHERE g.client_id = _client_id AND g.lead_date BETWEEN v_from AND v_to
           GROUP BY g.source HAVING sum(g.total_count) > 0) s), '[]'::jsonb))
    INTO v_leads
    FROM reporting.v_lead_funnel f
   WHERE f.client_id = _client_id AND f.lead_date BETWEEN v_from AND v_to;

  -- Search Console (through Windsor). Null when no day in the range has data.
  SELECT CASE WHEN count(*) = 0 THEN NULL ELSE jsonb_build_object(
      'days_with_data', count(DISTINCT d.metric_date), 'latest_day', max(d.metric_date),
      'clicks', sum(d.clicks), 'impressions', sum(d.impressions),
      'ctr', CASE WHEN sum(d.impressions) > 0 THEN round((sum(d.clicks)::numeric / sum(d.impressions)), 4) END,
      'average_position', CASE WHEN sum(d.impressions) > 0 THEN round((sum(d.position * d.impressions) / sum(d.impressions))::numeric, 1) END,
      'top_queries', COALESCE((SELECT jsonb_agg(t.j ORDER BY t.clicks DESC, t.impressions DESC) FROM (
          SELECT sum(q.clicks) AS clicks, sum(q.impressions) AS impressions,
                 jsonb_build_object('query', q.query, 'clicks', sum(q.clicks), 'impressions', sum(q.impressions),
                   'average_position', CASE WHEN sum(q.impressions) > 0 THEN round((sum(q.position * q.impressions) / sum(q.impressions))::numeric, 1) END) AS j
            FROM reporting.gsc_queries_daily q
           WHERE q.client_id = _client_id AND q.metric_date BETWEEN v_from AND v_to
           GROUP BY q.query ORDER BY 1 DESC, 2 DESC LIMIT 15) t), '[]'::jsonb),
      'top_pages', COALESCE((SELECT jsonb_agg(t.j ORDER BY t.clicks DESC, t.impressions DESC) FROM (
          SELECT sum(p.clicks) AS clicks, sum(p.impressions) AS impressions,
                 jsonb_build_object('page', p.page, 'clicks', sum(p.clicks), 'impressions', sum(p.impressions)) AS j
            FROM reporting.gsc_pages_daily p
           WHERE p.client_id = _client_id AND p.metric_date BETWEEN v_from AND v_to
           GROUP BY p.page ORDER BY 1 DESC, 2 DESC LIMIT 10) t), '[]'::jsonb)) END
    INTO v_gsc
    FROM reporting.gsc_daily d
   WHERE d.client_id = _client_id AND d.metric_date BETWEEN v_from AND v_to;

  -- Google Ads (through Windsor). Null when no day in the range has data.
  SELECT CASE WHEN count(*) = 0 THEN NULL ELSE jsonb_build_object(
      'days_with_data', count(DISTINCT a.metric_date), 'latest_day', max(a.metric_date),
      'spend', round(sum(a.spend)::numeric, 2), 'clicks', sum(a.clicks), 'impressions', sum(a.impressions),
      'conversions', round(sum(a.conversions)::numeric, 1),
      'cost_per_conversion', CASE WHEN sum(a.conversions) > 0 THEN round((sum(a.spend) / sum(a.conversions))::numeric, 2) END,
      'cost_per_click', CASE WHEN sum(a.clicks) > 0 THEN round((sum(a.spend) / sum(a.clicks))::numeric, 2) END,
      'campaigns', COALESCE((SELECT jsonb_agg(t.j ORDER BY t.spend DESC) FROM (
          SELECT sum(c.spend) AS spend,
                 jsonb_build_object('campaign', c.campaign, 'spend', round(sum(c.spend)::numeric, 2), 'clicks', sum(c.clicks),
                   'conversions', round(sum(c.conversions)::numeric, 1)) AS j
            FROM reporting.google_ads_campaigns_daily c
           WHERE c.client_id = _client_id AND c.metric_date BETWEEN v_from AND v_to
           GROUP BY c.campaign ORDER BY 1 DESC LIMIT 15) t), '[]'::jsonb)) END
    INTO v_ads
    FROM reporting.google_ads_daily a
   WHERE a.client_id = _client_id AND a.metric_date BETWEEN v_from AND v_to;

  -- Metrics entered or synced on the Reporting page (website calls, Google Ads calls and so on).
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'metric', m.metric, 'label', COALESCE(d.label, m.metric), 'family', d.family, 'unit', d.unit,
      'total', m.total, 'days_with_data', m.days, 'latest_day', m.latest) ORDER BY d.display_order NULLS LAST, m.metric), '[]'::jsonb)
    INTO v_metrics
    FROM (SELECT x.metric, sum(x.value) AS total, count(DISTINCT x.metric_date) AS days, max(x.metric_date) AS latest
            FROM reporting.metrics_daily x
           WHERE x.client_id = _client_id AND x.metric_date BETWEEN v_from AND v_to
           GROUP BY x.metric) m
    LEFT JOIN reporting.metric_definitions d ON d.metric = m.metric;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('connector', c.connector, 'label', c.label, 'is_active', c.is_active, 'last_synced_at', c.last_synced_at) ORDER BY c.connector), '[]'::jsonb)
    INTO v_accounts
    FROM reporting.connector_accounts c WHERE c.client_id = _client_id;

  RETURN jsonb_build_object(
    'client_id', _client_id, 'from', v_from, 'to', v_to,
    'leads', v_leads, 'search_console', v_gsc, 'google_ads', v_ads, 'metrics', v_metrics,
    'connected_accounts', v_accounts,
    'note', 'These are the numbers on the client''s Reporting page. Leads are counted by the day they arrived and include every channel (website forms, phone calls, Google Ads, Facebook Ads and others); spam is left out. search_console or google_ads is null when nothing is synced for the range: check connected_accounts to tell "not connected" from "no activity". metrics holds only what has been entered or synced, so an absent metric means "not recorded here", not zero.');
END $fn$;

REVOKE ALL ON FUNCTION public.fulfillment_get_reporting_summary(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_get_reporting_summary(uuid, date, date) TO authenticated;
