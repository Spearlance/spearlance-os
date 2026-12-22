import { describe, expect, it } from "vitest";
import { projectGrid, checkedGrid } from "./grids";
import { buildReport, initialSettings } from "./model";
import { sampleData } from "./sample";

describe("Pulse rank grids", () => {
  const raw = [1, null, 4, 3].map((maps_position,i) => ({
    row_index: Math.floor(i/2), col_index: i%2, maps_position,
    lat: 26.712376 - Math.floor(i/2) * .01, lng: -80.11455 + (i%2)*.01, run_id:"internal",
  }));
  it("orders points spatially, rounds locations, and preserves measured misses", () => {
    const grid = projectGrid(2,2,[...raw].reverse(),2);
    expect(grid.cells.map(c => c[2])).toEqual([1,null,4,3]);
    expect(grid.cells[0][0]).toBe(26.712);
    expect(JSON.stringify(grid)).not.toContain("internal");
  });
  it("rejects missing, duplicated, invalid and inconsistent readings", () => {
    expect(projectGrid(2,2,raw.slice(0,3),2)).toBeUndefined();
    expect(projectGrid(2,2,[...raw.slice(0,3),raw[1]],1)).toBeUndefined();
    expect(projectGrid(2,2,raw.map(r => ({...r,lat:91})),2)).toBeUndefined();
    expect(projectGrid(2,2,raw,3)).toBeUndefined();
    expect(checkedGrid(undefined,4,2)).toBeUndefined();
  });
  it("shares only the measured fields for enabled Maps reports", () => {
    const report = buildReport("Clinic", sampleData, initialSettings);
    const maps = report.data.ranks.filter(r => r.channel === "Maps");
    expect(maps).toHaveLength(2);
    for (const r of maps) expect(r.grid.cells.length).toBe(25);
    expect(report.data.ranks.find(r => r.channel === "Search")?.grid).toBeUndefined();
    expect(buildReport("Clinic", sampleData, { ...initialSettings, sections: ["Strategy"] }).data.ranks).toEqual([]);
  });
});
