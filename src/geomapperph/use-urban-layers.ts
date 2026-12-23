import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { FeatureCollection, MultiPolygon } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";
import { ScaleControl } from "maplibre-gl";
import { accuracyOutline } from "@/lib/convoy-position";
import { classify, colors, heightInfo, readLayer, SAMPLE_RADIUS, type Building, type Position, type Project } from "./data";
import { groups, type Layers } from "./style";
import { defaultCamera3D } from "@/lib/convoy-3d-camera";

export type Selection = { title: string; detail: string; center: Position; building?: Building };
export const perspective = defaultCamera3D;
export const transitionMs = 850;

export function buildingSelection(building: Building): Selection {
  return { title: building.name || building.id, detail: classify(building.use, building.subtype), center: building.center, building };
}

function visibility(map: MapLibreMap, layer: string, show: boolean) {
  const value = show ? "visible" : "none";
  if (map.getLayer(layer) && (map.getLayoutProperty(layer, "visibility") ?? "visible") !== value) {
    map.setLayoutProperty(layer, "visibility", value);
  }
}

function useFootprints(map: MapLibreMap, project: Project) {
  const loadedIds = useRef(new Set<number>());
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const loaded = useRef(new Set<string>());

  useEffect(() => {
    const controller = new AbortController();
    const pending = new Set<string>();
    const source = map.getSource<GeoJSONSource>("inventory");
    setFailed(false);
    const load = async (path: string) => {
      pending.add(path);
      try {
        const chunk = await readLayer<FeatureCollection<MultiPolygon>>(path, controller.signal);
        if (controller.signal.aborted) return;
        const add = chunk.features.filter(f => !loadedIds.current.has(Number(f.id))).map(f => {
          const b = project.byId.get(Number(f.id));
          if (!b) throw new Error("Footprint does not match inventory");
          const { height, basis } = heightInfo(b);
          return { ...f, properties: { color: colors[classify(b.use, b.subtype)],
            height: basis === "Default estimate" ? null : height } };
        });
        // updateData merges dirty tiles in MapLibre's worker using stable GeoPackage IDs.
        source.updateData({ add });
        for (const f of add) loadedIds.current.add(Number(f.id));
        loaded.current.add(path);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        pending.delete(path);
      }
    };
    const refresh = () => {
      if (map.getZoom() < 12) return;
      const view = map.getBounds();
      for (const { bounds, path } of project.chunks) {
        if (loaded.current.has(path) || pending.has(path)) continue;
        if (view.intersects([[bounds[0], bounds[1]], [bounds[2], bounds[3]]])) void load(path);
      }
    };
    // Start fetching while panning or orbiting, without scanning on every frame.
    let last = 0;
    const moving = () => {
      const now = performance.now();
      if (now - last < 350) return;
      last = now;
      refresh();
    };
    refresh();
    map.on("move", moving);
    map.on("moveend", refresh);
    return () => { controller.abort(); map.off("move", moving); map.off("moveend", refresh); };
  }, [map, project, attempt]);
  return { failed, retry: () => retry(value => value + 1) };
}

