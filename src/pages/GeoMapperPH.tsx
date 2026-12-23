import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowLeft, ChevronDown, CircleHelp, Columns2, Info, Layers3, Map as MapIcon, MapPin, Moon, Sun, X } from "lucide-react";
import { defaultStyles } from "@/lib/map-styles";
import { Map as BaseMap, useMap, type MapRef } from "@/components/ui/map";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DEFAULT_HEIGHT, loadProject, type Barangay, type Project } from "@/geomapperph/data";
import { initialLayers, urbanStyle } from "@/geomapperph/style";
import { perspective, transitionMs, usePicking, useTerrain, useUrbanLayers, type Selection } from "@/geomapperph/use-urban-layers";
import { CameraTools, Comparison, FeatureSearch, Inspector, LayerPanel, Legend } from "@/geomapperph/MapTools";
import "@/geomapperph/map.css";

function MapHelp() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="geo-icon" aria-label="Map help and sources" title="Map help and sources"><CircleHelp /></button>
      </DialogTrigger>
      <DialogContent className="max-h-[88dvh] w-[92vw] overflow-y-auto rounded-xl">
        <DialogHeader>
          <DialogTitle>Exploring Gitagum</DialogTitle>
          <DialogDescription>GeoMapperPH · Misamis Oriental, Philippines</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm leading-relaxed">
          <p>Drag to pan. Scroll or pinch to zoom. In 3D, right-drag or use two fingers to turn and tilt. Select a point and start Orbit to look around it. Drag to stop.</p>
          <p>Search by building ID, barangay, nearby landmark, road name or latitude and longitude. The frame button returns to the surveyed area.</p>
          <h3 className="font-semibold">Data and limitations</h3>
          <p>Gitagum GIS project, 14 December 2026. The partial Poblacion inventory includes existing polygons and reviewed outlines. Missing footprints do not imply vacant land. Boundaries are for reference.</p>
          <p>Recorded heights take priority. Otherwise each known floor adds 3.2 m, or the configurable default applies. No floor counts or heights were recorded in this export.</p>
          <p>Junctions use shared road vertices. Road widths use class defaults where unmeasured. Survey and imagery dates differ, so some road lines intersect footprints.</p>
          <p className="text-xs text-muted-foreground">Sources include Gitagum QGIS layers, Google imagery traces, Microsoft Global ML Building Footprints
            {" "}(<a className="underline" href="https://cdla.dev/permissive-2-0/">CDLA Permissive 2.0</a>), CARTO and OpenStreetMap contributors.
            Optional elevation uses <a className="underline" href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Mapzen terrain data, USGS and NOAA</a>.</p>
          <Link to="/" className="inline-flex items-center gap-2 font-medium text-teal-700 dark:text-teal-300"><ArrowLeft size={16} />Back to Convoy</Link>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const initialZoom = () => window.innerWidth < 640 ? 16.7 : 17.1;

