import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Box, ChevronDown, ChevronUp, Compass, Crosshair, Layers3, MapPin, Minus, Orbit,
  Plus, RotateCcw, RotateCw, Scan, Search, X } from "lucide-react";
import { MapPopup, type MapRef } from "@/components/ui/map";
import { Switch } from "@/components/ui/switch";
import { parseCoordinateSuggestion } from "@/lib/convoy-place-search";
import { cn } from "@/lib/utils";
import { colors, heightInfo, sampleDensity, SAMPLE_RADIUS, type Barangay, type Position, type Project } from "./data";
import { switches, type Layers } from "./style";
import { buildingSelection, perspective, useComparison, useOrbit, type Selection } from "./use-urban-layers";

export function FeatureSearch({ map, data, select, chooseArea }: {
  map: MapRef; data: Project; select: (s: Selection) => void; chooseArea: (area: Barangay) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [nearby, setNearby] = useState<Selection[]>([]);
  const results = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return [];
    const coords = parseCoordinateSuggestion(value);
    if (coords) return [{ title: coords.display_name, detail: "Coordinates", center: [coords.lon, coords.lat] as Position }];
    const areas = data.areas.features.map(f => f.properties).filter(a => a.name.toLowerCase().includes(value))
      .map(area => ({ title: area.name, center: area.center, detail: "Barangay", area }));
    const roads = data.roads.features.filter(f => f.properties.name?.toLowerCase().includes(value))
      .map(({ properties: p }) => ({ title: p.name, detail: "Road", center: p.center }));
    const landmarks = nearby.filter(p => p.title.toLowerCase().includes(value));
    const buildings = data.buildings.filter(b => [b.id, b.label, b.name, b.use, b.subtype].some(v => v?.toLowerCase().includes(value)))
      .slice(0, 8).map(buildingSelection);
    return [...areas, ...roads, ...landmarks, ...buildings].slice(0, 8);
  }, [query, data, nearby]);

  const choose = (result: Selection & { area?: Barangay }) => {
    setOpen(false);
    setQuery("");
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    if (result.area) chooseArea(result.area);
    else select(result);
  };
  return (
    <form className="relative w-full max-w-[420px]" role="search"
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}
      onSubmit={e => { e.preventDefault(); if (results[0]) choose(results[0]); }}>
      <Search aria-hidden className="absolute left-3.5 top-3 size-4 text-slate-500" />
      <input aria-label="Search GeoMapperPH" type="search" value={query} placeholder="Search buildings, barangays or coordinates"
        className="h-10 w-full rounded-xl border bg-muted/60 pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-teal-600"
        onChange={e => { setOpen(true); setQuery(e.target.value); }}
        onFocus={() => {
          setOpen(true);
          if (!data.basemap) return;
          const list = new Map<string, Selection>();
          for (const f of map.querySourceFeatures("context", { sourceLayer: "pois" })) {
            if (f.geometry.type !== "Point" || !f.properties.name) continue;
            const center = f.geometry.coordinates as Position;
            list.set(f.properties.name + center.join(), { title: f.properties.name, center, detail: "Nearby landmark" });
          }
          setNearby([...list.values()]);
        }} />
      {open && query.trim() && (
        <div className="geo-card absolute inset-x-0 top-12 max-h-[55dvh] overflow-y-auto p-1.5">
          {!results.length && <p className="p-3 text-sm text-muted-foreground">No matching project features or nearby landmarks.</p>}
          {results.map((r, i) => (
            <button key={i} type="button" onMouseDown={e => e.preventDefault()} onClick={() => choose(r)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-muted focus:bg-muted">
              <MapPin className="size-4 shrink-0 text-teal-600" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{r.title}</span>
              <span className="text-xs text-muted-foreground">{r.detail}</span>
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

export function CameraTools({ map, mode3D, toggle, home, selected, orbit, setOrbit }: {
  map: MapRef; mode3D: boolean; toggle: () => void; home: () => void; selected: Selection | null;
  orbit: boolean; setOrbit: (on: boolean) => void;
}) {
  const compass = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const rotate = () => {
      if (compass.current) compass.current.style.transform = `rotate(${-map.getBearing()}deg)`;
    };
    rotate();
    map.on("rotate", rotate);
    return () => { map.off("rotate", rotate); };
  }, [map]);
  useOrbit(map, mode3D && orbit, selected?.center, setOrbit);
  const reset = () => map.easeTo({ ...(mode3D ? perspective : { pitch: 0, bearing: 0 }), duration: 650 });
  return (
    <div className="geo-camera pointer-events-none absolute right-3 top-3 z-10 flex max-h-[calc(100%-3rem)] flex-col items-end gap-3 overflow-y-auto p-1 sm:right-5 sm:top-5">
      <button type="button" className="geo-action flex h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold shadow-md"
        aria-pressed={mode3D} onClick={toggle} title={mode3D ? "Return to 2D" : "View buildings in 3D"}>
        {mode3D ? <Layers3 size={18} /> : <Box size={18} />}{mode3D ? "2D View" : "3D View"}
      </button>
      <div className="geo-card geo-tools" onClickCapture={() => setOrbit(false)}>
        <button title="Reset camera" aria-label="Reset camera" onClick={reset}><Compass ref={compass} /></button>
        <button title="Zoom in" aria-label="Zoom in" onClick={() => map.zoomIn({ duration: 320 })}><Plus /></button>
        <button title="Zoom out" aria-label="Zoom out" onClick={() => map.zoomOut({ duration: 320 })}><Minus /></button>
        <button title="Return to mapped buildings" aria-label="Return to mapped buildings" onClick={home}><Scan /></button>
      </div>
      {mode3D && <div className="geo-card geo-tools">
        <button title="Rotate left" aria-label="Rotate left" onClick={() => { setOrbit(false); map.rotateTo(map.getBearing() - 30); }}><RotateCcw /></button>
        <button title="Rotate right" aria-label="Rotate right" onClick={() => { setOrbit(false); map.rotateTo(map.getBearing() + 30); }}><RotateCw /></button>
        <button title="Increase tilt" aria-label="Increase tilt" onClick={() => { setOrbit(false); map.easeTo({ pitch: Math.min(70, map.getPitch() + 10) }); }}><ChevronUp /></button>
        <button title="Decrease tilt" aria-label="Decrease tilt" onClick={() => { setOrbit(false); map.easeTo({ pitch: Math.max(5, map.getPitch() - 10) }); }}><ChevronDown /></button>
        <button title={orbit ? "Stop orbit" : "Orbit selection or map center"} aria-label={orbit ? "Stop orbit" : "Start orbit"}
          aria-pressed={orbit} onClick={() => setOrbit(!orbit)}><Orbit /></button>
      </div>}
    </div>
  );
}

export function LayerPanel({ layers, update, fallback, setFallback, mode3D, context, boundaryLabel = switches.boundaries, showLegend = false }: {
  layers: Layers; update: (layers: Layers) => void; fallback: number; setFallback: (height: number) => void;
  mode3D: boolean; context: boolean; boundaryLabel?: string; showLegend?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      {(Object.keys(switches) as (keyof Layers)[]).map(key => {
        const label = key === "boundaries" ? boundaryLabel : switches[key];
        const unavailable = !context && (key === "crossings" || key === "landmarks");
        return (
          <Fragment key={key}>
          <label className={cn("flex min-h-8 cursor-pointer items-center justify-between gap-2 text-[13px] font-medium",
            unavailable && "opacity-50")}>
            {label}
            <Switch aria-label={label} checked={!unavailable && layers[key]} disabled={unavailable}
              className="scale-[.85] origin-right data-[state=checked]:bg-teal-600"
              onCheckedChange={value => update({ ...layers, [key]: value })} />
          </label>
          {key === "categories" && layers.categories && showLegend &&
            <div className="mb-2 rounded-xl border bg-muted/30 p-2.5"><Legend /></div>}
          </Fragment>
        );
      })}
      {!mode3D && <p className="pt-1 text-xs text-muted-foreground">Building height and terrain appear in 3D View.</p>}
      <label className="flex items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
        Default height
        <select aria-label="Default building height" className="rounded-lg border bg-card p-1.5 text-foreground"
          value={fallback} onChange={e => setFallback(Number(e.target.value))}>
          {[3, 4.5, 6, 9, 12, 15].map(h => <option key={h} value={h}>{h} m</option>)}
        </select>
      </label>
    </div>
  );
}

export function Comparison({ map, project, close }: { map: MapRef; project: Project; close: () => void }) {
  const [saved, setSaved] = useState<Position | null>(null);
  const center = useComparison(map, saved);
  return (
    <div className="geo-comparison geo-card w-[min(288px,calc(100vw-6rem))] space-y-3 p-4">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 text-sm font-semibold"><Crosshair size={16} />Compare density</p>
        <button aria-label="Close comparison" onClick={close}><X size={18} /></button>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">Pan to position a {SAMPLE_RADIUS} m circle. Counts use mapped building points only. Coverage is partial.</p>
      {(saved ? [saved, center] : [center]).map((point, i) => {
        const { count, perHa } = sampleDensity(project.buildings, point);
        return (
          <div key={i} className="flex items-center justify-between text-sm tabular-nums">
            <span className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: i ? "#e67929" : "#087c9d" }} />
              {i ? "B" : "A"} · {count} mapped</span><strong>{perHa.toFixed(2)} / ha</strong>
          </div>
        );
      })}
      <button onClick={() => setSaved(saved ? null : center)} className="geo-action w-full rounded-lg px-3 py-2 text-sm">
        {saved ? "Start over" : "Save A and compare"}
      </button>
    </div>
  );
}

export function Inspector({ selection, fallback, close }: { selection: Selection; fallback: number; close: () => void }) {
  const { title, center, detail, building } = selection;
  const info = building && heightInfo(building, fallback);
  return (
    <MapPopup longitude={center[0]} latitude={center[1]} closeOnClick={false} focusAfterOpen={false}
      closeButton onClose={close} className="w-[min(242px,65vw)] rounded-xl p-4 shadow-xl">
      <div className="space-y-2 font-sans text-sm">
        <div className="pr-4">
          <p className="text-xs font-medium text-teal-700 dark:text-teal-300">{detail}</p>
          <h3 className="break-words font-bold">{title}</h3>
        </div>
        {building && <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-y py-2 text-xs [&>dd]:text-right [&>dt]:text-muted-foreground">
            <dt>Barangay</dt><dd>{building.barangay}</dd>
            <dt>Type</dt><dd>{building.subtype || building.use || "Unknown"}</dd>
            <dt>Footprint</dt><dd>{building.sqm.toLocaleString()} m²</dd>
            <dt>Floors</dt><dd>{info.floors ?? (building.floors === ">35" ? ">35" : "Unknown")}</dd>
            <dt>{info.basis === "Recorded" ? "Height" : "Est. height"}</dt><dd className="font-semibold">{info.height} m</dd>
          </dl>
          <p className="text-[11px] text-muted-foreground">{info.basis}{building.status ? " · " + building.status : ""}</p>
        </>}
        <p className="font-mono text-[11px] text-muted-foreground">{center[1].toFixed(6)}, {center[0].toFixed(6)}</p>
      </div>
    </MapPopup>
  );
}

export function Legend() {
  return (
    <section aria-label="Building use colors">
      <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Building use colors</h3>
      <ul className="grid grid-cols-2 gap-x-2 gap-y-2 text-xs">
        {Object.entries(colors).map(([name, color]) => (
          <li key={name} className="flex min-w-0 items-center gap-1.5">
            <span aria-hidden="true" className="size-3.5 shrink-0 rounded-[4px] ring-1 ring-black/15 dark:ring-white/25"
              style={{ backgroundColor: color }} />{name}
          </li>
        ))}
      </ul>
    </section>
  );
}
