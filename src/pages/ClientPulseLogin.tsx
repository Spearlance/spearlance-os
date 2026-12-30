import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { Button } from "@/design/Primitives";
import { Logo } from "@/components/pulse/ppt/Marks";
import { supabase } from "@/integrations/supabase/client";
import { trackLoginEvent } from "@/hooks/useActivityTracker";
import "./ClientPulseLogin.css";

export function PulseGate({ children }: { children: ReactNode }) {
  return <main className="sl-system pulse-entry">
    <div className="pulse-entry-wrap">
      <div className="pulse-entry-brand"><Logo wordmarkOnly /></div>
      <section className="sl-panel pulse-entry-panel">{children}</section>
      <p className="pulse-entry-footer">Pulse by <strong>Spearlance</strong></p>
    </div>
  </main>;
}

export function PulseLogin() {
  const [reset, setReset] = useState(false);
  const [sent, setSent] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email") || "").trim();
    setBusy(true);
    setError("");
    try {
      if (reset) {
        const result = await supabase.functions.invoke("forgot-password", { body: { email } });
        if (result.error) throw result.error;
        setSent(true);
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email, password: String(fields.get("password") || ""),
        });
        if (error || !data?.user) throw new Error("No session");
        void trackLoginEvent(data.user.id);
        // The existing auth subscription opens the same path, without a redirect.
      }
    } catch {
      setError(reset ? "Couldn’t request a reset. Please try again." :
        "Couldn’t sign in. Check your email and password or reset your password.");
    } finally {
      setBusy(false);
    }
  };
  return <PulseGate>
    <h1>{reset ? sent ? "Check your email" : "Reset your password" : "Sign in to Pulse"}</h1>
    <p className="sl-note">{reset ? sent ? "If this address has access, you’ll receive a reset link. Come back here to sign in after updating your password." :
      "Enter the email you use for Pulse." : "Use the email address connected to your dashboard."}</p>
    {!sent && <form onSubmit={submit}>
      <label htmlFor="pulse-email">Email address</label>
      <input id="pulse-email" type="email" name="email" autoComplete="username" autoCapitalize="none" required />
      {!reset && <>
        <label htmlFor="pulse-password">Password</label>
        <div className="pulse-password">
          <input id="pulse-password" type={show ? "text" : "password"} name="password" autoComplete="current-password" required />
          <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}>
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? "Please wait…" : reset ? "Send reset link" : "Sign in"}<ArrowRight size={17} /></Button>
    </form>}
    <button type="button" className="pulse-entry-link" disabled={busy} onClick={() => {
      setError(""); setShow(false); setSent(false); setReset(!reset);
    }}>{reset ? "Back to sign in" : "Forgot password?"}</button>
  </PulseGate>;
}