function Explorer({ map, data }: { map: MapRef; data: Project }) {
  const [mode3D, setMode3D] = useState(false);
  const [night, setNight] = useState(() => document.documentElement.classList.contains("dark"));
  const [layers, setLayers] = useState(initialLayers);
  const [fallback, setFallback] = useState(DEFAULT_HEIGHT);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [area, setArea] = useState("Poblacion");
  const [open, setOpen] = useState(() => window.innerWidth >= 850);
  const [panel, setPanel] = useState<"legend" | "layers" | "compare">("legend");
  const [orbit, setOrbit] = useState(false);
  const [zoom, setZoom] = useState(map.getZoom());
  const bearing2D = useRef(0);
  const terrain = useTerrain(map, layers.terrain && mode3D);
  const { failed, retry, tileProblem } = useUrbanLayers(map, data, layers, mode3D, night, fallback, area, selected);
  const areas = useMemo(() => data.areas.features.map(f => f.properties).sort((a, b) => a.name.localeCompare(b.name)), [data]);
  const barangay = areas.find(b => b.name === area);
  const count = useMemo(() => data.buildings.filter(b => b.barangay === area).length, [data, area]);

  useEffect(() => {
    const update = () => setZoom(map.getZoom());
    map.on("zoomend", update);
    return () => { map.off("zoomend", update); };
  }, [map]);

  useEffect(() => {
    if (mode3D) {
      map.dragRotate.enable();
      map.touchZoomRotate.enableRotation();
      map.touchPitch.enable();
      map.keyboard.enableRotation();
    } else {
      map.dragRotate.disable();
      map.touchZoomRotate.disableRotation();
      map.touchPitch.disable();
      map.keyboard.disableRotation();
    }
  }, [map, mode3D]);

  const toggle = () => {
    setOrbit(false);
    if (!mode3D) bearing2D.current = map.getBearing();
    setMode3D(!mode3D);
    map.easeTo({ ...(mode3D ? { pitch: 0, bearing: bearing2D.current } : perspective), duration: transitionMs });
  };
  const select = useCallback((next: Selection) => {
    setOrbit(false);
    setSelected(next);
    if (next.building) setArea(next.building.barangay);
    if (window.innerWidth < 850) setOpen(false);
    map.flyTo({ center: next.center, zoom: Math.max(map.getZoom(), next.building ? 18.5 : 17), duration: 900 });
  }, [map]);
  usePicking(map, data, select);

  const chooseArea = (next: Barangay) => {
    setOrbit(false);
    setArea(next.name);
    setSelected(null);
    if (window.innerWidth < 850) setOpen(false);
    map.fitBounds(next.bounds, { padding: 55, duration: 1100, bearing: map.getBearing(), pitch: map.getPitch() });
  };
  const home = () => {
    setArea("Poblacion");
    setSelected(null);
    setOrbit(false);
    map.flyTo({ center: data.center, zoom: initialZoom(), duration: 1000 });
  };
  const openPanel = (next: typeof panel) => {
    setPanel(next);
    setOpen(true);
    if (next === "compare") { setOrbit(false); setSelected(null); }
  };
  const notice = failed ? "Some footprints failed to load." : tileProblem || (!data.basemap ? "Basemap context unavailable. Project layers are still active."
    : !count ? "No building inventory for this barangay." : zoom < 12 ? "Zoom in to see building footprints." : null);

  return (
    <div className="geo-ui pointer-events-none absolute inset-0">
      <header className="geo-header pointer-events-auto absolute inset-x-0 bottom-full z-30 flex items-center justify-between gap-4 border-b bg-card px-4 sm:px-6">
        <div className="flex shrink-0 items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-xl bg-teal-700 text-white"><MapIcon size={21} /></div>
          <h1 className="text-xl font-bold tracking-tight">GeoMapper<span className="text-teal-600 dark:text-teal-400">PH</span></h1>
          <span className="ml-2 hidden items-center gap-1.5 border-l pl-4 text-xs text-muted-foreground xl:flex">
            <MapPin size={14} /> Gitagum, Misamis Oriental
          </span>
        </div>
        <div className="geo-search min-w-0 flex-1 sm:flex sm:justify-center">
          <FeatureSearch map={map} data={data} select={select} chooseArea={chooseArea} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button aria-label={night ? "Daylight" : "Nighttime"} title={night ? "Daylight" : "Nighttime"}
            className="geo-icon gap-2 sm:px-3" onClick={() => setNight(!night)}>
            {night ? <Sun /> : <Moon />}<span className="hidden text-sm font-medium md:inline">{night ? "Daylight" : "Nighttime"}</span>
          </button>
          <MapHelp />
        </div>
      </header>
      <div className="geo-panel pointer-events-auto absolute left-4 top-4 z-20 max-h-[calc(100%-4rem)] max-w-[calc(100%-9rem)] sm:left-6 sm:top-6">
        {!open ? (
          <button className="geo-card flex h-11 max-w-full items-center gap-2 px-3.5 text-sm font-semibold" onClick={() => setOpen(true)} aria-label="Open map layers">
            <Layers3 size={18} className="shrink-0 text-teal-600" /><span className="truncate">{area}</span><ChevronDown size={16} className="shrink-0" />
          </button>
        ) : panel === "compare" ? (
          <Comparison map={map} project={data} close={() => openPanel("legend")} />
        ) : (
          <aside className="geo-card w-[min(292px,calc(100vw-5rem))] overflow-y-auto" aria-label="Map layers and building use">
            <div className="border-b p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="geo-caption">Barangay</span>
                <button type="button" onClick={() => setOpen(false)} aria-label="Collapse map panel" className="flex size-7 items-center justify-center rounded-lg hover:bg-muted"><X size={17} /></button>
              </div>
              <div className="relative">
                <MapPin className="pointer-events-none absolute left-3 top-3 size-4 text-teal-600" />
                <select aria-label="Barangay" value={area} className="h-10 w-full cursor-pointer appearance-none rounded-lg border bg-muted/50 pl-9 pr-8 text-sm font-semibold"
                  onChange={e => chooseArea(areas.find(b => b.name === e.target.value))}>
                  {areas.map(a => <option key={a.name}>{a.name}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-3 size-4" />
              </div>
              <div className="mt-4 grid grid-cols-2 divide-x">
                <div><p className="text-xl font-semibold tabular-nums">{count || "—"}</p><span className="text-xs text-muted-foreground">Mapped buildings</span></div>
                <div className="pl-4"><p className="text-xl font-semibold tabular-nums">{barangay.km2.toFixed(2)} <span className="text-sm">km²</span></p><span className="text-xs text-muted-foreground">Barangay area</span></div>
              </div>
            </div>
            <div className="p-4">
              <div className="mb-4 flex rounded-lg bg-muted p-1 text-[13px] font-semibold">
                <button className="geo-tab" aria-pressed={panel === "legend"} onClick={() => openPanel("legend")}>Building use</button>
                <button className="geo-tab" aria-pressed={panel === "layers"} onClick={() => openPanel("layers")}><Layers3 size={14} />Layers</button>
              </div>
              {panel === "layers" ?
                <>
                  <LayerPanel {...{ layers, update: setLayers, fallback, setFallback, mode3D, context: Boolean(data.basemap) }} />
                  {terrain.unavailable && <p role="status" className="mt-3 text-xs text-muted-foreground">
                    Terrain is unavailable. <button className="underline" onClick={terrain.retry}>Retry terrain</button>
                  </p>}
                </> :
                <>
                  {layers.categories ? <Legend /> : <button className="text-sm underline" onClick={() => setLayers({ ...layers, categories: true })}>Show building-use colors</button>}
                  <div className="mt-4 flex gap-2 text-xs leading-relaxed text-muted-foreground">
                    <Info size={15} className="mt-0.5 shrink-0" />
                    <span>{count ? "Partial inventory. Missing heights use the " + fallback + " m estimate." : "No building inventory for this barangay."}</span>
                  </div>
                </>}
            </div>
            <div className="border-t p-3">
              <button className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-teal-600/10 text-[13px] font-semibold text-teal-800 hover:bg-teal-600/20 dark:text-teal-300"
                onClick={() => openPanel("compare")}><Columns2 size={16} />Compare density</button>
            </div>
          </aside>
        )}
      </div>
      <CameraTools {...{ map, mode3D, toggle, home, selected, orbit, setOrbit }} />
      {selected && <Inspector selection={selected} fallback={fallback} close={() => { setOrbit(false); setSelected(null); }} />}
      {notice && <div role="status" className="geo-card pointer-events-auto absolute bottom-10 left-1/2 z-10 w-max max-w-[80%] -translate-x-1/2 px-3 py-2 text-xs">
        {notice}{failed && <button className="ml-2 underline" onClick={retry}>Retry</button>}
      </div>}
    </div>
  );
}

function ReadyExplorer({ data }: { data: Project }) {
  const { map, isLoaded } = useMap();
  return isLoaded && map ? <Explorer map={map} data={data} /> : null;
}

export default function GeoMapperPH() {
  const { data, isError, refetch } = useQuery({
    queryKey: ["geographic-project", "gitagum"],
    queryFn: ({ signal }) => loadProject(signal, defaultStyles.light), staleTime: Infinity, retry: 1,
  });
  const style = useMemo(() => data && urbanStyle(data), [data]);
  useEffect(() => {
    const title = document.title;
    document.title = "GeoMapperPH · Gitagum";
    return () => { document.title = title; };
  }, []);
  if (!data) return (
    <main className="flex h-dvh items-center justify-center gap-3 text-sm" role="status">
      {isError ? <>Could not load the Gitagum map.<button className="underline" onClick={() => refetch()}>Retry</button></> : "Loading GeoMapperPH…"}
    </main>
  );
  return (
    <main className="geo-page h-dvh overflow-hidden bg-card">
      <BaseMap styles={{ light: style, dark: style }} theme="light" center={data.center}
        minZoom={10} maxZoom={21} zoom={initialZoom()} maxPitch={70} pitch={0} bearing={0}
        canvasContextAttributes={{ antialias: true }} className="geo-map">
        <ReadyExplorer data={data} />
      </BaseMap>
    </main>
  );
}
