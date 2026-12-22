import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface MapMarker {
  lat: number;
  lng: number;
  text: string;
  label: string;
  className: string;
}

/** The measured points on a street map. The plain grid below it says the same without a map. */
export default function RankMap({ markers, name, compact = false }: { markers: MapMarker[]; name: string; compact?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    if (!box.current || markers.length === 0) return;
    setTilesFailed(false);
    const map = L.map(box.current, { scrollWheelZoom: false, zoomSnap: compact ? 0.1 : 1, maxZoom: 19 });
    const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng]));
    const fit = () => {
      const narrow = compact && box.current.clientWidth < 540;
      map.fitBounds(bounds, narrow
        ? { paddingTopLeft: [18, 62], paddingBottomRight: [18, 42], animate: false }
        : { padding: [32, 32], animate: false });
    };
    fit();

    const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      // The site sends no referrer, and OpenStreetMap refuses tiles without one. This sends the site's address only, never the page.
      referrerPolicy: "strict-origin",
    });
    let loaded = false;
    tiles.on("tileload", () => {
      loaded = true;
      setTilesFailed(false);
    });
    tiles.on("tileerror", () => {
      if (!loaded) setTilesFailed(true);
    });
    tiles.addTo(map);

    const markerSize = () => {
      const { clientWidth: w, clientHeight: h } = box.current;
      const space = w < 540 ? Math.min(w - 36, h - 104) : Math.min(w,h) - 64;
      return Math.min(34, Math.max(14, Math.floor(space / Math.max(1, Math.sqrt(markers.length) - 1)) - 3));
    };
    const size = compact
      ? markerSize()
      : markers.length > 81 ? 24 : 34;
    const pins: HTMLDivElement[] = [];
    for (const m of markers) {
      const el = document.createElement("div");
      el.className = `flex h-full w-full items-center justify-center rounded-full border-2 text-xs tabular-nums shadow-md ${m.className}`;
      el.textContent = m.text;
      if (compact) pins.push(el);
      L.marker([m.lat, m.lng], {
        icon: L.divIcon({ html: el, className: "", iconSize: [size, size] }),
        keyboard: false,
      })
        .bindTooltip(m.label)
        .addTo(map);
    }

    const resize = new ResizeObserver(() => {
      map.invalidateSize();
      if (compact) {
        fit();
        const newSize = markerSize();
        for (const pin of pins) {
          pin.style.width = pin.style.height = newSize + "px";
          pin.style.margin = (size - newSize) / 2 + "px";
        }
      }
    });
    resize.observe(box.current);
    return () => {
      resize.disconnect();
      map.remove();
    };
  }, [markers, compact]);

  return (
    <div className="space-y-1">
      {/* isolate keeps the map's own layers below dialogs and menus */}
      <div ref={box} role="region" aria-label={`Map: ${name}`} className="isolate h-[440px] w-full rounded-md border bg-muted" />
      {tilesFailed && <p className="text-xs text-muted-foreground">The street map could not be loaded. The measured points are still correct.</p>}
    </div>
  );
}
