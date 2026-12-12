-- App-wide read for the agent and for people using the Fulfillment service.
--
-- Until now the service read only Fulfillment records. This adds a READ of the
-- rest of a client's work in SpearlanceOS (tasks, blog, tickets, site comments,
-- leads, meetings, brand, social, reports, builds and so on) through two typed
-- functions. No new tables. Nothing here writes.
--
-- What keeps it bounded:
--   * Only the areas named in ff_app_areas() are reachable. Accounts, roles,
--     billing, keys, invitations, audit logs and tool credentials are not in it.
--   * Every read is for ONE client the caller may access (can_access_fulfillment),
--     except the published knowledge base, which is not client data.
--   * Field names that look like credentials, tokens, embeddings, network
--     identifiers or costs are removed from every row (ff_app_trim).
--   * Table and column names come only from the registry constant, never from the
--     caller; caller values are passed as query parameters.

CREATE OR REPLACE FUNCTION public.ff_app_areas() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = 'public' AS $fn$
  SELECT '{
 "tasks": {
  "t": "tasks",
  "label": "Tasks",
  "about": "The client''s task board in SpearlanceOS.",
  "ord": "created_at",
  "n": 0,
  "brief": [
   "id",
   "title",
   "status",
   "priority",
   "due_date",
   "assignee_user_id",
   "parent_task_id",
   "column_id",
   "qa_state",
   "external_source",
   "external_ref",
   "created_at",
   "updated_at",
   "completed_at"
  ]
 },
 "task_comments": {
  "t": "task_comments",
  "label": "Task comments",
  "about": "Comments on a task. Pass parent_id (a task id) to read one task''s thread.",
  "ord": "created_at",
  "n": 1,
  "pt": "tasks",
  "fk": "task_id"
 },
 "blog_posts": {
  "t": "blog_posts",
  "label": "Blog posts",
  "about": "Blog Writer articles: drafts, scheduled and published.",
  "ord": "created_at",
  "n": 2,
  "brief": [
   "id",
   "title",
   "slug",
   "status",
   "focus_keyword",
   "topic_category",
   "meta_description",
   "excerpt",
   "seo_score",
   "readability_score",
   "scheduled_for",
   "scheduled_publish_date",
   "published_at",
   "duda_publish_url",
   "rejection_reason",
   "revision_count",
   "topic_id",
   "created_at",
   "updated_at"
  ]
 },
 "blog_topics": {
  "t": "blog_topics",
  "label": "Blog topics",
  "about": "Planned and suggested blog topics.",
  "ord": "created_at",
  "n": 3
 },
 "blog_strategy": {
  "t": "blog_content_strategy",
  "label": "Blog schedule",
  "about": "Posting frequency, days and content mix per month.",
  "ord": "created_at",
  "n": 4
 },
 "blog_preferences": {
  "t": "blog_ai_preferences",
  "label": "Blog writing preferences",
  "about": "Topics to avoid and custom writing instructions for this client''s blogs.",
  "ord": "created_at",
  "n": 5
 },
 "tickets": {
  "t": "tickets",
  "label": "Support tickets",
  "about": "Client support tickets.",
  "ord": "created_at",
  "n": 6
 },
 "ticket_messages": {
  "t": "ticket_messages",
  "label": "Ticket messages",
  "about": "Messages on a ticket, including internal notes. Pass parent_id (a ticket id).",
  "ord": "created_at",
  "n": 7,
  "pt": "tickets",
  "fk": "ticket_id"
 },
 "site_comments": {
  "t": "duda_conversations",
  "label": "Site comments",
  "about": "Comment threads left on the client''s Duda site.",
  "ord": "created_at",
  "n": 8
 },
 "site_comment_messages": {
  "t": "duda_conversation_comments",
  "label": "Site comment messages",
  "about": "Messages in a site comment thread. Pass parent_id (a site_comments id).",
  "ord": "created_at",
  "n": 9,
  "pt": "duda_conversations",
  "fk": "conversation_id"
 },
 "form_submissions": {
  "t": "website_form_submissions",
  "label": "Website form submissions",
  "about": "Submissions from the client''s website forms. Contains the submitter''s own contact details.",
  "ord": "created_at",
  "n": 10,
  "brief": [
   "id",
   "site_id",
   "form_name",
   "submitted_at",
   "page_url",
   "status",
   "assigned_to",
   "notes",
   "submission_source",
   "created_at"
  ]
 },
 "leads": {
  "t": "leads",
  "label": "Leads",
  "about": "Leads captured for the client. Contains each lead''s contact details.",
  "ord": "created_at",
  "n": 11,
  "brief": [
   "id",
   "name",
   "company",
   "industry",
   "status",
   "urgency",
   "ai_score",
   "ai_summary",
   "next_action",
   "assigned_to",
   "created_at",
   "updated_at"
  ]
 },
 "meetings": {
  "t": "meetings",
  "label": "Meetings",
  "about": "Meetings with the client: summary, decisions, next steps and transcript.",
  "ord": "date_time",
  "n": 12,
  "brief": [
   "id",
   "date_time",
   "status",
   "attendees",
   "summary",
   "decisions",
   "next_steps",
   "tags",
   "source_system",
   "created_at"
  ]
 },
 "communications": {
  "t": "communication_logs",
  "label": "Communication logs",
  "about": "Logged emails and calls with the client.",
  "ord": "created_at",
  "n": 13,
  "brief": [
   "id",
   "type",
   "subject_line",
   "source",
   "tags",
   "internal_notes",
   "call_duration_minutes",
   "last_message_at",
   "created_at"
  ]
 },
 "success_logs": {
  "t": "client_success_logs",
  "label": "Success Hub",
  "about": "Weekly client health: outcomes, wins, risks and what is needed from the client.",
  "ord": "created_at",
  "n": 14
 },
 "quarterly_goals": {
  "t": "quarterly_goals",
  "label": "Quarterly goals",
  "about": "The client''s goals by quarter.",
  "ord": "created_at",
  "n": 15
 },
 "launchpad": {
  "t": "launchpad_submissions",
  "label": "Launchpad",
  "about": "The client''s onboarding answers and the summaries built from them.",
  "ord": "created_at",
  "n": 16,
  "brief": [
   "id",
   "stage",
   "onboarding_mode",
   "insights_summary",
   "ideal_client_story",
   "discovery_completeness",
   "marketing_completeness",
   "avatar_completeness",
   "created_at",
   "updated_at"
  ]
 },
 "business_model": {
  "t": "client_business_model",
  "label": "Business model",
  "about": "Average order value, lifetime value, sales process, revenue goal and current constraints.",
  "ord": "created_at",
  "n": 17
 },
 "brand_guide": {
  "t": "brand_guides",
  "label": "Brand guide",
  "about": "Colours, fonts, imagery style, personality and dos and don''ts.",
  "ord": "created_at",
  "n": 18
 },
 "brand_voice": {
  "t": "client_brand_voice",
  "label": "Brand voice",
  "about": "Tone, words to avoid and the client''s recorded story.",
  "ord": "created_at",
  "n": 19,
  "brief": [
   "id",
   "tone",
   "words_to_avoid",
   "story_summary",
   "story_completed",
   "created_at",
   "updated_at"
  ]
 },
 "avatars": {
  "t": "avatars",
  "label": "Avatars",
  "about": "Ideal customer profiles: goals, pains, objections, motivators, voice and hooks.",
  "ord": "updated_at",
  "n": 20,
  "brief": [
   "id",
   "avatar_name",
   "ai_summary",
   "goals",
   "pains",
   "tone_voice",
   "keywords",
   "channels",
   "service_areas",
   "updated_at"
  ]
 },
 "mood_boards": {
  "t": "mood_boards",
  "label": "Mood boards",
  "about": "Visual direction boards.",
  "ord": "created_at",
  "n": 21,
  "brief": [
   "id",
   "title",
   "description",
   "style_direction",
   "inspiration_keywords",
   "brand_guide_id",
   "created_at"
  ]
 },
 "assets": {
  "t": "assets",
  "label": "Assets",
  "about": "Files and images in the client''s asset library.",
  "ord": "created_at",
  "n": 22,
  "brief": [
   "id",
   "title",
   "type",
   "file_url",
   "preview_url",
   "tags",
   "folder_id",
   "ai_description",
   "created_at"
  ]
 },
 "asset_folders": {
  "t": "asset_folders",
  "label": "Asset folders",
  "about": "Folders in the asset library.",
  "ord": "created_at",
  "n": 23
 },
 "social_posts": {
  "t": "social_media_posts",
  "label": "Social media posts",
  "about": "Social posts: drafts, scheduled and posted.",
  "ord": "created_at",
  "n": 24,
  "brief": [
   "id",
   "topic_category",
   "caption_text",
   "hashtags",
   "platform",
   "status",
   "scheduled_date",
   "posted_at",
   "image_url",
   "late_status",
   "late_error_message",
   "created_at"
  ]
 },
 "social_strategy": {
  "t": "social_media_strategy",
  "label": "Social schedule",
  "about": "Social posting frequency, days and topic mix per month.",
  "ord": "created_at",
  "n": 25
 },
 "marketing_ideas": {
  "t": "marketing_ideas",
  "label": "Marketing ideas",
  "about": "Offer and campaign ideas.",
  "ord": "created_at",
  "n": 26,
  "brief": [
   "id",
   "title",
   "idea_type",
   "offer_type",
   "status",
   "tags",
   "notes",
   "target_avatar_id",
   "created_at",
   "updated_at"
  ]
 },
 "marketing_flows": {
  "t": "marketing_flows",
  "label": "Marketing flows",
  "about": "The client''s marketing flowcharts.",
  "ord": "created_at",
  "n": 27
 },
 "reports": {
  "t": "reports",
  "label": "Reports",
  "about": "Saved marketing reports.",
  "ord": "created_at",
  "n": 28
 },
 "ai_reports": {
  "t": "ai_generated_reports",
  "label": "Generated reports",
  "about": "Written performance reports generated for the client.",
  "ord": "created_at",
  "n": 29,
  "brief": [
   "id",
   "report_type",
   "report_name",
   "date_range_start",
   "date_range_end",
   "selected_channels",
   "executive_summary",
   "created_at"
  ]
 },
 "seo_reports": {
  "t": "seo_reports",
  "label": "SEO reports",
  "about": "Ranking report summaries.",
  "ord": "created_at",
  "n": 30,
  "brief": [
   "id",
   "report_date",
   "date_range_start",
   "date_range_end",
   "search_engine",
   "target_market",
   "visibility_score",
   "average_position",
   "keywords_top_3",
   "keywords_top_10",
   "keywords_top_30",
   "keywords_total",
   "organic_clicks",
   "organic_impressions",
   "data_source",
   "verification_status",
   "created_at"
  ]
 },
 "seo_keywords": {
  "t": "seo_keywords",
  "label": "SEO keyword rankings",
  "about": "Keyword positions from ranking reports. Pass parent_id (an seo_reports id) for one report.",
  "ord": "created_at",
  "n": 31,
  "pt": "seo_reports",
  "fk": "seo_report_id"
 },
 "optimization_recommendations": {
  "t": "optimization_recommendations",
  "label": "Optimization recommendations",
  "about": "Page-level SEO recommendations and their outcomes.",
  "ord": "created_at",
  "n": 32,
  "brief": [
   "id",
   "page_url",
   "category",
   "subcategory",
   "priority",
   "doctrine_rule",
   "current_value",
   "proposed_value",
   "status",
   "applied_at",
   "created_at"
  ]
 },
 "lighthouse_audits": {
  "t": "lighthouse_audits",
  "label": "Lighthouse audits",
  "about": "Page speed audits.",
  "ord": "created_at",
  "n": 33,
  "brief": [
   "id",
   "url",
   "strategy",
   "performance_score",
   "lcp_ms",
   "cls",
   "inp_ms",
   "fcp_ms",
   "ttfb_ms",
   "tbt_ms",
   "created_at"
  ]
 },
 "cwv_metrics": {
  "t": "cwv_metrics",
  "label": "Core Web Vitals",
  "about": "Real visitor speed measurements.",
  "ord": "created_at",
  "n": 34
 },
 "clarity_weekly": {
  "t": "clarity_weekly_reports",
  "label": "Clarity weekly reports",
  "about": "Weekly visitor behaviour summaries.",
  "ord": "created_at",
  "n": 35
 },
 "conversion_events": {
  "t": "conversion_events",
  "label": "Conversion events",
  "about": "Tracked calls, form fills and other conversions on the client''s site.",
  "ord": "created_at",
  "n": 36,
  "brief": [
   "id",
   "event_type",
   "page_url",
   "form_name",
   "is_bot",
   "engagement_score",
   "created_at"
  ]
 },
 "website_builds": {
  "t": "website_builds",
  "label": "Website builds",
  "about": "Website build projects.",
  "ord": "created_at",
  "n": 37
 },
 "website_build_pages": {
  "t": "website_build_pages",
  "label": "Website build pages",
  "about": "Pages in a website build. Pass parent_id (a website_builds id).",
  "ord": "created_at",
  "n": 38,
  "brief": [
   "id",
   "build_id",
   "page_name",
   "page_type",
   "status",
   "content_notes",
   "dev_notes",
   "sort_order",
   "created_at",
   "updated_at"
  ],
  "pt": "website_builds",
  "fk": "build_id"
 },
 "daily_action_plans": {
  "t": "daily_action_plans",
  "label": "Daily action plans",
  "about": "Generated daily priorities for the client.",
  "ord": "created_at",
  "n": 39,
  "brief": [
   "id",
   "plan_date",
   "context_summary",
   "priority_actions",
   "generated_at"
  ]
 },
 "quick_links": {
  "t": "client_quick_links",
  "label": "Quick links",
  "about": "The client''s saved links.",
  "ord": "created_at",
  "n": 40
 },
 "bug_reports": {
  "t": "bug_reports",
  "label": "Bug reports",
  "about": "Bugs the client reported in SpearlanceOS.",
  "ord": "created_at",
  "n": 41,
  "brief": [
   "id",
   "title",
   "description",
   "severity",
   "status",
   "page_url",
   "assigned_to",
   "created_at",
   "resolved_at"
  ]
 },
 "sop_articles": {
  "t": "support_articles",
  "label": "Knowledge base and SOPs",
  "about": "Published help articles and internal procedures. Not tied to a client: leave client_id out.",
  "ord": "created_at",
  "n": 99,
  "global": true,
  "where": "x.is_published IS TRUE",
  "brief": [
   "id",
   "title",
   "slug",
   "category",
   "subcategory",
   "excerpt",
   "tags",
   "audience",
   "updated_at"
  ]
 }
}'::jsonb
$fn$;

