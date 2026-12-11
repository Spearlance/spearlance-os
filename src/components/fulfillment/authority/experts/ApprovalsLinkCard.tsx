import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { fulfillmentClientQueryKey } from "@/hooks/useFulfillmentEdits";
import { callFulfillmentApi } from "@/hooks/useTaskLifecycle";
import { editError } from "@/lib/fulfillment/edits";
import { formatDateTime } from "@/lib/fulfillment/work";
import { InlineError } from "../../work/badges";
import { Section } from "../../shared/DetailPanel";
import { useEditScope } from "../../shared/edit/scope";

/** What the card learns about a link. The token and the setup code are NOT part of it: they are fetched only to copy or show. */
export interface LinkStatus {
  exists: boolean;
  lastUsedAt: string | null;
  useCount: number;
  passwordSet: boolean;
  passwordSetAt: string | null;
  lastSigninAt: string | null;
  failedAttempts: number;
  lockedUntil: string | null;
  hasSetupCode: boolean;
}

interface RawLink {
  token?: string | null;
  setup_code?: string | null;
  last_used_at?: string | null;
  use_count?: number | null;
  password_set?: boolean;
  password_set_at?: string | null;
  last_signin_at?: string | null;
  failed_attempts?: number | null;
  locked_until?: string | null;
}
type LinkReply = { link: RawLink | null };

/** Keeps only what is safe to hold: the secrets are dropped before anything is stored. */
export function toStatus(reply: LinkReply | null | undefined): LinkStatus {
  const l = reply?.link;
  if (!l) {
    return { exists: false, lastUsedAt: null, useCount: 0, passwordSet: false, passwordSetAt: null, lastSigninAt: null, failedAttempts: 0, lockedUntil: null, hasSetupCode: false };
  }
  return {
    exists: true,
    lastUsedAt: l.last_used_at ?? null,
    useCount: Number(l.use_count ?? 0),
    passwordSet: l.password_set === true,
    passwordSetAt: l.password_set_at ?? null,
    lastSigninAt: l.last_signin_at ?? null,
    failedAttempts: Number(l.failed_attempts ?? 0),
    lockedUntil: l.locked_until ?? null,
    hasSetupCode: typeof l.setup_code === "string" && l.setup_code.length > 0,
  };
}

const linkKey = (clientId: string | undefined, entityId: string) => [...fulfillmentClientQueryKey(clientId), "portal-link", entityId] as const;
const SHOW_SECONDS = 60;

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The expert's private approvals link, for admins and account managers. Nothing here renders or logs
 * the link: it is fetched only at the moment of copying, put on the clipboard and dropped. The
 * one-time setup code is shown for a minute when asked for, and only until the expert has chosen a password.
 */
