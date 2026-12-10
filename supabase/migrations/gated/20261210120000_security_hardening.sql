-- APPLIED TO DEV (zlljsdaxsggkasvympku) on 2026-12-10 with Garrett's approval.
-- NOT APPLIED TO PRODUCTION. Production needs a separate approval, and the
-- steps in docs/fulfillment/SECURITY-FIX-PROPOSED.md ("Still required before
-- production") done first: deploy create-user and invite-team-member, and
-- confirm no external writer uses the public key on the seven tables.
-- Kept in gated/ so that nothing applies it to production automatically.
--
-- Closes, in order:
--   A. Sign-up can self-assign any role, including admin   (finding S9)
--   B. A logged-in user can edit their own role and clients (finding S3)
--   C. Seven tables open to every caller                    (finding S1)
--   D. Page-asset links open to every logged-in user        (finding S4, part)
--   E. Anonymous write grants on the tables above           (finding S2, part)
--
-- Down: supabase/migrations/down/20261210120000_security_hardening.down.sql

-- ---------------------------------------------------------------------------
-- A. New users: the role comes from app metadata only.
--    User metadata is whatever the browser sends at sign-up, so it can never
--    grant a role. App metadata can only be set with the service key
--    (create-user and invite-team-member Edge Functions).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_requested text := NEW.raw_app_meta_data ->> 'role';
  v_role public.app_role := 'client';
BEGIN
  IF v_requested IN ('admin', 'fmm', 'client', 'web_designer') THEN
    v_role := v_requested::public.app_role;
  END IF;

  INSERT INTO public.profiles (id, name, email, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'name', NEW.email),
    NEW.email,
    v_role
  );

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, v_role);

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- B. profiles: role and client assignment can only be changed by an admin or
--    by server-side code. A staff member or primary contact may still remove
--    someone else from a client they themselves can access (the Settings >
--    Team "remove member" action). Nobody edits their own.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_guard_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_trusted boolean;
  v_old uuid[];
  v_new uuid[];
  v_removed uuid;
BEGIN
  -- Trusted: the service key, a connection with no API token at all (auth
  -- server, migrations, scheduled jobs), or an admin.
  v_trusted :=
       auth.role() IS NULL
    OR auth.role() = 'service_role'
    OR (v_uid IS NOT NULL AND (
          public.has_role(v_uid, 'admin'::public.app_role)
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid AND p.role = 'admin')
       ));

  IF v_trusted THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.role := 'client';
    NEW.associated_client_ids := NULL;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'profiles.id cannot be changed' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Only an admin can change a role' USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_old := COALESCE(OLD.associated_client_ids, '{}');
  v_new := COALESCE(NEW.associated_client_ids, '{}');

  IF NOT (v_old <@ v_new AND v_new <@ v_old) THEN
    IF v_uid = NEW.id THEN
      RAISE EXCEPTION 'You cannot change your own client assignments' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT (v_new <@ v_old) THEN
      RAISE EXCEPTION 'Only an admin can assign a client' USING ERRCODE = 'insufficient_privilege';
    END IF;
    FOR v_removed IN SELECT unnest(v_old) EXCEPT SELECT unnest(v_new) LOOP
      IF NOT public.has_client_access(v_uid, v_removed) THEN
        RAISE EXCEPTION 'You cannot remove a client you do not have access to' USING ERRCODE = 'insufficient_privilege';
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.profiles_guard_privileged_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_guard_privileged_columns ON public.profiles;
CREATE TRIGGER profiles_guard_privileged_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_guard_privileged_columns();

-- The self-update policy gains the missing WITH CHECK and stops applying to anon.
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ---------------------------------------------------------------------------
-- C. Seven tables whose "Service role can manage ..." policy applied to every
--    role. The service key bypasses RLS and needs no policy, so the open
--    policy is replaced by one that names the service role. The existing
--    per-client read (and, where present, write) policies are untouched.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Service role can manage pages" ON public.website_pages;
CREATE POLICY "Service role can manage pages"
  ON public.website_pages FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role can manage page_audits" ON public.page_audits;
CREATE POLICY "Service role can manage page_audits"
  ON public.page_audits FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role can manage serp_snapshots" ON public.serp_snapshots;
CREATE POLICY "Service role can manage serp_snapshots"
  ON public.serp_snapshots FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role can manage client_service_locations" ON public.client_service_locations;
CREATE POLICY "Service role can manage client_service_locations"
  ON public.client_service_locations FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role can manage dataforseo_configs" ON public.dataforseo_configs;
CREATE POLICY "Service role can manage dataforseo_configs"
  ON public.dataforseo_configs FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role can manage optimization_cycles" ON public.optimization_cycles;
CREATE POLICY "Service role can manage optimization_cycles"
  ON public.optimization_cycles FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role can manage optimization_recommendations" ON public.optimization_recommendations;
CREATE POLICY "Service role can manage optimization_recommendations"
  ON public.optimization_recommendations FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- D. website_page_assets: scope to the client that owns the build page.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_access_build_page(_user_id uuid, _page_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.website_build_pages bp
    JOIN public.website_builds wb ON wb.id = bp.build_id
    WHERE bp.id = _page_id
      AND public.has_client_access(_user_id, wb.client_id)
  );
$$;

REVOKE ALL ON FUNCTION public.can_access_build_page(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_build_page(uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users can view page assets" ON public.website_page_assets;
CREATE POLICY "Users can view page assets"
  ON public.website_page_assets FOR SELECT TO authenticated
  USING (public.can_access_build_page(auth.uid(), page_id));

DROP POLICY IF EXISTS "Users can insert page assets" ON public.website_page_assets;
CREATE POLICY "Users can insert page assets"
  ON public.website_page_assets FOR INSERT TO authenticated
  WITH CHECK (public.can_access_build_page(auth.uid(), page_id));

DROP POLICY IF EXISTS "Users can delete page assets" ON public.website_page_assets;
CREATE POLICY "Users can delete page assets"
  ON public.website_page_assets FOR DELETE TO authenticated
  USING (public.can_access_build_page(auth.uid(), page_id));

-- ---------------------------------------------------------------------------
-- E. Anonymous callers: no grants on the tables hardened above, and no write
--    grants on the identity tables. (A full review of anon grants on every
--    table is a separate, larger change; see the proposal document.)
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.website_pages,
              public.page_audits,
              public.serp_snapshots,
              public.client_service_locations,
              public.dataforseo_configs,
              public.optimization_cycles,
              public.optimization_recommendations,
              public.website_page_assets
  FROM anon;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.profiles, public.user_roles FROM anon;
