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
export default function RankMap({ markers, name }: { markers: MapMarker[]; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    if (!box.current || markers.length === 0) return;
    setTilesFailed(false);
    const map = L.map(box.current, { scrollWheelZoom: false });
    map.fitBounds(L.latLngBounds(markers.map((m) => [m.lat, m.lng])), { padding: [32, 32] });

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

    const size = markers.length > 81 ? 24 : 34;
    for (const m of markers) {
      const el = document.createElement("div");
      el.className = `flex h-full w-full items-center justify-center rounded-full border-2 text-xs tabular-nums shadow-md ${m.className}`;
      el.textContent = m.text;
      L.marker([m.lat, m.lng], {
        icon: L.divIcon({ html: el, className: "", iconSize: [size, size] }),
        keyboard: false,
      })
        .bindTooltip(m.label)
        .addTo(map);
    }

    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(box.current);
    return () => {
      resize.disconnect();
      map.remove();
    };
  }, [markers]);

  return (
    <div className="space-y-1">
      {/* isolate keeps the map's own layers below dialogs and menus */}
      <div ref={box} role="region" aria-label={`Map: ${name}`} className="isolate h-[440px] w-full rounded-md border bg-muted" />
      {tilesFailed && <p className="text-xs text-muted-foreground">The street map could not be loaded. The measured points are still correct.</p>}
    </div>
  );
}