export function ApprovalsLinkCard({ entityId, expertName }: { entityId: string; expertName: string }) {
  const { clientId, canEdit } = useEditScope();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<"replace" | "reset" | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearCode = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setCode(null);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const status = useQuery({
    queryKey: linkKey(clientId, entityId),
    queryFn: async () => toStatus(await callFulfillmentApi<LinkReply>("get_expert_portal_link", { client_id: clientId, entity_id: entityId })),
    enabled: canEdit && !!clientId,
    staleTime: 15 * 1000,
  });
  const input = { client_id: clientId, entity_id: entityId };
  const refresh = () => queryClient.invalidateQueries({ queryKey: linkKey(clientId, entityId) });

  const copyLink = useMutation({
    mutationFn: async () => {
      const reply = await callFulfillmentApi<LinkReply>("get_expert_portal_link", input);
      const token = reply.link?.token;
      if (!token) throw new Error("no link");
      if (!(await copy(`${window.location.origin}/expert#${token}`))) throw new Error("clipboard");
    },
    onSuccess: () => toast.success("Link copied. Send it separately from the setup code."),
    onError: (e) => toast.error(e instanceof Error && e.message === "clipboard" ? "The link could not be copied. Check that your browser allows it." : editError(e).message),
  });
  const showCode = useMutation({
    mutationFn: async () => {
      const reply = await callFulfillmentApi<LinkReply>("get_expert_portal_link", input);
      return reply.link?.setup_code ?? null;
    },
    onSuccess: (c) => {
      if (timer.current) clearTimeout(timer.current);
      setCode(c);
      if (c) timer.current = setTimeout(clearCode, SHOW_SECONDS * 1000);
      else toast.info("The expert has already chosen a password, so there is no setup code.");
      refresh();
    },
    onError: (e) => toast.error(editError(e).message),
  });
  const replace = useMutation({
    mutationFn: () => callFulfillmentApi<LinkReply>("regenerate_expert_portal_link", input),
    onSuccess: () => {
      clearCode();
      toast.success("A new link was made. The old link no longer works.");
      refresh();
    },
    onError: (e) => toast.error(editError(e).message),
    onSettled: () => setConfirm(null),
  });
  const reset = useMutation({
    mutationFn: () => callFulfillmentApi<LinkReply>("reset_expert_portal_password", input),
    onSuccess: () => {
      clearCode();
      toast.success("The password was cleared. Send the expert the new setup code.");
      refresh();
    },
    onError: (e) => toast.error(editError(e).message),
    onSettled: () => setConfirm(null),
  });

  if (!canEdit) return null;
  const s = status.data;
  const busy = copyLink.isPending || showCode.isPending || replace.isPending || reset.isPending;

  return (
    <Section title="Approvals link">
      <p className="text-sm text-muted-foreground">
        {expertName}&apos;s private page. Two things open it: this link and a password the expert chooses with a one-time setup code. Send them separately.
      </p>
      {status.isError && <InlineError message="The link status could not be loaded." />}
      {s && !s.exists && <p className="text-sm">{expertName} has no active link. Replace the link to make one.</p>}
      {s?.exists && (
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          <dt className="text-muted-foreground">Password</dt>
          <dd>{s.passwordSet ? `Set${s.passwordSetAt ? ` on ${formatDateTime(s.passwordSetAt)}` : ""}` : "Not set"}</dd>
          <dt className="text-muted-foreground">Last sign-in</dt>
          <dd>{s.lastSigninAt ? formatDateTime(s.lastSigninAt) : "Never"}</dd>
          <dt className="text-muted-foreground">Last used</dt>
          <dd>{s.lastUsedAt ? `${formatDateTime(s.lastUsedAt)} (${s.useCount} uses)` : "Never"}</dd>
          <dt className="text-muted-foreground">Failed attempts</dt>
          <dd>{s.failedAttempts}</dd>
          <dt className="text-muted-foreground">Locked until</dt>
          <dd>{s.lockedUntil ? formatDateTime(s.lockedUntil) : "Not locked"}</dd>
        </dl>
      )}
      {code && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm" role="status">
          <p className="font-medium">One-time setup code. Send it separately from the link.</p>
          <p className="font-mono text-lg tracking-widest" data-testid="setup-code">{code}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={async () => {
                if (await copy(code)) toast.success("Setup code copied.");
                else toast.error("The setup code could not be copied.");
              }}>
              <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Copy setup code
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={clearCode}>Hide</Button>
          </div>
          <p className="text-xs text-muted-foreground">It hides itself after a minute and stops working once the expert has chosen a password.</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={() => copyLink.mutate()} disabled={busy || !s?.exists}>
          <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Copy link
        </Button>
        {s?.hasSetupCode && (
          <Button type="button" size="sm" variant="outline" onClick={() => showCode.mutate()} disabled={busy}>
            <KeyRound className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Show setup code
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" onClick={() => setConfirm("reset")} disabled={busy || !s?.exists}>
          Reset password
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setConfirm("replace")} disabled={busy}>
          <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Replace link
        </Button>
      </div>

      <AlertDialog open={confirm === "replace"} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace {expertName}&apos;s link?</AlertDialogTitle>
            <AlertDialogDescription>
              The old link stops working at once, the expert is signed out and their password is cleared. You will need to send them the new link and a new setup code.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => replace.mutate()}>Replace link</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirm === "reset"} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset {expertName}&apos;s password?</AlertDialogTitle>
            <AlertDialogDescription>
              The link stays the same. The password is cleared, the expert is signed out everywhere, and a new one-time setup code is made so they can choose a new password.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => reset.mutate()}>Reset password</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
