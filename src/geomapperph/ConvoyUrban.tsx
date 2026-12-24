import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Box, ChevronDown, ChevronUp, Layers3, Orbit, RotateCcw, RotateCw, X } from "lucide-react";
import type { MapMouseEvent, MapGeoJSONFeature } from "maplibre-gl";
import { MapPopup, useMap, type MapRef } from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import { DEFAULT_HEIGHT, type Position } from "./data";
import { LayerPanel } from "./MapTools";
import { initialLayers, type Layers } from "./style";
import { featureAnchor, tileDetails, tileLayers, volumeBase, volumeColor, volumeHeight } from "./tile-buildings";
import { perspective, transitionMs, useOrbit, useTerrain } from "./use-urban-layers";
import { readLayerPreferences, saveLayerPreferences } from "./convoy-layer-preferences";
import { BUILDING_ZOOM } from "@/lib/convoy-3d-camera";

type Picked = {
  center: Position;
  title: string;
  kind: string;
  id?: string | number;
  properties?: Record<string, unknown>;
};
type Props = {
  enabled: boolean;
  suspended?: boolean;
  hideControls?: boolean;
  onExplore?: () => void;
  onZoomToBuildings?: () => void;
};

function describeFeature(feature: MapGeoJSONFeature | undefined, clicked: Position): Picked {
  if (!feature) return { center: clicked, title: "Selected location", kind: "Map point" };
  const p = feature.properties;
  const center = featureAnchor(feature, clicked);
  const layer = feature.sourceLayer;
  if (layer === "buildings" || layer === "building") {
    return { center, title: p.name || p.Building_Name || p.Building_ID || (feature.id != null ? "Building " + feature.id : "Building"),
      kind: "Building", properties: p, id: feature.id };
  }
  const kind = layer === "roads" || layer === "transportation" ? "Road" : layer === "places" ? "Place" : "Landmark";
  return { center, title: p.name || p.ref || p.kind_detail || p.kind || kind,
    kind: [kind, p.kind_detail || p.kind, p.is_bridge && "Bridge"].filter(Boolean).join(" · ").replace(/_/g, " ") };
}

function TilePopup({ selected, fallback, close }: { selected: Picked; fallback: number; close: () => void }) {
  const details = selected.properties && tileDetails(selected.properties, fallback);
  return (
    <MapPopup longitude={selected.center[0]} latitude={selected.center[1]} closeButton closeOnClick={false}
      anchor={window.innerWidth < 700 ? "top" : undefined} focusAfterOpen={false} onClose={close}
      className="convoy-urban-popup max-h-[32dvh] w-[min(235px,64vw)] overflow-auto rounded-xl p-3.5 shadow-lg">
      <div className="space-y-1.5 font-sans text-xs">
        <p className="pr-4 font-semibold text-teal-700 dark:text-teal-300">{details?.category || selected.kind}</p>
        <p className="break-words pr-3 text-sm font-bold">{selected.title}</p>
        {details && <>
          {details.type && <p className="capitalize">{details.type}</p>}
          <dl className="grid grid-cols-2 gap-1 border-y py-1.5 [&>dd]:text-right">
            <dt>Floors</dt><dd>{details.floors ?? "Unknown"}</dd>
            <dt>{details.basis === "Recorded" ? "Height" : "Est. height"}</dt><dd>{details.height} m</dd>
          </dl>
          <p className="text-muted-foreground">{details.basis}</p>
        </>}
        <p className="font-mono text-[11px]">{selected.center[1].toFixed(6)}, {selected.center[0].toFixed(6)}</p>
      </div>
    </MapPopup>
  );
}

function getBase(map: MapRef) {
  const style = map.getStyle();
  const footprint = style.layers.find(l => l.type === "fill" && ["buildings", "building"].includes(l["source-layer"]));
  if (!footprint || !("source" in footprint)) return null;
  const source = footprint.source;
  const sourceLayer = footprint["source-layer"];
  const managed = style.layers.flatMap(layer => {
    if (!("source" in layer) || layer.source !== source) return [];
    const group = layer["source-layer"];
    let key: keyof Layers;
    if (group === sourceLayer && layer.type === "fill") key = "buildings";
    else if (["roads", "transportation", "transportation_name"].includes(group) || layer.id === "road_path_areas") {
      key = layer.type === "symbol" ? "streetNames" : "roads";
    } else if (group === "pois" || group === "poi") key = "landmarks";
    else if (group === "boundaries" || group === "boundary") key = "boundaries";
    else return [];
    return [{ id: layer.id, key, original: layer.layout?.visibility ?? "visible" }];
  });
  return { source, sourceLayer, before: footprint.id, managed,
    dark: /dark/i.test(style.name || ""), light: map.getLight() };
}

