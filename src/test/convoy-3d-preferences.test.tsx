import { act, render, renderHook, screen } from "@testing-library/react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { createExpression, latest } from "@maplibre/maplibre-gl-style-spec";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultCamera3D, readCamera3D, saveCamera3D } from "@/lib/convoy-3d-camera";
import { colors, DEFAULT_HEIGHT } from "@/geomapperph/data";
import { initialLayers } from "@/geomapperph/style";
import { readLayerPreferences, saveLayerPreferences } from "@/geomapperph/convoy-layer-preferences";
import { Legend } from "@/geomapperph/MapTools";
import { volumeColor } from "@/geomapperph/tile-buildings";
import { useTerrain } from "@/geomapperph/use-urban-layers";

vi.mock("maplibre-gl", () => ({ ScaleControl: class {} }));
vi.mock("@/components/ui/map", () => ({ MapPopup: () => null, useMap: () => ({}) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("3D map preferences", () => {
  it("retains layer choices and height independently of camera resets", () => {
    const layers = { ...initialLayers, roads: false, terrain: true };
    saveLayerPreferences(layers, 12);
    saveCamera3D({ pitch: 65, bearing: 220 });
    expect(readLayerPreferences()).toEqual({ layers, fallback: 12 });
    expect(readCamera3D()).toEqual({ pitch: 65, bearing: -140 });
    saveCamera3D(defaultCamera3D);
    expect(readLayerPreferences()).toEqual({ layers, fallback: 12 });
    saveLayerPreferences(initialLayers, DEFAULT_HEIGHT);
    expect(readLayerPreferences()).toEqual({ layers: initialLayers, fallback: DEFAULT_HEIGHT });
  });

  it("ignores invalid saved values and works without storage", () => {
    localStorage.setItem("convoy.3d.layers.v1", JSON.stringify({ layers: { roads: false, buildings: "yes" }, fallback: -2 }));
    localStorage.setItem("convoy.3d.camera.v1", JSON.stringify({ pitch: 200, bearing: 0 }));
    expect(readLayerPreferences()).toEqual({ layers: { ...initialLayers, roads: false }, fallback: DEFAULT_HEIGHT });
    expect(readCamera3D()).toEqual(defaultCamera3D);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Unavailable"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Unavailable"); });
    expect(readLayerPreferences()).toEqual({ layers: initialLayers, fallback: DEFAULT_HEIGHT });
    expect(readCamera3D()).toEqual(defaultCamera3D);
    expect(() => saveLayerPreferences(initialLayers, DEFAULT_HEIGHT)).not.toThrow();
    expect(() => saveCamera3D(defaultCamera3D)).not.toThrow();
  });
});

describe("building use colors", () => {
  it("shows every category and uses the same colors on the map", () => {
    render(<Legend />);
    expect(screen.getByRole("region", { name: "Building use colors" })).toBeInTheDocument();
    for (const name of Object.keys(colors)) expect(screen.getByText(name)).toBeInTheDocument();
    const expression = createExpression(volumeColor(true), latest["paint_fill-extrusion"]["fill-extrusion-color"]);
    expect(expression.result).toBe("success");
    if (expression.result !== "success") return;
    const cases = { house: colors.Residential, shop: colors.Commercial, hospital: colors.Institutional,
      warehouse: colors.Industrial, townhall: colors.Government, school: colors.Educational,
      church: colors.Religious, unknown: colors.Unclassified };
    for (const [kind, color] of Object.entries(cases)) {
      const expected = createExpression(["to-color", color], latest["paint_fill-extrusion"]["fill-extrusion-color"]);
      if (expected.result !== "success") throw new Error("Invalid color");
      const feature = { type: 3 as const, properties: { kind_detail: kind } };
      expect(expression.value.evaluate({ zoom: 16 }, feature).toString())
        .toBe(expected.value.evaluate({ zoom: 16 }, feature).toString());
    }
  });
});

describe("terrain recovery", () => {
  it("keeps the layer enabled after a tile error and reloads its source on retry", () => {
    let terrain: { source: string } | null = null;
    let source = false;
    let onError: ((event: { sourceId: string }) => void) | undefined;
    const map = {
      style: {},
      getTerrain: () => terrain,
      setTerrain: vi.fn((next: typeof terrain) => { terrain = next; }),
      getSource: () => source,
      addSource: vi.fn(() => { source = true; }),
      removeSource: vi.fn(() => { source = false; }),
      on: vi.fn((_name: string, listener: typeof onError) => { onError = listener; }),
      off: vi.fn(() => { onError = undefined; }),
    };
    const { result, rerender } = renderHook(({ active }) => useTerrain(map as unknown as MapLibreMap, active),
      { initialProps: { active: true } });
    expect(map.getTerrain()).toEqual({ source: "elevation", exaggeration: 1 });
    act(() => onError?.({ sourceId: "elevation" }));
    expect(result.current.unavailable).toBe(true);
    expect(map.getTerrain()).toBeNull();
    act(() => result.current.retry());
    expect(result.current.unavailable).toBe(false);
    expect(map.removeSource).toHaveBeenCalledWith("elevation");
    expect(map.addSource).toHaveBeenCalledTimes(2);
    expect(map.getTerrain()).toEqual({ source: "elevation", exaggeration: 1 });
    rerender({ active: false });
    expect(map.getTerrain()).toBeNull();
  });
});
