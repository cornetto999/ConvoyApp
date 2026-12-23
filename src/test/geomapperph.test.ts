import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { sampleDensity, type Inventory, type Project } from "@/geomapperph/data";
import { groups, urbanStyle } from "@/geomapperph/style";
import type { FeatureCollection, MultiPolygon, Point } from "geojson";

function read<T>(name: string): T {
  return JSON.parse(readFileSync("public/geomapperph/" + name, "utf8"));
}
const inventory = read<Inventory>("inventory.json");
const project: Project = {
  ...inventory,
  areas: read("barangays.geojson"),
  roads: read("roads.geojson"),
  byId: new Map(inventory.buildings.map(b => [b.fid, b])),
};

describe("Gitagum density", () => {
  it("compares mapped points in the same area independently of zoom and tile clipping", () => {
    const sample = sampleDensity(project.buildings, project.center);
    expect(sample.count).toBeGreaterThan(0);
    expect(sample.count).toBeLessThan(project.buildings.length);
    expect(sample.perHa).toBeCloseTo(sample.count / (Math.PI * 2.25));
    expect(sampleDensity([], project.center).perHa).toBe(0);
  });
});

describe("Gitagum data contract", () => {
  it("loads each polygon once under its source ID and inside its indexed bounds", () => {
    const ids = new Set<number>();
    for (const { path, bounds: [w, s, e, n] } of project.chunks) {
      for (const f of read<FeatureCollection<MultiPolygon>>(path).features) {
        expect(f.geometry.type).toBe("MultiPolygon");
        const id = Number(f.id);
        expect(ids.has(id)).toBe(false);
        ids.add(id);
        const record = project.byId.get(id);
        expect(record.sqm).toBeGreaterThan(0);
        const [x, y] = record.center;
        expect(x >= w && x <= e && y >= s && y <= n).toBe(true);
      }
    }
    expect(ids.size).toBe(project.buildings.length);
    expect(new Set(project.buildings.map(b => b.id)).size).toBe(ids.size);
    expect(project.areas.features).toHaveLength(11);
  });
  it("keeps roads in Gitagum and derives junctions only from real road vertices", () => {
    const vertices = project.roads.features.flatMap(f => f.geometry.coordinates.flat());
    expect(vertices.every(([x, y]) => x > 124 && x < 125 && y > 8 && y < 9)).toBe(true);
    const locations = new Set(vertices.map(v => v.join()));
    const junctions = read<FeatureCollection<Point>>("junctions.geojson").features;
    expect(junctions.length).toBeGreaterThan(0);
    for (const f of junctions) {
      expect(locations.has(f.geometry.coordinates.join())).toBe(true);
      expect(f.properties.arms).toBeGreaterThanOrEqual(3);
    }
  });
  it("validates both the project-only style and the optional CARTO context", () => {
    const offline = urbanStyle(project);
    const online = urbanStyle({ ...project, basemap: { type: "vector", tiles: [] } });
    for (const style of [offline, online]) {
      expect(validateStyleMin(style).map(e => e.message)).toEqual([]);
      const volumes = style.layers.filter(l => l.type === "fill-extrusion" && l.source === "inventory");
      expect(volumes).toHaveLength(1);
      expect(volumes[0].layout.visibility).toBe("none");
    }
    const ids = online.layers.map(l => l.id);
    for (const layer of Object.values(groups).flat()) expect(ids).toContain(layer);
  });
});