const extras: Record<string, keyof Layers> = {
  "urban-labels": "labels", "urban-crossings": "crossings", "urban-crossing-points": "crossings",
  "urban-intersections": "intersections", "urban-landmarks": "landmarks",
};

function TileScene({ map, enabled, suspended, hideControls = false, onExplore, onZoomToBuildings, settings, setSettings, fallback, setFallback, selected, setSelected }: Props & {
  map: MapRef; settings: Layers; setSettings: Dispatch<SetStateAction<Layers>>;
  fallback: number; setFallback: (n: number) => void; selected: Picked | null; setSelected: (s: Picked | null) => void;
}) {
  const base = useMemo(() => getBase(map), [map]);
  const [show, setShow] = useState(false);
  const [orbit, setOrbit] = useState(false);
  const rise = useRef(0);
  const explore = useRef(onExplore);
  explore.current = onExplore;
  const mode = enabled && !suspended;
  const volumes = enabled && settings.buildings;
  const stopOrbit = useOrbit(map, mode && orbit, selected?.center, setOrbit);
  const terrain = useTerrain(map, enabled && settings.terrain);

  useEffect(() => {
    if (!mode) { setShow(false); setOrbit(false); }
  }, [mode]);

  useEffect(() => {
    if (!base) return;
    const style = map.style;
    const additions = tileLayers(base.source, base.sourceLayer, DEFAULT_HEIGHT, true, base.dark);
    const layers = map.getStyle().layers;
    const firstOverlay = layers.find(l => "source" in l && (l.source.startsWith("route-source-") || l.source.startsWith("cluster-source-")));
    // Ground markings go under the extrusions so a signal behind a tall
    // building cannot look like a point on the roof. Keep convoy routes on top.
    for (const layer of additions) {
      const before = layer.type === "symbol" ? firstOverlay?.id
        : layer.type === "circle" || layer.type === "line" ? "urban-volume" : base.before;
      map.addLayer(layer, before);
    }
    return () => {
      if (map.style !== style || !map.getLayer("urban-volume")) return;
      for (const layer of additions) if (map.getLayer(layer.id)) map.removeLayer(layer.id);
      for (const { id, original } of base.managed) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", original);
      map.setLight(base.light);
    };
  }, [base, map]);

  useEffect(() => {
    if (!base) return;
    map.setLight(enabled ? { anchor: "map", color: base.dark ? "#c9dafe" : "#fff8ec",
      position: [1.5, 215, 42], intensity: 0.46 } : base.light);
  }, [map, base, enabled]);

  useEffect(() => {
    if (base) map.setPaintProperty("urban-volume", "fill-extrusion-color", volumeColor(settings.categories));
  }, [map, base, settings.categories]);

  useEffect(() => {
    if (!base) return;
    map.setPaintProperty("urban-volume", "fill-extrusion-base", volumeBase(fallback));
    map.setPaintProperty("urban-volume", "fill-extrusion-height",
      ["*", volumeHeight(fallback), ["number", ["feature-state", "convoyRise"], 1]]);
  }, [base, map, fallback]);

  useEffect(() => {
    if (!base) return;
    const from = rise.current;
    const to = Number(volumes);
    const start = performance.now();
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : transitionMs * Math.abs(to - from);
    // Animate nearby IDs only. At city scale, let the single GPU opacity
    // transition and camera pitch reveal dense tiles without per-feature churn.
    const ids = new Set<string | number>();
    if (duration && map.getZoom() >= 15) {
      const layers = volumes ? [base.before] : ["urban-volume"];
      for (const f of map.queryRenderedFeatures({ layers })) {
        if (f.id != null) ids.add(f.id);
        if (ids.size > 600) { ids.clear(); break; }
      }
    }
    const targets = [...ids].map(id => ({ source: base.source, sourceLayer: base.sourceLayer, id }));
    let frame: number;
    const draw = (now: number) => {
      const t = duration ? Math.min(1, (now - start) / duration) : 1;
      rise.current = from + (to - from) * t * t * (3 - 2 * t);
      for (const target of targets) map.setFeatureState(target, { convoyRise: rise.current });
      if (t < 1) frame = requestAnimationFrame(draw);
      else {
        if (!volumes) {
          map.setLayoutProperty("urban-volume", "visibility", "none");
          map.setLayoutProperty("urban-shadow", "visibility", "none");
        }
        for (const target of targets) map.removeFeatureState(target, "convoyRise");
      }
    };
    if (volumes) {
      map.setLayoutProperty("urban-volume", "visibility", "visible");
      map.setLayoutProperty("urban-shadow", "visibility", "visible");
    }
    map.setPaintProperty("urban-volume", "fill-extrusion-opacity-transition", { duration: duration ? 420 : 0 });
    map.setPaintProperty("urban-volume", "fill-extrusion-opacity", to);
    draw(start);
    return () => {
      cancelAnimationFrame(frame);
      if (map.style && map.getSource(base.source)) for (const target of targets) map.removeFeatureState(target, "convoyRise");
    };
  }, [base, map, volumes]);

  useEffect(() => {
    if (!base) return;
    for (const { id, key, original } of base.managed) {
      // Keep the native 2D fills when the 3D buildings switch is off.
      const hide = enabled && (key === "buildings" ? settings.buildings : !settings[key]);
      const value = hide ? "none" : original;
      if ((map.getLayoutProperty(id, "visibility") ?? "visible") !== value) map.setLayoutProperty(id, "visibility", value);
    }
    for (const [id, key] of Object.entries(extras)) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", enabled && settings[key] ? "visible" : "none");
    }
  }, [base, map, settings, enabled]);

  useEffect(() => {
    if (!mode || hideControls || !base) return;
    const click = (e: MapMouseEvent) => {
      const hits = map.queryRenderedFeatures(e.point);
      if (hits.some(f => f.source.startsWith("route-source-") || f.source.startsWith("cluster-source-"))) return;
      const hit = hits.find(f => f.source === base.source && f.layer.id !== "urban-shadow"
        && [base.sourceLayer, "roads", "transportation", "places", "pois", "poi"].includes(f.sourceLayer));
      const next = describeFeature(hit, e.lngLat.toArray());
      setOrbit(false);
      setShow(false);
      explore.current?.();
      setSelected(next);
      map.flyTo({ center: next.center, zoom: Math.max(map.getZoom(), next.properties ? 18 : 16), duration: 900 });
    };
    map.on("click", click);
    return () => { map.off("click", click); };
  }, [map, mode, base, hideControls, setSelected]);

  useEffect(() => {
    if (!base || selected?.id == null || !enabled) return;
    const target = { source: base.source, sourceLayer: base.sourceLayer, id: selected.id };
    map.setFeatureState(target, { convoySelected: true });
    return () => {
      if (map.style && map.getSource(base.source)) map.removeFeatureState(target, "convoySelected");
    };
  }, [map, base, enabled, selected]);

  if (!mode) return null;
  const camera = (pitch: number, bearing: number) => {
    setOrbit(false);
    explore.current?.();
    map.easeTo({ pitch: Math.min(map.getMaxPitch(), Math.max(5, pitch)), bearing, duration: 440 });
  };
  return (
    <>
      {!hideControls && <><div className="convoy-urban-tools absolute right-3 top-3 z-30 flex flex-col items-end gap-2">
        <Button type="button" variant="outline" size="icon" aria-label="3D Layers" title="3D layers"
          aria-expanded={show} aria-controls="convoy-urban-layers"
          className="size-12 shrink-0 rounded-2xl bg-card/95 shadow-lg backdrop-blur-md hover:bg-muted hover:text-foreground" onClick={() => setShow(!show)}>
          {show ? <X className="size-5" /> : <Layers3 className="size-5" />}
        </Button>
        {show && <div id="convoy-urban-layers" className="max-h-[calc(100dvh-16rem)] w-[min(286px,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-2xl border bg-card p-4 font-sans text-foreground shadow-xl">
          <h2 className="mb-3 text-sm font-semibold">3D layers</h2>
          <div className="mb-3 flex justify-between gap-1" onClick={() => explore.current?.()}>
            <Button variant="outline" size="icon" aria-label="Rotate left" onClick={() => camera(map.getPitch(), map.getBearing() - 30)}><RotateCcw /></Button>
            <Button variant="outline" size="icon" aria-label="Rotate right" onClick={() => camera(map.getPitch(), map.getBearing() + 30)}><RotateCw /></Button>
            <Button variant="outline" size="icon" aria-label="Increase tilt" onClick={() => camera(map.getPitch() + 10, map.getBearing())}><ChevronUp /></Button>
            <Button variant="outline" size="icon" aria-label="Decrease tilt" onClick={() => camera(map.getPitch() - 10, map.getBearing())}><ChevronDown /></Button>
            <Button variant={orbit ? "default" : "outline"} size="icon" aria-label={orbit ? "Stop orbit" : "Start orbit"} aria-pressed={orbit}
              onClick={() => { setOrbit(!orbit); setShow(false); }}><Orbit /></Button>
          </div>
          <Button className="mb-3 w-full" size="sm" variant="outline" onClick={() => camera(perspective.pitch, perspective.bearing)}>Reset 3D camera</Button>
          <Button className="mb-3 w-full" size="sm" variant="outline"
            onClick={() => { setSettings({ ...initialLayers }); setFallback(DEFAULT_HEIGHT); }}>Reset layer settings</Button>
          <LayerPanel layers={settings} update={setSettings} fallback={fallback} setFallback={setFallback} mode3D context={Boolean(base)} boundaryLabel="Administrative Boundaries" showLegend />
          {terrain.unavailable && <p role="status" className="mt-3 text-xs text-muted-foreground">
            Terrain is unavailable. <button type="button" className="font-medium text-foreground underline" onClick={terrain.retry}>Retry terrain</button>
          </p>}
          <p className="mt-3 text-xs text-muted-foreground">Coverage, heights and classifications vary by location. Unrecorded heights are estimates.</p>
        </div>}
        {!show && orbit && <Button size="icon" variant="outline" className="size-12 rounded-2xl bg-card shadow-lg"
          title="Stop orbit" aria-label="Stop orbit" onClick={() => setOrbit(false)}><Orbit /></Button>}
      </div>
      <Button className="absolute bottom-16 right-3 z-10 h-12 gap-2 rounded-2xl bg-card/95 px-3 shadow-lg"
        variant="outline" title={onZoomToBuildings ? "Zoom to buildings near my location" : "Zoom to buildings"}
        aria-label={onZoomToBuildings ? "Zoom to buildings near my location" : "Zoom to buildings"}
        onClick={() => {
          if (!settings.buildings) setSettings(current => ({ ...current, buildings: true }));
          stopOrbit();
          setOrbit(false);
          setSelected(null);
          if (onZoomToBuildings) onZoomToBuildings();
          else { explore.current?.(); map.zoomTo(BUILDING_ZOOM, { duration: 1000 }); }
        }}><Box className="size-5" /><span className="text-xs font-semibold">{onZoomToBuildings ? "Buildings near me" : "Zoom to buildings"}</span></Button>
      {!base && <p className="pointer-events-none absolute bottom-32 left-1/2 z-10 w-max max-w-[85%] -translate-x-1/2 rounded-lg bg-card p-2 text-center text-xs">Building tiles unavailable in this style.</p>}
      {selected && <TilePopup selected={selected} fallback={fallback} close={() => { setOrbit(false); setSelected(null); }} />}</>}
    </>
  );
}

export default function ConvoyUrban(props: Props) {
  const { map, isLoaded } = useMap();
  const [preferences] = useState(readLayerPreferences);
  const [settings, setSettings] = useState(preferences.layers);
  const [fallback, setFallback] = useState(preferences.fallback);
  const [selected, setSelected] = useState<Picked | null>(null);
  const [activated, setActivated] = useState(props.enabled);
  useEffect(() => { if (props.enabled) setActivated(true); }, [props.enabled]);
  useEffect(() => { saveLayerPreferences(settings, fallback); }, [settings, fallback]);
  if (!map || !isLoaded || !(activated || props.enabled)) return null;
  return <TileScene {...props} {...{ map, settings, setSettings, fallback, setFallback, selected, setSelected }} />;
}
