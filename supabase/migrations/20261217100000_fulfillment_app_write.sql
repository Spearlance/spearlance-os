-- App-wide write for the agent and for people using the Fulfillment service.
--
-- Step 2 of letting the agent run the whole app (step 1, read, is 20261216100000).
-- One typed function creates or edits ONE record in ONE area for ONE client.
-- No new tables. No deletes.
--
-- What keeps it bounded:
--   * Only the areas and fields in ff_app_write_rules() can be written. Every
--     other field of a row (ids, client, publish links, sync state, scores) is
--     out of reach, and so is every table not named there.
--   * Anything that reaches the public or a client is not writable here:
--       - a blog post can only be a draft; a scheduled or published post cannot
--         be edited;
--       - a social post can only be a draft or 'pending_approval'; an approved,
--         scheduled or posted one cannot be edited;
--       - a ticket message is always an internal note (the client is not
--         notified and does not see it); a ticket's status cannot be changed
--         here because that notifies the client;
--       - a website build cannot be marked launched, a build page cannot be
--         marked approved.
--     Those actions go through a task and a person's approval.
--   * Every write is recorded in fulfillment_audit_log with before and after.
--   * Table and field names come only from the constants; caller values are
--     passed as parameters and typed by the table's own columns.

CREATE OR REPLACE FUNCTION public.ff_app_write_rules() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = 'public' AS $fn$
  SELECT '{
 "blog_posts": {
  "cols": [
   "title",
   "slug",
   "meta_description",
   "content",
   "excerpt",
   "focus_keyword",
   "topic_category",
   "target_keywords",
   "featured_image_url",
   "featured_image_alt",
   "topic_id",
   "avatar_id",
   "status"
  ],
  "create": true,
  "required": [
   "title",
   "slug"
  ],
  "actor": "created_by",
  "allow": {
   "status": [
    "draft"
   ]
  },
  "locked": {
   "status": [
    "scheduled",
    "published"
   ]
  },
  "locked_why": "That post is scheduled or published. Changing it changes what the public sees, so it needs a person."
 },
 "blog_topics": {
  "cols": [
   "topic_title",
   "description",
   "keywords",
   "priority",
   "status",
   "summary",
   "suggested_publish_date",
   "category",
   "avatar_id"
  ],
  "create": true,
  "required": [
   "topic_title"
  ],
  "fixed": {
   "ai_generated": true
  },
  "allow": {
   "status": [
    "idea"
   ]
  }
 },
 "blog_preferences": {
  "cols": [
   "topics_to_avoid",
   "custom_instructions"
  ],
  "create": true,
  "required": [],
  "single": true
 },
 "tickets": {
  "cols": [
   "priority",
   "category",
   "tags",
   "owner_user_id"
  ],
  "create": false,
  "allow": {
   "priority": [
    "low",
    "normal",
    "high",
    "urgent"
   ],
   "category": [
    "website",
    "ads",
    "seo",
    "billing",
    "other"
   ]
  }
 },
 "ticket_messages": {
  "cols": [
   "body_richtext"
  ],
  "create": true,
  "update": false,
  "required": [
   "body_richtext"
  ],
  "actor": "author_user_id",
  "fixed": {
   "is_internal_note": true
  }
 },
 "form_submissions": {
  "cols": [
   "status",
   "notes",
   "assigned_to"
  ],
  "create": false,
  "allow": {
   "status": [
    "unread",
    "read"
   ]
  }
 },
 "leads": {
  "cols": [
   "status",
   "urgency",
   "next_action",
   "ai_summary",
   "ai_score",
   "additional_notes",
   "assigned_to"
  ],
  "create": false,
  "allow": {
   "status": [
    "new",
    "contacted",
    "qualified",
    "proposal_sent",
    "won",
    "lost"
   ],
   "urgency": [
    "low",
    "medium",
    "high",
    "urgent"
   ]
  }
 },
 "meetings": {
  "cols": [
   "date_time",
   "attendees",
   "summary",
   "decisions",
   "next_steps",
   "tags",
   "transcript_text",
   "status",
   "timezone"
  ],
  "create": true,
  "required": [
   "date_time",
   "summary"
  ],
  "actor": "created_by"
 },
 "communications": {
  "cols": [
   "type",
   "subject_line",
   "internal_notes",
   "tags",
   "call_duration_minutes"
  ],
  "create": true,
  "required": [
   "type",
   "subject_line"
  ],
  "actor": "created_by",
  "fixed_create": {
   "source": "manual"
  },
  "allow": {
   "type": [
    "email",
    "text",
    "call"
   ]
  }
 },
 "success_logs": {
  "cols": [
   "week_start_date",
   "health_status",
   "business_outcomes",
   "kpis",
   "manual_wins",
   "risks_blockers",
   "needs_from_client",
   "open_threads",
   "notes"
  ],
  "create": true,
  "required": [
   "week_start_date"
  ],
  "actor": "created_by",
  "allow": {
   "health_status": [
    "green",
    "yellow",
    "red"
   ]
  }
 },
 "quarterly_goals": {
  "cols": [
   "quarter",
   "year",
   "goal_text",
   "status",
   "notes"
  ],
  "create": true,
  "required": [
   "quarter",
   "year",
   "goal_text"
  ],
  "actor": "created_by",
  "allow": {
   "status": [
    "in_progress",
    "achieved",
    "failed",
    "carried_over"
   ]
  }
 },
 "marketing_ideas": {
  "cols": [
   "title",
   "offer_type",
   "status",
   "content",
   "tags",
   "notes",
   "idea_type",
   "target_avatar_id"
  ],
  "create": true,
  "required": [
   "title",
   "content"
  ],
  "actor": "created_by",
  "allow": {
   "idea_type": [
    "offer",
    "note"
   ]
  }
 },
 "social_posts": {
  "cols": [
   "topic_category",
   "caption_text",
   "caption_tone",
   "hashtags",
   "platform",
   "image_url",
   "scheduled_date",
   "status"
  ],
  "create": true,
  "required": [
   "topic_category"
  ],
  "actor": "created_by",
  "allow": {
   "status": [
    "draft",
    "pending_approval"
   ]
  },
  "locked": {
   "status": [
    "approved",
    "scheduled",
    "posted",
    "published"
   ]
  },
  "locked_why": "That post is approved, scheduled or posted. Changing it changes what goes out, so it needs a person."
 },
 "website_builds": {
  "cols": [
   "name",
   "status",
   "target_launch_date",
   "dev_notes",
   "scope_summary"
  ],
  "create": true,
  "required": [
   "name"
  ],
  "actor": "created_by",
  "allow": {
   "status": [
    "planning",
    "in_progress",
    "review"
   ]
  }
 },
 "website_build_pages": {
  "cols": [
   "page_name",
   "page_type",
   "status",
   "content_notes",
   "dev_notes",
   "ai_content",
   "sort_order"
  ],
  "create": true,
  "required": [
   "page_name"
  ],
  "allow": {
   "status": [
    "not_started",
    "in_progress",
    "content_ready",
    "designed",
    "built",
    "in_review",
    "reviewed"
   ],
   "page_type": [
    "landing",
    "content",
    "form",
    "gallery",
    "blog",
    "contact"
   ]
  }
 },
 "avatars": {
  "cols": [
   "avatar_name",
   "demographics",
   "firmographics",
   "goals",
   "pains",
   "objections",
   "motivators",
   "tone_voice",
   "ad_hooks",
   "keywords",
   "channels",
   "service_areas",
   "pricing_model",
   "price_range"
  ],
  "create": true,
  "required": [
   "avatar_name"
  ]
 },
 "brand_voice": {
  "cols": [
   "tone",
   "words_to_avoid"
  ],
  "create": true,
  "required": [],
  "single": true
 },
 "business_model": {
  "cols": [
   "aov",
   "ltv",
   "sales_process",
   "annual_revenue_goal",
   "current_state_working",
   "current_state_not_working",
   "current_state_constraints"
  ],
  "create": true,
  "required": [],
  "single": true
 },
 "brand_guide": {
  "cols": [
   "primary_color",
   "secondary_color",
   "accent_color",
   "primary_font",
   "secondary_font",
   "font_pairing_style",
   "aesthetic",
   "logo_usage_guidelines",
   "color_usage_notes",
   "typography_notes",
   "imagery_style",
   "brand_personality",
   "dos_and_donts"
  ],
  "create": true,
  "required": [],
  "single": true
 },
 "quick_links": {
  "cols": [
   "label",
   "url",
   "icon",
   "display_order"
  ],
  "create": true,
  "required": [
   "label",
   "url"
  ],
  "actor": "created_by"
 }
}'::jsonb
$fn$;