export function useUrbanLayers(map: MapLibreMap, project: Project, layers: Layers, mode3D: boolean,
  night: boolean, fallback: number, area: string, selected: Selection | null) {
  const { failed, retry } = useFootprints(map, project);
  const rise = useRef(0);
  const extrude = layers.buildings && mode3D;
  const [tileProblem, setTileProblem] = useState<string | null>(null);

  useEffect(() => {
    const scale = new ScaleControl({ maxWidth: 110, unit: "metric" });
    map.addControl(scale, "bottom-left");
    const error = (e: { sourceId?: string }) => {
      if (e.sourceId === "context") {
        setTileProblem("Some basemap details are unavailable.");
      }
    };
    map.on("error", error);
    return () => {
      map.off("error", error);
      if (map.hasControl(scale)) map.removeControl(scale);
    };
  }, [map]);

  useEffect(() => {
    for (const [key, ids] of Object.entries(groups)) {
      for (const id of ids) visibility(map, id, layers[key as keyof Layers]);
    }
    map.setGlobalStateProperty("categories", layers.categories);
  }, [layers, map]);

  useEffect(() => {
    map.setGlobalStateProperty("fallback", fallback);
  }, [fallback, map]);

  useEffect(() => {
    map.setGlobalStateProperty("night", night);
    map.setLight({ anchor: "map", color: night ? "#bbd5ff" : "#fff6e4", intensity: night ? 0.31 : 0.48, position: [1.5, 215, 42] });
  }, [night, map]);

  useEffect(() => {
    map.setFilter("selected-boundary", ["==", ["get", "name"], area]);
  }, [area, map]);

  useEffect(() => {
    // Native transitions snap on data-driven heights. Change only a multiplier in
    // feature state while transitioning, never the source geometry or the camera.
    const from = rise.current;
    const to = Number(extrude);
    if (from === to && !extrude) {
      visibility(map, "buildings", false);
      visibility(map, "shadows", false);
      return;
    }
    // Only animate the loaded, visible tiles. Remove the override afterwards so
    // newly loaded footprints and out-of-view features always use source height.
    const visible = new Set(map.querySourceFeatures("inventory").map(f => Number(f.id)));
    const start = performance.now();
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : transitionMs * Math.abs(to - from);
    let frame: number;
    const draw = (now: number) => {
      const t = duration ? Math.min(1, (now - start) / duration) : 1;
      rise.current = from + (to - from) * t * t * (3 - 2 * t);
      for (const id of visible) map.setFeatureState({ source: "inventory", id }, { rise: rise.current });
      if (t < 1) frame = requestAnimationFrame(draw);
      else if (!extrude) {
        visibility(map, "buildings", false);
        visibility(map, "shadows", false);
      }
    };
    visibility(map, "buildings", true);
    visibility(map, "shadows", true);
    draw(start);
    return () => {
      cancelAnimationFrame(frame);
      if (map.style) for (const id of visible) map.removeFeatureState({ source: "inventory", id }, "rise");
    };
  }, [map, extrude]);

  const fid = selected?.building?.fid;
  useEffect(() => {
    if (fid == null) return;
    const target = { source: "inventory", id: fid };
    map.setFeatureState(target, { selected: true });
    return () => { if (map.style && map.getSource("inventory")) map.setFeatureState(target, { selected: false }); };
  }, [fid, map]);

  return { failed, retry, tileProblem };
}

export function usePicking(map: MapLibreMap, project: Project, select: (next: Selection) => void) {
  useEffect(() => {
    const layers = ["junctions", "buildings", "footprints", "building-labels", "road-surface", "landmarks",
      "landmark-labels", "bridges", "paths", "street-names", "project-streets", "crosswalk", "crossing-points"]
      .filter(id => map.getLayer(id));
    const click = (event: MapMouseEvent) => {
      const hits = map.queryRenderedFeatures(event.point, { layers });
      const feature = hits[0];
      const center = event.lngLat.toArray();
      if (!feature) return select({ title: "Selected location", detail: "Map point", center });
      if (feature.source === "inventory" || feature.source === "anchors") {
        const b = project.byId.get(Number(feature.id));
        if (b) select(buildingSelection(b));
        return;
      }
      const p = feature.properties;
      const junction = feature.source === "junctions";
      const label = junction ? "Intersection" : feature.layer["source-layer"] === "pois" ? "Landmark" : "Road";
      select({
        title: p.name || (junction ? `${p.arms}-way intersection` : p.kind_detail || p.kind || label),
        detail: junction ? "Connected road segments" : [label, p.kind_detail || p.kind, p.width && `${p.width} m wide`].filter(Boolean).join(" · "),
        center: feature.geometry.type === "Point" ? feature.geometry.coordinates as Position : center,
      });
    };
    map.on("click", click);
    return () => { map.off("click", click); };
  }, [map, project, select]);
}

