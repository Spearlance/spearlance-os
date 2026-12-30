import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useNameGridArea } from "@/hooks/useLocalSeo";
import type { LocalRankRun } from "@/lib/fulfillment/localSeo";
import { fulfillmentErrorMessage } from "@/lib/fulfillment/work";
import { linkButton } from "./common";

/** Names the place a grid is centred on. Every run with the same centre shows the name. */
export function GridAreaName({ clientId, run }: { clientId: string | undefined; run: LocalRankRun }) {
  const save = useNameGridArea(clientId);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(run.area_name ?? "");

  if (!editing) {
    return (
      <button type="button" onClick={() => setEditing(true)} className={`${linkButton} self-start text-sm`}>
        {run.area_name ? "Rename location" : "Name this location"}
      </button>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      { client_id: clientId, run_id: run.id, area_name: name.trim() },
      {
        onSuccess: () => {
          setEditing(false);
          toast.success("Location named. Every grid with this centre shows it.");
        },
        onError: (error) => toast.error(fulfillmentErrorMessage(error)),
      },
    );
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <Input
        aria-label="Location name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={80}
        placeholder="Jacksonville, FL"
        className="h-9 w-64"
        autoFocus
      />
      <Button type="submit" size="sm" disabled={save.isPending || !name.trim()}>
        Save
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={save.isPending} onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </form>
  );
}
