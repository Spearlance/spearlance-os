import { useCallback, useEffect, useState } from "react";
import { Loader2, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { PLACE_ID_FINDER_URL, PLACE_ID_PROBLEM, isPlaceId } from "@/lib/clientLocations";

interface PlaceRow {
  /** null = the client has no location yet; saving creates the main one. */
  id: string | null;
  label: string;
  saved: string;
  value: string;
}

/**
 * The Google Place ID of each of the client's locations. It is stored on
 * client_locations, the same record the Locations card edits, and saves on its
 * own rather than with the dialog's form.
 */
export function GooglePlaceIdSection({ clientId }: { clientId: string }) {
  const [rows, setRows] = useState<PlaceRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from("client_locations")
      .select("id, label, google_place_id")
      .eq("client_id", clientId)
      .order("is_primary", { ascending: false })
      .order("label");
    if (error) {
      setFailed(true);
      return;
    }
    const found = (data ?? []).map((r) => ({
      id: r.id as string | null,
      label: r.label,
      saved: r.google_place_id ?? "",
      value: r.google_place_id ?? "",
    }));
    setRows(found.length ? found : [{ id: null, label: "Main location", saved: "", value: "" }]);
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  const changed = (rows ?? []).filter((r) => r.value.trim() !== r.saved);

  const save = async () => {
    if (saving || !changed.length) return;
    if (changed.some((r) => r.value.trim() && !isPlaceId(r.value))) {
      toast.error("Can't save the Place ID", { description: PLACE_ID_PROBLEM });
      return;
    }
    setSaving(true);
    for (const row of changed) {
      const google_place_id = row.value.trim() || null;
      const { error } = row.id
        ? await supabase.from("client_locations").update({ google_place_id }).eq("id", row.id)
        : await supabase.from("client_locations").insert({ client_id: clientId, label: row.label, google_place_id });
      if (error) {
        setSaving(false);
        toast.error("Couldn't save the Place ID", { description: error.message });
        return;
      }
    }
    await load();
    setSaving(false);
    toast.success("Google Place ID saved");
  };

  return (
    <div className="space-y-4 p-4 border rounded-lg bg-muted/30">
      <div>
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <MapPin className="h-4 w-4" />
          Google Business Profile
        </h3>
        <p className="text-xs text-muted-foreground mt-1">
          The Place ID identifies the exact Google listing. Local rank grids use it to find the business.{" "}
          <a href={PLACE_ID_FINDER_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            Find it on Google
          </a>
        </p>
      </div>
      {failed ? (
        <div className="flex items-center gap-2 text-sm" role="alert">
          The Place ID could not be loaded.
          <Button type="button" variant="outline" size="sm" onClick={load}>
            Try again
          </Button>
        </div>
      ) : !rows ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-label="Loading the Place ID" />
      ) : (
        <>
          {rows.map((row, index) => {
            const inputId = `place-id-${row.id ?? "new"}`;
            return (
              <div key={inputId} className="space-y-1.5">
                <Label htmlFor={inputId}>Google Place ID{rows.length > 1 ? `: ${row.label}` : ""}</Label>
                <Input
                  id={inputId}
                  value={row.value}
                  placeholder="ChIJ…"
                  autoComplete="off"
                  className="font-mono text-xs"
                  disabled={saving}
                  onChange={(e) => setRows(rows.map((r, i) => (i === index ? { ...r, value: e.target.value } : r)))}
                  onKeyDown={(e) => {
                    // Enter saves this section, not the whole client form around it.
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    save();
                  }}
                />
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" onClick={save} disabled={saving || !changed.length}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save Place ID
          </Button>
        </>
      )}
    </div>
  );
}
