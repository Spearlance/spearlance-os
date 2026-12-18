import { describe, expect, it } from "vitest";
import { gridSpots } from "../../../supabase/functions/_shared/fulfillment/localRankGrid";
import { formatLocations, locationsFromGrid, nearbyContrast, parseLocations, rankedSites } from "./locations";

const points = gridSpots(3, 1600, 43.207, -71.5376).map(({ lat, lng }) => ({ lat, lng }));
const lines = formatLocations(points).split("\n");
const raw = lines.join("\n");
const ranks = "1,2,3,4,X,6,7,8,100";

describe("sales search locations", () => {
  it("generates the same nine northern-first positions as the collector", () => {
    expect(parseLocations(locationsFromGrid(43.207, -71.5376, 1600))).toEqual(points);
    expect(points[0].lat).toBeGreaterThan(points[4].lat);
    expect(points[0].lng).toBeLessThan(points[4].lng);
    expect(points[4]).toEqual({ lat: 43.207, lng: -71.5376 });
    expect(parseLocations(locationsFromGrid(0, 0, 100))).toHaveLength(9);
    expect(parseLocations(locationsFromGrid(-30, 150, 10000))).toHaveLength(9);
  });

  it("keeps irregular points in source order and accepts signed decimal pairs, spaces and CRLF", () => {
    const first = { lat: 43.201234567, lng: -71.501 };
    const input = [" +43.201234567 , -71.501 ", ...lines.slice(1).reverse()].join("\r\n");
    const sites = rankedSites("\n" + input + "\n", " 1, 2,3,4, X ,6,7,8,100 ");
    expect(sites?.[0]).toEqual({ ...first, rank: 1 });
    expect(sites?.[1]).toEqual({ ...points[8], rank: 2 });
    expect(sites?.[4]?.rank).toBeNull();
    expect(sites?.[8]).toEqual({ ...points[1], rank: 100 });
    expect(formatLocations([{ lat: 1e-7, lng: -1e-8 }])).toBe("0.0000001,-0.00000001");
  });

  it("accepts exact limits but rejects excess span and out-of-bounds points", () => {
    const edge = Array.from({ length: 9 }, (_, i) => ({ lat: 83 + i % 3, lng: 178 + Math.floor(i / 3) }));
    expect(parseLocations(formatLocations(edge))).toEqual(edge);
    for (const bad of [{lat: 82.99, lng: 178}, {lat: 83, lng: 177.99}, {lat: 85.1, lng: 178}, {lat: 83, lng: 180.1}]) {
      expect(parseLocations(formatLocations([bad, ...edge.slice(1)]))).toBeNull();
    }
  });

  it("rejects duplicate, incomplete, extra, non-decimal and missing positions", () => {
    for (const pair of ["", "43", "43, ", ",-71", "43,-71,0", "43e0,-71", "43,0x47",
      "Infinity,-71", "NaN,-71", "abc", "+43.2070,-71.537600"]) {
      expect(parseLocations([lines[0], pair, ...lines.slice(2)].join("\n"))).toBeNull();
    }
    expect(parseLocations(lines.slice(1).join("\n"))).toBeNull();
    expect(parseLocations(raw + "\n43,-71")).toBeNull();
    expect(rankedSites("", ranks)).toBeNull();
  });

  it("rejects straight-line samples even with decimal rounding noise", () => {
    const sequence = Array.from({ length: 9 }, (_, i) => i * 0.01);
    for (const [x, y] of [[0,1], [1,0], [1,2]]) {
      expect(parseLocations(formatLocations(sequence.map(i => ({ lat: 43 + i*x, lng: -71 + i*y }))))).toBeNull();
    }
  });

  it("rejects missing, extra, invalid or unmeasured ranks", () => {
    for (const bad of ["", ranks + ",1", ranks.slice(2), ...["", "0", "101", "x", "1e1", "-1", "01", "10.5"].map(v => ranks.replace("X", v))]) {
      expect(rankedSites(raw, bad)).toBeNull();
    }
  });

  it("rejects invalid centers, out-of-range spacing and grids crossing the map limits", () => {
    expect(() => locationsFromGrid(NaN, 0, 1000)).toThrow(/latitude/);
    expect(() => locationsFromGrid(0, -181, 1000)).toThrow(/longitude/);
    for (const bad of [99, 10001, NaN, Infinity]) {
      expect(() => locationsFromGrid(0, 0, bad)).toThrow(/spacing/);
    }
    expect(() => locationsFromGrid(85, 0, 1000)).toThrow(/bounds/);
    expect(() => locationsFromGrid(0, 180, 1000)).toThrow(/bounds/);
  });
});

describe("nearby search contrasts", () => {
  const coords = locationsFromGrid(43.2022, -71.539, 1400);
  const sites = rankedSites(coords, "1,4,8,9,10,3,X,11,13")!;

  it("finds the closest top-three and outside-ten pair from coordinates, regardless of row order", () => {
    for (const points of [sites, [...sites].reverse()]) {
      const pair = nearbyContrast(points);
      expect(pair).toMatchObject({ high: 3, low: 13, direction: "south" });
      expect(pair?.miles).toBeCloseTo(0.87, 2);
    }
  });

  it("uses east-west distance at the actual latitude and avoids inventing directions on a diagonal", () => {
    const a = { lat: 60, lng: 10, rank: 2 };
    const b = { lat: 60, lng: 10.02, rank: 12 };
    const c = { lat: 60.01, lng: 10.02, rank: 17 };
    expect(nearbyContrast([a, b])).toMatchObject({ direction: "east" });
    expect(nearbyContrast([a, b])?.miles).toBeCloseTo(0.69, 2);
    expect(nearbyContrast([a, c])?.direction).toBe("away");
  });

  it("never uses an unknown position, a distant point or a negligible gap for the contrast", () => {
    expect(nearbyContrast(rankedSites(coords, "1,4,4,4,4,4,X,5,6")!)).toBeUndefined();
    expect(nearbyContrast(rankedSites(locationsFromGrid(43, -71, 10000), "1,4,8,9,10,3,X,11,13")!)).toBeUndefined();
  });
});
