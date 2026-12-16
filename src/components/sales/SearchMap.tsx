import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { credit, currentImage, nearbyLabels, type MapImage } from "@/lib/sales/mapImage";
import { locationsFromGrid, rankedSites } from "@/lib/sales/locations";
import type { Prospect } from "@/lib/sales/types";

export function GridInput({ onChange }: { onChange: (value: string) => void }) {
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  return <details className="rounded-lg border bg-muted/30 p-3 text-sm">
    <summary className="cursor-pointer font-medium">Use a measured center and grid spacing</summary>
    <p className="mt-2 text-muted-foreground">Only use the exact center and spacing used by the SpearlanceOS 3×3 check. This fills the coordinates in northwest-to-southeast order.</p>
    <div className="my-3 grid gap-2 sm:grid-cols-3">
      <label>Center latitude<Input type="number" step="any" value={lat} onChange={e => setLat(e.target.value)} /></label>
      <label>Center longitude<Input type="number" step="any" value={lng} onChange={e => setLng(e.target.value)} /></label>
      <label>Spacing (meters)<Input type="number" min="100" max="10000" value={step} onChange={e => setStep(e.target.value)} /></label>
    </div>
    <Button size="sm" variant="outline" disabled={!lat || !lng || !step} onClick={() => {
      try {
        onChange(locationsFromGrid(Number(lat), Number(lng), Number(step)));
        setError("");
      } catch (e) {
        setError((e as Error).message);
      }
    }}>Fill nine coordinates</Button>
    {error && <p role="alert" className="mt-2 text-destructive">{error}</p>}
  </details>;
}

type Props = {
  prospect: Prospect;
  image?: MapImage;
  onReady: (image: MapImage) => void;
};

// Parent keys this component by the exact measured points, so stale work is cancelled.
export function SearchMap({ prospect, image, onReady }: Props) {
  const pending = useRef<AbortController>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => pending.current?.abort(), []);
  const points = rankedSites(prospect.map_coordinates, prospect.maps);
  async function draw() {
    if (busy || !points) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      const { renderMap } = await import("@/lib/sales/renderMap");
      const rendered = await renderMap(points, controller.signal);
      if (!controller.signal.aborted) onReady(rendered);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error && e.message.includes("overlap")
        ? e.message : "The street map could not load. Check your connection and WebGL support, then retry. Report download is paused.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <section className="space-y-3 rounded-xl border bg-card p-5 text-sm">
    <h2 className="text-base font-semibold">Google Maps rank by search location</h2>
    {currentImage(prospect, image) ?
      <figure className="space-y-2">
        <img className="w-full rounded-md border" alt={nearbyLabels(prospect)} src={image.png} />
        <figcaption className="space-y-1">
          <p>Green 1–3 · Amber 4–10 · Red 11–100 · X outside the top 100</p>
          <p className="text-xs text-muted-foreground">{credit}</p>
        </figcaption>
      </figure> : points ? <>
        <p className="text-muted-foreground">Load the street map for these nine points. The map will be included in the downloaded report.</p>
        <Button variant="outline" onClick={draw} disabled={busy}><MapPin />{busy ? "Loading map…" : "Preview map"}</Button>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </> : <p className="text-muted-foreground">Add nine distinct local coordinates and the corresponding Google Maps ranks in Search results.</p>}
  </section>;
}
