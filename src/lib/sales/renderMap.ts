import { Map as StreetMap, LngLatBounds } from "maplibre-gl";
import type { SiteRank } from "./locations";
import { pinColor, type MapImage } from "./mapImage";

const width = 540;
const height = 404;

// Render only the selected view. The downloaded report contains a flattened
// image and never contacts the map provider or needs a WebGL context.
function snapshot(map: StreetMap, points: SiteRank[]) {
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable.");
  ctx.scale(2, 2);
  ctx.drawImage(map.getCanvas(), 0, 0, width, height);
  const pixels = points.map(pt => map.project([pt.lng, pt.lat]));
  const radius = 19;
  pixels.forEach(({ x, y }, i) => {
    if (Math.min(x, y, width - x, height - y) < radius ||
        pixels.slice(0, i).some(pt => Math.hypot(x - pt.x, y - pt.y) < radius * 2 + 2)) {
      throw new Error("These points overlap at report size. Check the search coordinates.");
    }
    const { rank } = points[i];
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.shadowColor = "rgba(15,30,40,.4)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = pinColor(rank);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "white";
    ctx.stroke();
    ctx.fillStyle = "white";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold " + (rank === 100 ? 16 : 20) + "px system-ui, sans-serif";
    ctx.fillText(String(rank ?? "X"), x, y);
  });

  // Horizontal distance across 90 pixels at the map's center latitude.
  const distance = map.unproject([225, 202]).distanceTo(map.unproject([315, 202]));
  const units = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];
  const miles = units.filter(value => value * 1609.344 <= distance).pop();
  if (miles) {
    const length = 90 * miles * 1609.344 / distance;
    ctx.fillStyle = "rgba(255,255,255,.94)";
    ctx.fillRect(6, height - 32, 108, 26);
    ctx.fillStyle = "#1a2d35";
    ctx.textAlign = "left";
    ctx.font = "bold 13px system-ui, sans-serif";
    ctx.fillText(miles + " mi", 13, height - 21);
    ctx.fillRect(13, height - 12, length, 2);
  }
  return canvas.toDataURL("image/png");
}

export async function renderMap(points: SiteRank[], signal: AbortSignal): Promise<MapImage> {
  if (signal.aborted) throw new Error("Cancelled.");
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;left:-2000px;top:0;width:540px;height:404px;overflow:hidden";
  document.body.appendChild(box);
  const bounds = new LngLatBounds();
  for (const pt of points) bounds.extend([pt.lng, pt.lat]);
  let map: StreetMap | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel = () => {};
  try {
    const view = new StreetMap({
      container: box,
      style: "https://tiles.openfreemap.org/styles/positron",
      bounds,
      fitBoundsOptions: { padding: 62, maxZoom: 17 },
      interactive: false,
      trackResize: false,
      fadeDuration: 0,
      attributionControl: false,
      pixelRatio: 2,
      canvasContextAttributes: { preserveDrawingBuffer: true },
      transformRequest(url) {
        if (new URL(url).origin !== "https://tiles.openfreemap.org") throw new Error("Unknown map host.");
        return { url, credentials: "same-origin", referrerPolicy: "no-referrer" };
      },
    });
    map = view;
    await new Promise<void>((resolve, reject) => {
      cancel = () => reject(new Error("Cancelled."));
      signal.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(() => reject(new Error("Map timed out.")), 35000);
      view.once("error", () => reject(new Error("Map data unavailable.")));
      view.once("idle", () => {
        if (view.loaded() && view.areTilesLoaded() && view.queryRenderedFeatures().length) resolve();
        else reject(new Error("Incomplete map."));
      });
    });
    return { key: JSON.stringify(points), png: snapshot(view, points) };
  } finally {
    signal.removeEventListener("abort", cancel);
    clearTimeout(timer);
    map?.remove();
    box.remove();
  }
}