-- Keeps the named fields (all when _keep is NULL), drops fields that must never
-- be returned, and shortens long values to _max characters.
CREATE OR REPLACE FUNCTION public.ff_app_trim(_row jsonb, _keep text[], _max integer) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = 'public' AS $fn$
  SELECT COALESCE(jsonb_object_agg(e.k, CASE
           WHEN jsonb_typeof(e.v) = 'string' AND length(e.v #>> '{}') > _max
             THEN to_jsonb(left(e.v #>> '{}', _max) || ' ... [' || length(e.v #>> '{}') || ' characters in all]')
           WHEN jsonb_typeof(e.v) IN ('object', 'array') AND length(e.v::text) > _max * 4
             THEN to_jsonb('[' || length(e.v::text) || ' characters of data, too long to show here]')
           ELSE e.v END), '{}'::jsonb)
  FROM jsonb_each(_row) AS e(k, v)
  WHERE (_keep IS NULL OR e.k = ANY (_keep))
    AND e.k !~* '(cred|password|secret|token|embedding|search_vector|upload_blob|ip_address|user_agent|gclid|fbclid|msclkid|li_fat_id|cost_per_month|api_key)'
$fn$;

CREATE OR REPLACE FUNCTION public.fulfillment_list_app_areas(_client_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $fn$
DECLARE
  v_reg jsonb := public.ff_app_areas();
  v_key text; v_a jsonb; v_n bigint; v_out jsonb := '[]'::jsonb;
BEGIN
  IF public.fulfillment_caller_kind() IS NULL OR _client_id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;
  FOR v_key, v_a IN SELECT r.key, r.value FROM jsonb_each(v_reg) r ORDER BY (r.value ->> 'n')::int LOOP
    IF v_a ->> 'global' = 'true' THEN
      EXECUTE format('SELECT count(*) FROM public.%I x WHERE %s', v_a ->> 't', v_a ->> 'where') INTO v_n;
    ELSIF v_a ? 'pt' THEN
      EXECUTE format('SELECT count(*) FROM public.%I x JOIN public.%I p ON p.id = x.%I WHERE p.client_id = $1', v_a ->> 't', v_a ->> 'pt', v_a ->> 'fk') INTO v_n USING _client_id;
    ELSE
      EXECUTE format('SELECT count(*) FROM public.%I x WHERE x.client_id = $1', v_a ->> 't') INTO v_n USING _client_id;
    END IF;
    v_out := v_out || jsonb_build_object('area', v_key, 'label', v_a ->> 'label', 'about', v_a ->> 'about', 'records', v_n,
      'belongs_to', CASE WHEN v_a ? 'pt' THEN (SELECT k.key FROM jsonb_each(v_reg) k WHERE k.value ->> 't' = v_a ->> 'pt' LIMIT 1) END,
      'client_scoped', COALESCE(v_a ->> 'global', 'false') <> 'true');
  END LOOP;
  RETURN jsonb_build_object('areas', v_out);
END $fn$;

CREATE OR REPLACE FUNCTION public.fulfillment_read_app_records(
  _area text, _client_id uuid DEFAULT NULL, _record_id uuid DEFAULT NULL, _parent_id uuid DEFAULT NULL,
  _search text DEFAULT NULL, _limit integer DEFAULT 25, _before timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $fn$
DECLARE
  v_a jsonb := public.ff_app_areas() -> COALESCE(_area, '');
  v_global boolean;
  v_from text; v_where text;
  v_keep text[]; v_max integer;
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 25), 1), 100);
  v_search text := NULLIF(btrim(COALESCE(_search, '')), '');
  v_rows jsonb;
BEGIN
  IF public.fulfillment_caller_kind() IS NULL THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access.');
  END IF;
  IF v_a IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'There is no area with that name. Read the list of areas first.');
  END IF;
  v_global := COALESCE(v_a ->> 'global', 'false') = 'true';
  IF NOT v_global AND (_client_id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id)) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;
  IF v_search IS NOT NULL AND length(v_search) < 2 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Search for at least two characters.');
  END IF;
  IF _parent_id IS NOT NULL AND NOT (v_a ? 'pt') THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'That area does not belong to another record, so parent_id does not apply.');
  END IF;

  IF v_global THEN
    v_from := format('public.%I x', v_a ->> 't');
    v_where := format('(%s) AND ($1::uuid IS NULL OR TRUE) AND ($3::uuid IS NULL OR TRUE)', v_a ->> 'where');
  ELSIF v_a ? 'pt' THEN
    v_from := format('public.%I x JOIN public.%I p ON p.id = x.%I', v_a ->> 't', v_a ->> 'pt', v_a ->> 'fk');
    v_where := format('p.client_id = $1 AND ($3::uuid IS NULL OR x.%I = $3)', v_a ->> 'fk');
  ELSE
    v_from := format('public.%I x', v_a ->> 't');
    v_where := 'x.client_id = $1 AND ($3::uuid IS NULL OR TRUE)';
  END IF;

  IF _record_id IS NOT NULL THEN
    v_keep := NULL; v_max := 30000; v_limit := 1;
  ELSE
    v_keep := CASE WHEN v_a ? 'brief' THEN ARRAY(SELECT jsonb_array_elements_text(v_a -> 'brief')) END;
    v_max := 300;
  END IF;

  EXECUTE format(
    'SELECT COALESCE(jsonb_agg(public.ff_app_trim(q.j, $7, $8) ORDER BY q.o DESC NULLS LAST), ''[]''::jsonb)
       FROM (SELECT to_jsonb(x) AS j, x.%1$I AS o FROM %2$s
              WHERE %3$s
                AND ($2::uuid IS NULL OR x.id = $2)
                AND ($4::text IS NULL OR to_jsonb(x)::text ILIKE $4)
                AND ($5::timestamptz IS NULL OR x.%1$I < $5)
              ORDER BY x.%1$I DESC NULLS LAST LIMIT $6) q',
    v_a ->> 'ord', v_from, v_where)
  INTO v_rows
  USING _client_id, _record_id, _parent_id,
        CASE WHEN v_search IS NULL THEN NULL ELSE '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%' END,
        _before, v_limit, v_keep, v_max;

  IF _record_id IS NOT NULL AND jsonb_array_length(v_rows) = 0 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'There is no such record in that area for this client.');
  END IF;

  RETURN jsonb_build_object(
    'area', _area, 'label', v_a ->> 'label', 'records', v_rows, 'returned', jsonb_array_length(v_rows), 'limit', v_limit,
    'ordered_by', v_a ->> 'ord',
    'note', CASE WHEN _record_id IS NULL
      THEN 'This is a list: long values are shortened and some fields are left out. Read one record by its id for all of it.'
      ELSE 'This is the whole record, apart from fields that are never returned.' END);
END $fn$;

REVOKE ALL ON FUNCTION public.ff_app_areas() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ff_app_trim(jsonb, text[], integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_list_app_areas(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfillment_read_app_records(text, uuid, uuid, uuid, text, integer, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_list_app_areas(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfillment_read_app_records(text, uuid, uuid, uuid, text, integer, timestamptz) TO authenticated;
