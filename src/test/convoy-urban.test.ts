import { describe, expect, it } from "vitest";
import { createExpression, validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { tileDetails, tileLayers, volumeBase, volumeHeight } from "@/geomapperph/tile-buildings";
import { classify, heightInfo } from "@/geomapperph/data";
import type { StyleSpecification } from "maplibre-gl";

describe("Convoy basemap buildings", () => {
  it("validates the day and night overlays without adding a second footprint source", () => {
    for (const dark of [false, true]) {
      const layers = tileLayers("protomaps", "buildings", 6, true, dark);
      const style: StyleSpecification = { version: 8, glyphs: "https://example.org/{fontstack}/{range}.pbf",
        sources: { protomaps: { type: "vector", tiles: [] } }, layers };
      expect(validateStyleMin(style).map(e => e.message)).toEqual([]);
      const volumes = layers.filter(l => l.type === "fill-extrusion");
      expect(volumes).toHaveLength(1);
      expect(volumes[0]).toMatchObject({ source: "protomaps", "source-layer": "buildings", layout: { visibility: "none" } });
    }
  });

  it("shows the same height in the popup and renderer for tile fields and missing values", () => {
    const expr = createExpression(volumeHeight(9));
    if (expr.result === "error") throw new Error(expr.value[0].message);
    for (const [properties, expected, category] of [
      [{ height: 20, levels: 2, kind_detail: "apartments" }, 20, "Residential"],
      [{ render_height: "16", building: "retail" }, 16, "Commercial"],
      [{ height: -1, "building:levels": "3", "building:use": "school" }, 9.6, "Educational"],
      [{ height: "unknown", levels: 1.5 }, 9, "Unclassified"],
      [{}, 9, "Unclassified"],
    ] as const) {
      const details = tileDetails(properties, 9);
      expect(details).toMatchObject({ height: expected, category });
      expect(expr.value.evaluate({ zoom: 17 }, { type: "Polygon", properties })).toBeCloseTo(details.height);
    }
  });

  it("keeps a building base below its roof throughout the rise", () => {
    const expr = createExpression(volumeBase(6));
    if (expr.result === "error") throw new Error(expr.value[0].message);
    for (const [min_height, expected] of [[-1, 0], [0, 0], [4, 2], [8, 0], [10, 0]]) {
      expect(expr.value.evaluate({ zoom: 17 }, { type: "Polygon", properties: { height: 8, min_height } },
        { convoyRise: 0.5 })).toBe(expected);
    }
  });
});

describe("GeoMapperPH measurements", () => {
  it("prefers explicit metres, then valid whole floors, then the configured estimate", () => {
    expect(heightInfo({ height: "15.5 m", floors: "3" })).toEqual({ height: 15.5, floors: 3, basis: "Recorded" });
    expect(heightInfo({ height: -6, floors: "3" })).toEqual({ height: 9.6, floors: 3, basis: "From floors" });
    expect(heightInfo({ height: "unknown", floors: ">35" }, 9)).toEqual({ height: 9, floors: null, basis: "Default estimate" });
    for (const value of ["", null, "invalid", NaN, Infinity, -1, 0, 10000]) {
      expect(heightInfo({ height: value, floors: 1.5 }, -1).height).toBe(6);
    }
  });
  it("honors the source use over conflicting subtypes and leaves unclassified buildings unknown", () => {
    expect(classify("Residential", "local commerial")).toBe("Residential");
    expect(classify("goverment offices", null)).toBe("Government");
    expect(classify("Education-related Facilities", "low density residential")).toBe("Educational");
    expect(classify(null, "school")).toBe("Educational");
    expect(classify(null, null)).toBe("Unclassified");
  });
});
