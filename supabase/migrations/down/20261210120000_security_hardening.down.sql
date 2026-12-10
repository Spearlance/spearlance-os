-- Down for gated/20261210120000_security_hardening.sql.
-- Restores the previous (insecure) behaviour exactly. Use only to recover
-- from a breakage, then fix forward.

-- E
GRANT ALL ON public.website_pages, public.page_audits, public.serp_snapshots,
             public.client_service_locations, public.dataforseo_configs,
             public.optimization_cycles, public.optimization_recommendations,
             public.website_page_assets
  TO anon;
GRANT INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.profiles, public.user_roles TO anon;

-- D
DROP POLICY IF EXISTS "Users can view page assets" ON public.website_page_assets;
CREATE POLICY "Users can view page assets" ON public.website_page_assets FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Users can insert page assets" ON public.website_page_assets;
CREATE POLICY "Users can insert page assets" ON public.website_page_assets FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Users can delete page assets" ON public.website_page_assets;
CREATE POLICY "Users can delete page assets" ON public.website_page_assets FOR DELETE TO authenticated USING (true);
DROP FUNCTION IF EXISTS public.can_access_build_page(uuid, uuid);

-- C
DROP POLICY IF EXISTS "Service role can manage pages" ON public.website_pages;
CREATE POLICY "Service role can manage pages" ON public.website_pages FOR ALL USING (true);
DROP POLICY IF EXISTS "Service role can manage page_audits" ON public.page_audits;
CREATE POLICY "Service role can manage page_audits" ON public.page_audits FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role can manage serp_snapshots" ON public.serp_snapshots;
CREATE POLICY "Service role can manage serp_snapshots" ON public.serp_snapshots FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role can manage client_service_locations" ON public.client_service_locations;
CREATE POLICY "Service role can manage client_service_locations" ON public.client_service_locations FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role can manage dataforseo_configs" ON public.dataforseo_configs;
CREATE POLICY "Service role can manage dataforseo_configs" ON public.dataforseo_configs FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role can manage optimization_cycles" ON public.optimization_cycles;
CREATE POLICY "Service role can manage optimization_cycles" ON public.optimization_cycles FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role can manage optimization_recommendations" ON public.optimization_recommendations;
CREATE POLICY "Service role can manage optimization_recommendations" ON public.optimization_recommendations FOR ALL USING (true) WITH CHECK (true);

-- B
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);
DROP TRIGGER IF EXISTS profiles_guard_privileged_columns ON public.profiles;
DROP FUNCTION IF EXISTS public.profiles_guard_privileged_columns();

-- A
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  INSERT INTO public.profiles (id, name, email, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'name', NEW.email),
    NEW.email,
    COALESCE((NEW.raw_user_meta_data->>'role')::app_role, 'client')
  );

  INSERT INTO public.user_roles (user_id, role)
  VALUES (
    NEW.id,
    COALESCE((NEW.raw_user_meta_data->>'role')::app_role, 'client')
  );

  RETURN NEW;
END;
$$;
