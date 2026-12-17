import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";

interface Client {
  id: string;
  name: string;
  status: string;
  website_url?: string;
  oviond_url?: string;
  drive_folder_url?: string;
  canva_folder_url?: string;
  logo_url?: string;
  account_type?: string;
  billing_method?: 'stripe' | 'direct' | 'free';
  trial_start_date?: string;
  trial_end_date?: string;
  subscription_status?: string;
  company_name?: string;
  stripe_customer_id?: string;
  stripe_subscription_id?: string;
  stripe_plan_name?: string;
  billing_plan_id?: string;
  timezone?: string;
  site_id?: string;
  website_unlocked?: boolean;
  grace_period_end?: string;
  access_locked?: boolean;
  billing_plans?: {
    name: string;
    price_monthly: number;
    max_team_members: number | null;
  };
}

interface ClientContextType {
  userId: string | null;
  isAdmin: boolean;
  /** An arbitrary first account is useful for navigation but insufficient for chat. */
  selectionConfirmed: boolean;
  selectedClient: Client | null;
  setSelectedClient: (client: Client | null) => void;
  clients: Client[];
  loading: boolean;
  refreshClients: () => Promise<void>;
}

const ClientContext = createContext<ClientContextType | undefined>(undefined);

const selectionKey = (userId: string) => `selectedClient:v2:${userId}`;

export const ClientProvider = ({ children }: { children: ReactNode }) => {
  const [userId, setUserId] = useState<string | null>(null);
  const [adminProfile, setAdminProfile] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [choice, setChoice] = useState<{ id: string | null; confirmed: boolean } | null>(null);
  const request = useRef(0);
  const identity = useRef<string | null>(null);

  const setSelectedClient = (client: Client | null) => {
    if (!userId || userId !== identity.current || (client && !clients.some(c => c.id === client.id))) return;
    setChoice({ id: client?.id ?? null, confirmed: !!client });
    try {
      if (client) sessionStorage.setItem(selectionKey(userId), client.id);
      else sessionStorage.removeItem(selectionKey(userId));
    } catch { /* Storage may be unavailable. Keep the in-memory selection. */ }
  };

  const refreshClients = useCallback(async () => {
    const generation = ++request.current;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (generation !== request.current) return;
      if (!user) throw new Error('No user');
      if (identity.current !== user.id) {
        identity.current = user.id;
        setClients([]);
        setChoice(null);
        setUserId(null);
        setLoading(true);
      }

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('role, associated_client_ids')
        .eq('id', user.id)
        .maybeSingle();

      if (profileError || !profile) throw new Error('Profile unavailable');
      let query = supabase.from('clients').select(`
        *,
        billing_plans(name, price_monthly, max_team_members)
      `).order('name');

      if (profile.role !== 'admin') {
        query = query.in('id', profile.associated_client_ids ?? []);
      }

      const { data, error } = await query;
      if (generation !== request.current) return;
      if (error) throw error;
      const accounts = (data ?? []) as Client[];
      let savedId: string | null = null;
      try { savedId = sessionStorage.getItem(selectionKey(user.id)); } catch { /* no restoration */ }

      setClients(accounts);
      setUserId(user.id);
      setAdminProfile(profile.role === 'admin');
      setChoice(current => {
        // An explicit switch during refresh wins. Never confirm a fallback after revocation.
        if (current && (!current.id || accounts.some(c => c.id === current.id))) return current;
        const saved = !current && accounts.find(c => c.id === savedId);
        return {
          id: saved ? saved.id : accounts[0]?.id ?? null,
          confirmed: !!saved || (!current && !savedId && accounts.length === 1),
        };
      });
    } catch {
      if (generation !== request.current) return;
      setClients([]);
      setChoice(null);
      setUserId(null);
      console.error('Client access could not be verified.');
    } finally {
      if (generation === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshClients();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const next = session?.user.id ?? null;
      if (event === 'INITIAL_SESSION' || (next && next === identity.current)) return;
      ++request.current;
      clearTimeout(timer);
      identity.current = next;
      setUserId(null);
      setClients([]);
      setChoice(null);
      setLoading(!!next);
      // Supabase auth listeners run under its lock. Revalidate outside it.
      if (next) timer = setTimeout(refreshClients, 0);
    });
    return () => {
      ++request.current;
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [refreshClients]);

  const selectedClient = clients.find(c => c.id === choice?.id) ?? null;
  return (
    <ClientContext.Provider value={{
      userId, isAdmin: !!userId && adminProfile, clients, selectedClient, setSelectedClient, loading, refreshClients,
      selectionConfirmed: !!selectedClient && !!choice?.confirmed,
    }}>
      {children}
    </ClientContext.Provider>
  );
};

export const useClient = () => {
  const context = useContext(ClientContext);
  if (context === undefined) {
    throw new Error("useClient must be used within a ClientProvider");
  }
  return context;
};
