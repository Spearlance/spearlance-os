import { rankedSites, type SiteRank } from "./locations";
import type { Prospect } from "./types";

export type MapImage = { key: string; png: string };
export const credit = "OpenFreeMap · © OpenMapTiles · Data from OpenStreetMap contributors · openstreetmap.org/copyright";

export function mapKey(p: Prospect) {
  const points = rankedSites(p.map_coordinates, p.maps);
  return points ? JSON.stringify(points) : "";
}

export function currentImage(p: Prospect, image?: MapImage): image is MapImage {
  return !!image?.key && image.key === mapKey(p) && /^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(image.png);
}

export function nearbyLabels(p: Prospect) {
  const points = rankedSites(p.map_coordinates, p.maps);
  return points?.map(point => point.lat.toFixed(5) + ", " + point.lng.toFixed(5)
    + " " + (point.rank === null ? "outside the top 100" : "rank " + point.rank)).join(". ") ?? "";
}

export function pinColor(rank: SiteRank["rank"]) {
  if (rank === null) return "#454f63";
  if (rank <= 3) return "#08764f";
  return rank <= 10 ? "#995700" : "#ad354b";
}