CREATE OR REPLACE FUNCTION public.fulfillment_write_app_record(
  _area text, _client_id uuid, _values jsonb, _record_id uuid DEFAULT NULL, _parent_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = 'public'
AS $fn$
DECLARE
  v_kind text := public.fulfillment_caller_kind();
  v_a jsonb := public.ff_app_areas() -> COALESCE(_area, '');
  v_w jsonb := public.ff_app_write_rules() -> COALESCE(_area, '');
  v_t text; v_cols text[]; v_key text; v_val jsonb; v_allowed jsonb;
  v_vals jsonb; v_before jsonb; v_after jsonb; v_id uuid := _record_id;
  v_keys text[]; v_missing text; v_created boolean := false;
BEGIN
  IF v_kind IS NULL OR _client_id IS NULL OR NOT public.can_access_fulfillment(auth.uid(), _client_id) THEN
    PERFORM public.ff_fail('FORBIDDEN', 'You do not have access to that client.');
  END IF;
  IF v_a IS NULL OR v_w IS NULL THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'That area cannot be changed through this operation. Read the list of areas to see which can.');
  END IF;
  IF _values IS NULL OR jsonb_typeof(_values) <> 'object' OR _values = '{}'::jsonb THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'Give the fields to set.');
  END IF;
  IF length(_values::text) > 400000 THEN
    PERFORM public.ff_fail('INVALID_INPUT', 'That is too much for one record.');
  END IF;
  v_t := v_a ->> 't';
  v_cols := ARRAY(SELECT jsonb_array_elements_text(v_w -> 'cols'));

  -- Only listed fields, and only permitted values.
  FOR v_key, v_val IN SELECT * FROM jsonb_each(_values) LOOP
    IF NOT (v_key = ANY (v_cols)) THEN
      PERFORM public.ff_fail('INVALID_INPUT', format('The field "%s" cannot be set here. Fields you can set: %s.', left(v_key, 60), array_to_string(v_cols, ', ')));
    END IF;
    v_allowed := v_w #> ARRAY['allow', v_key];
    IF v_allowed IS NOT NULL AND v_val <> 'null'::jsonb AND NOT (v_allowed @> jsonb_build_array(v_val)) THEN
      PERFORM public.ff_fail('APPROVAL_REQUIRED', format('"%s" cannot be set to %s here. Allowed: %s. Anything that publishes, sends or finalises goes through a task and a person''s approval.',
        v_key, left(v_val::text, 60), (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(v_allowed) x)));
    END IF;
  END LOOP;
  v_vals := _values || COALESCE(v_w -> 'fixed', '{}'::jsonb);

  -- A record that belongs to another record: the parent must be this client's.
  IF v_a ? 'pt' AND _record_id IS NULL THEN
    IF _parent_id IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'Give parent_id: the record this one belongs to.');
    END IF;
    EXECUTE format('SELECT 1 FROM public.%I p WHERE p.id = $1 AND p.client_id = $2', v_a ->> 'pt') INTO v_missing USING _parent_id, _client_id;
    IF v_missing IS NULL THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'There is no such parent record for this client.');
    END IF;
  END IF;

  -- One row per client (preferences, voice, business model, brand guide): edit it if it exists.
  IF v_id IS NULL AND COALESCE(v_w ->> 'single', 'false') = 'true' THEN
    EXECUTE format('SELECT x.id FROM public.%I x WHERE x.client_id = $1 ORDER BY x.%I DESC LIMIT 1', v_t, v_a ->> 'ord') INTO v_id USING _client_id;
  END IF;

  BEGIN
    IF v_id IS NULL THEN
      -- Create ------------------------------------------------------------------------------
      IF COALESCE(v_w ->> 'create', 'false') <> 'true' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'New records cannot be created in that area here. Give record_id to change an existing one.');
      END IF;
      SELECT string_agg(r, ', ') INTO v_missing FROM jsonb_array_elements_text(COALESCE(v_w -> 'required', '[]'::jsonb)) r
       WHERE NOT (_values ? r) OR _values -> r = 'null'::jsonb OR btrim(_values ->> r) = '';
      IF v_missing IS NOT NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'A new record needs: ' || v_missing || '.');
      END IF;
      v_vals := v_vals || COALESCE(v_w -> 'fixed_create', '{}'::jsonb);
      IF v_a ? 'pt' THEN v_vals := v_vals || jsonb_build_object(v_a ->> 'fk', _parent_id);
      ELSE v_vals := v_vals || jsonb_build_object('client_id', _client_id); END IF;
      IF v_w ? 'actor' THEN v_vals := v_vals || jsonb_build_object(v_w ->> 'actor', auth.uid()); END IF;
      v_keys := ARRAY(SELECT jsonb_object_keys(v_vals));
      EXECUTE format('INSERT INTO public.%1$I (%2$s) SELECT %3$s FROM jsonb_populate_record(NULL::public.%1$I, $1) r RETURNING to_jsonb(%1$I.*)',
        v_t,
        (SELECT string_agg(format('%I', k), ', ') FROM unnest(v_keys) k),
        (SELECT string_agg(format('r.%I', k), ', ') FROM unnest(v_keys) k))
      INTO v_after USING v_vals;
      v_id := (v_after ->> 'id')::uuid;
      v_created := true;
    ELSE
      -- Edit --------------------------------------------------------------------------------
      IF COALESCE(v_w ->> 'update', 'true') <> 'true' THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'Records in that area are added, not edited.');
      END IF;
      IF v_a ? 'pt' THEN
        EXECUTE format('SELECT to_jsonb(x) FROM public.%I x JOIN public.%I p ON p.id = x.%I WHERE x.id = $1 AND p.client_id = $2 FOR UPDATE OF x', v_t, v_a ->> 'pt', v_a ->> 'fk')
          INTO v_before USING v_id, _client_id;
      ELSE
        EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE x.id = $1 AND x.client_id = $2 FOR UPDATE', v_t) INTO v_before USING v_id, _client_id;
      END IF;
      IF v_before IS NULL THEN
        PERFORM public.ff_fail('INVALID_INPUT', 'There is no such record in that area for this client.');
      END IF;
      FOR v_key, v_allowed IN SELECT * FROM jsonb_each(COALESCE(v_w -> 'locked', '{}'::jsonb)) LOOP
        IF v_allowed @> jsonb_build_array(v_before -> v_key) THEN
          PERFORM public.ff_fail('APPROVAL_REQUIRED', v_w ->> 'locked_why');
        END IF;
      END LOOP;
      v_keys := ARRAY(SELECT jsonb_object_keys(v_vals));
      EXECUTE format('UPDATE public.%1$I x SET %2$s FROM jsonb_populate_record(NULL::public.%1$I, $1) r WHERE x.id = $2 RETURNING to_jsonb(x.*)',
        v_t, (SELECT string_agg(format('%1$I = r.%1$I', k), ', ') FROM unnest(v_keys) k))
      INTO v_after USING v_vals, v_id;
    END IF;
  EXCEPTION
    WHEN invalid_text_representation OR check_violation OR not_null_violation OR foreign_key_violation
      OR unique_violation OR datetime_field_overflow OR invalid_datetime_format OR numeric_value_out_of_range
      OR string_data_right_truncation OR invalid_parameter_value THEN
      PERFORM public.ff_fail('INVALID_INPUT', 'A value does not fit its field: ' || left(SQLERRM, 300));
  END;

  INSERT INTO public.fulfillment_audit_log (client_id, table_name, record_id, action, actor_id, actor_kind, before, after)
  VALUES (_client_id, v_t, v_id, CASE WHEN v_created THEN 'INSERT' ELSE 'UPDATE' END, auth.uid(), v_kind,
          CASE WHEN v_before IS NULL THEN NULL ELSE public.ff_app_trim(v_before, NULL, 60000) END, public.ff_app_trim(v_after, NULL, 60000));

  RETURN jsonb_build_object('area', _area, 'created', v_created, 'record_id', v_id,
    'record', public.ff_app_trim(v_after, NULL, 2000),
    'note', 'Saved in SpearlanceOS. Nothing was published or sent to the client.');
END $fn$;

REVOKE ALL ON FUNCTION public.ff_app_write_rules() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfillment_write_app_record(text, uuid, jsonb, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfillment_write_app_record(text, uuid, jsonb, uuid, uuid) TO authenticated;