export function useComparison(map: MapLibreMap, saved: Position | null) {
  const [center, setCenter] = useState<Position>(() => map.getCenter().toArray());
  useEffect(() => {
    const source = map.getSource<GeoJSONSource>("comparison");
    const update = () => {
      const point = map.getCenter().toArray();
      setCenter(point);
      const points = saved ? [saved, point] : [point];
      source.setData({ type: "FeatureCollection", features: points.map(([lng, lat], i) => ({
        type: "Feature", properties: { color: i ? "#e67929" : "#087c9d" },
        geometry: { type: "Polygon", coordinates: [accuracyOutline({ lat, lng, accuracy: SAMPLE_RADIUS })] },
      })) });
    };
    update();
    map.on("moveend", update);
    return () => { map.off("moveend", update); };
  }, [saved, map]);
  useEffect(() => () => {
    if (map.style) map.getSource<GeoJSONSource>("comparison")?.setData({ type: "FeatureCollection", features: [] });
  }, [map]);
  return center;
}

export function useTerrain(map: MapLibreMap, active: boolean) {
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const sourceOwner = useRef<MapLibreMap["style"] | null>(null);
  useEffect(() => {
    setUnavailable(false);
    if (!active) return;
    const previous = map.getTerrain();
    const style = map.style;
    if (attempt && sourceOwner.current === style && map.getSource("elevation")
      && map.getTerrain()?.source !== "elevation") {
      map.removeSource("elevation");
      sourceOwner.current = null;
    }
    if (!map.getSource("elevation")) {
      map.addSource("elevation", {
        type: "raster-dem", encoding: "terrarium", tileSize: 256, maxzoom: 13,
        tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
        attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain © Mapzen, USGS, NOAA</a>',
      });
      sourceOwner.current = style;
    }
    const onError = (event: { sourceId?: string }) => {
      if (event.sourceId !== "elevation" || map.getTerrain()?.source !== "elevation") return;
      map.setTerrain(previous);
      setUnavailable(true);
      toast.error("Terrain is unavailable. You can retry in the layer settings.");
    };
    map.on("error", onError);
    map.setTerrain({ source: "elevation", exaggeration: 1 });
    return () => {
      map.off("error", onError);
      if (map.style === style && map.getTerrain()?.source === "elevation") map.setTerrain(previous);
    };
  }, [map, active, attempt]);
  return { unavailable, retry: () => setAttempt(value => value + 1) };
}

export function useOrbit(map: MapLibreMap, orbit: boolean, anchor: Position | undefined, setOrbit: (on: boolean) => void) {
  const stopRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!orbit) return;
    const center = anchor ?? map.getCenter();
    let frame: number;
    let moving = false;
    // Chain native linear turns, allowing MapLibre to interpolate over the same
    // geographic center and emit one moveend per leg instead of one per frame.
    const next = () => {
      moving = false;
      frame = requestAnimationFrame(() => {
        moving = true;
        map.once("moveend", next);
        map.easeTo({ center, bearing: map.getBearing() + 90, duration: 10000, easing: t => t, essential: true });
      });
    };
    const stop = () => {
      map.off("moveend", next);
      cancelAnimationFrame(frame);
      if (moving && map.style) map.stop();
      moving = false;
      setOrbit(false);
    };
    stopRef.current = stop;
    const canvas = map.getCanvas();
    const container = map.getContainer();
    const stopOnCompass = (event: Event) => {
      if (event.target instanceof Element && event.target.closest("button[data-map-compass]")) stop();
    };
    canvas.addEventListener("pointerdown", stop);
    canvas.addEventListener("wheel", stop);
    canvas.addEventListener("keydown", stop);
    container.addEventListener("pointerdown", stopOnCompass, true);
    container.addEventListener("keydown", stopOnCompass, true);
    container.addEventListener("click", stopOnCompass, true);
    map.stop();
    moving = true;
    map.once("moveend", next);
    map.easeTo({ center, duration: 450 });
    return () => {
      stopRef.current = () => {};
      map.off("moveend", next);
      if (moving && map.style) map.stop();
      cancelAnimationFrame(frame);
      canvas.removeEventListener("pointerdown", stop);
      canvas.removeEventListener("wheel", stop);
      canvas.removeEventListener("keydown", stop);
      container.removeEventListener("pointerdown", stopOnCompass, true);
      container.removeEventListener("keydown", stopOnCompass, true);
      container.removeEventListener("click", stopOnCompass, true);
    };
  }, [map, orbit, anchor, setOrbit]);
  return useCallback(() => stopRef.current(), []);
}
