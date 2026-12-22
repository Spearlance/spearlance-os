import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useFeatureFlags } from "@/contexts/FeatureFlagContext";
import { SalesWorkspace } from "@/components/sales/SalesWorkspace";

function AdminSales() {
  const [access, setAccess] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let sessionId: string | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session || (sessionId && sessionId !== session.user.id)) {
        active = false;
        setAccess("");
      } else {
        sessionId = session.user.id;
      }
    });
    async function checkAccess() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!active || !user || (sessionId && user.id !== sessionId)) return "";
      sessionId = user.id;
      const { data } = await supabase.rpc("has_role", { _role: "admin", _user_id: user.id });
      return data === true ? user.id : "";
    }
    checkAccess().catch(() => "").then(id => { if (active) setAccess(id); });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);
  if (access === null) return <p role="status">Checking access…</p>;
  return access ? <SalesWorkspace key={access} /> : <Navigate to="/" replace />;
}

export default function Sales() {
  const { isEnabled, isLoading } = useFeatureFlags();
  if (isLoading) return <p role="status">Loading…</p>;
  return isEnabled("outbound_sales") ? <AdminSales /> : <Navigate to="/" replace />;
}
