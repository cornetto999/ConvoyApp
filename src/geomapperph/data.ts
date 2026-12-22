import type { FeatureCollection, MultiLineString, MultiPolygon } from "geojson";
import type { StyleSpecification, VectorSourceSpecification } from "maplibre-gl";
import { haversineMeters } from "@/lib/convoy-routing";

export type Position = [number, number];
export type Bounds = [number, number, number, number];

export type Building = {
  fid: number;
  id: string;
  label: string;
  center: Position;
  barangay: string;
  name: string | null;
  use: string | null;
  subtype: string | null;
  floors: string | number | null;
  height: string | number | null;
  sqm: number;
  source: string;
  status: string | null;
};
export type Inventory = {
  center: Position;
  buildings: Building[];
  chunks: { path: string; bounds: Bounds }[];
};
export type Barangay = { name: string; bounds: Bounds; center: Position; km2: number };
export type Road = { name: string | null; kind: string | null; width: number | null; center: Position; elevation: number | null };
export type Project = Inventory & {
  byId: Map<number, Building>;
  areas: FeatureCollection<MultiPolygon, Barangay>;
  roads: FeatureCollection<MultiLineString, Road>;
  basemap?: VectorSourceSpecification;
};

export const colors = {
  Residential: "#5595d7",
  Commercial: "#eea344",
  Institutional: "#9b81c8",
  Industrial: "#bf7463",
  Government: "#1aa894",
  Educational: "#e4c348",
  Religious: "#d776a2",
  Unclassified: "#99a7b7",
};
export type Category = keyof typeof colors;

export function classify(use: string | null, subtype: string | null): Category {
  const value = (use || subtype || "").trim().toLowerCase();
  if (/^res$|residential|house|apartment/.test(value)) return "Residential";
  if (/commercial|retail|office building|hotel|shop/.test(value)) return "Commercial";
  if (/govern?ment|municipal|barangay office/.test(value)) return "Government";
  if (/education|school|university|college/.test(value)) return "Educational";
  if (/religious|church|chruch|mosque|chapel/.test(value)) return "Religious";
  if (/industrial|warehouse|factory/.test(value)) return "Industrial";
  if (/institutional|health|social welfare|protection and safety|sports|transport|hospital|public/.test(value)) return "Institutional";
  return "Unclassified";
}

export const DEFAULT_HEIGHT = 6;
export const FLOOR_HEIGHT = 3.2;
function positive(value: unknown, max: number) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

export function heightInfo(b: Pick<Building, "height" | "floors">, fallback = DEFAULT_HEIGHT) {
  const height = positive(typeof b.height === "string" ? b.height.replace(/\s*m(?:et(?:res|ers))?\s*$/i, "") : b.height, 1200);
  const count = positive(b.floors, 300);
  const floors = Number.isInteger(count) ? count : null;
  if (height) return { height, floors, basis: "Recorded" };
  if (floors) return { height: Math.round(floors * FLOOR_HEIGHT * 10) / 10, floors, basis: "From floors" };
  return { height: positive(fallback, 1200) ?? DEFAULT_HEIGHT, floors, basis: "Default estimate" };
}

export const root = "/geomapperph/";
export async function readLayer<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(root + path, { signal });
  if (!response.ok) throw new Error(`Failed to load ${path}`);
  return response.json();
}

export async function loadProject(signal: AbortSignal, styleUrl: string): Promise<Project> {
  const [inventory, areas, roads, basemap] = await Promise.all([
    readLayer<Inventory>("inventory.json", signal),
    readLayer<Project["areas"]>("barangays.geojson", signal),
    readLayer<Project["roads"]>("roads.geojson", signal),
    fetch(styleUrl, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) })
      .then(response => response.json() as Promise<StyleSpecification>)
      .then(style => style.sources.protomaps?.type === "vector" ? style.sources.protomaps : undefined)
      .catch(() => undefined),
  ]);
  return { ...inventory, areas, roads, basemap, byId: new Map(inventory.buildings.map(b => [b.fid, b])) };
}

export const SAMPLE_RADIUS = 150;
export function sampleDensity(buildings: Building[], [lng, lat]: Position) {
  const count = buildings.filter(({ center }) =>
    haversineMeters({ lat, lng }, { lat: center[1], lng: center[0] }) <= SAMPLE_RADIUS).length;
  return { count, perHa: count / (Math.PI * SAMPLE_RADIUS ** 2 / 10000) };
}
