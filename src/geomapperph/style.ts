import type { ExpressionSpecification as Expression, LayerSpecification, SymbolLayerSpecification, StyleSpecification } from "maplibre-gl";
import { colors, DEFAULT_HEIGHT, root, type Project } from "./data";

export const switches = {
  buildings: "3D Buildings",
  labels: "Building Labels",
  categories: "Building-Use Categories",
  roads: "Roads",
  streetNames: "Road Names",
  intersections: "Intersections",
  crossings: "Pedestrian Crossings",
  terrain: "Terrain",
  landmarks: "Landmarks",
  boundaries: "Barangay Boundaries",
};
export type Layers = Record<keyof typeof switches, boolean>;
export const initialLayers: Layers = {
  buildings: true, labels: false, categories: true, roads: true, streetNames: true,
  intersections: true, crossings: true, terrain: false, landmarks: true, boundaries: true,
};
export const groups = {
  labels: ["building-labels"],
  roads: ["road-edge", "road-surface", "paths", "bridges", "bridge-surfaces", "deck"],
  streetNames: ["street-names", "project-streets"],
  intersections: ["junctions"],
  crossings: ["crosswalk", "crossing-points"],
  landmarks: ["landmarks", "landmark-labels"],
  boundaries: ["barangay", "selected-boundary", "barangay-labels"],
};

const dayNight = (day: string, night: string): Expression =>
  ["case", ["boolean", ["global-state", "night"], false], night, day];
const stops = (low: number, high: number, close: number): Expression =>
  ["interpolate", ["exponential", 2], ["zoom"], 12, low, 16, high, 20, close];
const text = { "text-font": ["Arial"], "text-size": 12, "text-max-width": 14 };
const labelPaint = {
  "text-color": dayNight("#3c5261", "#e3edf8"),
  "text-halo-color": dayNight("#ffffff", "#142632"),
  "text-halo-width": 1.6,
};
const roadLayout = { "line-cap": "round", "line-join": "round" } as const;
const pedestrian: Expression = ["in", ["get", "kind_detail"], ["literal", ["footway", "sidewalk", "pedestrian", "steps", "path"]]];
const crossing: Expression = ["==", ["get", "kind_detail"], "crossing"];
const bridge: Expression = ["==", ["get", "is_bridge"], true];
const landmark: Expression = ["all", ["has", "name"], ["!", ["in", ["get", "kind"], ["literal", ["crossing", "traffic_signals", "tree"]]]]];
const streetLabel: SymbolLayerSpecification["layout"] = { ...text, "text-field": ["get", "name"], "symbol-placement": "line", "text-size": 11, "symbol-spacing": 340 };
const tiles = { source: "context", "source-layer": "roads" };

// Only borrow geographic context. Using the basemap's own building fills as well
// would draw a second, differently surveyed set of outlines over the project.
const geography: LayerSpecification[] = [
  { id: "land", type: "fill", source: "context", "source-layer": "landuse",
    paint: { "fill-color": dayNight("#dde7dc", "#233d3c"), "fill-opacity": 0.64 } },
  { id: "water", type: "fill", source: "context", "source-layer": "water",
    paint: { "fill-color": dayNight("#b4dbeb", "#112f4b") } },
  { id: "paths", type: "line", ...tiles, minzoom: 15, filter: pedestrian,
    paint: { "line-color": dayNight("#a8957c", "#bcac98"), "line-width": stops(0.25, 1.4, 12), "line-dasharray": [2, 2] } },
];
const streets: LayerSpecification[] = [
  { id: "bridges", type: "line", ...tiles, filter: bridge, paint: { "line-color": "#8f999f", "line-width": stops(1, 8, 100) } },
  { id: "bridge-surfaces", type: "line", ...tiles, filter: bridge, paint: { "line-color": dayNight("#fff7dc", "#546d78"), "line-width": stops(0.6, 6, 94) } },
  { id: "crosswalk", type: "line", ...tiles, minzoom: 16, filter: crossing,
    paint: { "line-color": dayNight("#485461", "#f1f5f9"), "line-width": stops(0.25, 2, 30), "line-dasharray": [0.4, 0.4] } },
  { id: "crossing-points", type: "circle", source: "context", "source-layer": "pois", minzoom: 16, filter: ["==", ["get", "kind"], "crossing"],
    paint: { "circle-color": "#f4bd56", "circle-stroke-color": "#795c32", "circle-stroke-width": 1.5, "circle-radius": 3 } },
  { id: "street-names", type: "symbol", ...tiles, minzoom: 13, filter: ["has", "name"],
    layout: { ...streetLabel }, paint: labelPaint },
];
const places: LayerSpecification[] = [
  { id: "landmarks", type: "circle", source: "context", "source-layer": "pois", minzoom: 14, filter: landmark,
    paint: { "circle-radius": 4, "circle-stroke-width": 1.5, "circle-stroke-color": "#ffffff", "circle-color": "#18796e" } },
  { id: "landmark-labels", type: "symbol", source: "context", "source-layer": "pois", minzoom: 14, filter: landmark,
    layout: { ...text, "text-field": ["get", "name"], "text-anchor": "top", "text-offset": [0, 0.6], "symbol-sort-key": ["coalesce", ["get", "min_zoom"], 17] },
    paint: { ...labelPaint, "text-color": dayNight("#235e56", "#8aeddb") } },
];

const categoryColor: Expression = ["coalesce", ["get", "color"], colors.Unclassified];
const buildingColor: Expression = ["case", ["boolean", ["feature-state", "selected"], false], "#00d6bd",
  ["boolean", ["global-state", "categories"], true], categoryColor, dayNight("#b0bdca", "#728ba1")];
const roadWidth = (extra: number): Expression => {
  // Convert surveyed metres to pixels at Gitagum's latitude in Web Mercator.
  const width: Expression = ["coalesce", ["get", "width"], ["case", ["==", ["get", "kind"], "Secondary"], 6, 4]];
  return ["interpolate", ["exponential", 2], ["zoom"], 11, 0.65 + extra * .35, 16, ["+", extra, ["*", width, .847]], 21, ["+", extra, ["*", width, 27.1]]];
};

export function urbanStyle(project: Project): StyleSpecification {
  const local = (file: string) => ({ type: "geojson" as const, data: root + file + ".geojson" });
  const empty = { type: "FeatureCollection" as const, features: [] };
  return {
    version: 8,
    state: { night: { default: false }, categories: { default: true }, fallback: { default: DEFAULT_HEIGHT } },
    sources: {
      ...(project.basemap ? { context: project.basemap } : {}),
      areas: { type: "geojson", data: project.areas },
      roads: { type: "geojson", data: project.roads, tolerance: 0.1 },
      junctions: local("junctions"), decks: local("decks"),
      inventory: { type: "geojson", data: empty, tolerance: 0, maxzoom: 18, buffer: 32 },
      // One interior point per surveyed footprint avoids labels per clipped tile fragment.
      anchors: { type: "geojson", data: { type: "FeatureCollection", features: project.buildings.map(b => ({
        type: "Feature", id: b.fid, geometry: { type: "Point", coordinates: b.center },
        properties: { label: b.name || b.label },
      })) } },
      comparison: { type: "geojson", data: empty },
    },
    layers: [
      { id: "ground", type: "background", paint: { "background-color": dayNight("#edf0eb", "#1c2c39") } },
      ...(project.basemap ? geography : []),
      { id: "barangay", type: "line", source: "areas", paint: { "line-width": 1.3, "line-color": dayNight("#708b89", "#829caf"), "line-dasharray": [4, 3] } },
      { id: "selected-boundary", type: "line", source: "areas", filter: ["==", ["get", "name"], "Poblacion"], paint: { "line-width": 2.3, "line-color": dayNight("#088576", "#5ad5c3"), "line-dasharray": [5, 2] } },
      { id: "barangay-labels", type: "symbol", source: "areas", maxzoom: 15, layout: { ...text, "text-field": ["upcase", ["get", "name"]], "text-letter-spacing": .09 }, paint: labelPaint },
      { id: "road-edge", type: "line", source: "roads", layout: roadLayout, paint: { "line-color": dayNight("#bbc4c5", "#14212d"), "line-width": roadWidth(2) } },
      { id: "road-surface", type: "line", source: "roads", layout: roadLayout, paint: { "line-color": dayNight("#ffffff", "#455c70"), "line-width": roadWidth(0) } },
      { id: "deck", type: "fill-extrusion", source: "decks", paint: { "fill-extrusion-height": ["get", "top"], "fill-extrusion-base": ["max", 0, ["-", ["get", "top"], 0.5]], "fill-extrusion-color": "#aebbc6" } },
      ...(project.basemap ? streets : []),
      { id: "project-streets", type: "symbol", source: "roads", filter: ["!=", ["get", "name"], null], layout: { ...streetLabel }, paint: labelPaint },
      { id: "junctions", type: "circle", source: "junctions", minzoom: 14, paint: { "circle-radius": stops(1, 3.2, 6), "circle-color": dayNight("#ffffff", "#253645"), "circle-stroke-width": 1.6, "circle-stroke-color": dayNight("#637d8a", "#98b2c7") } },
      { id: "comparison-area", type: "fill", source: "comparison", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.09 } },
      { id: "comparison-border", type: "line", source: "comparison", paint: { "line-color": ["get", "color"], "line-width": 2, "line-dasharray": [3, 2] } },
      { id: "shadows", type: "fill", source: "inventory", minzoom: 14, layout: { visibility: "none" }, paint: {
        "fill-color": "#162538", "fill-opacity": 0.14, "fill-translate-anchor": "map",
        "fill-translate": ["interpolate", ["exponential", 2], ["zoom"], 14, ["literal", [0.5, 0.6]], 20, ["literal", [26, 34]]] } },
      { id: "footprints", type: "fill", source: "inventory", minzoom: 12, paint: { "fill-color": buildingColor, "fill-opacity": 0.91, "fill-outline-color": dayNight("#475d72", "#9eb1c2") } },
      { id: "buildings", type: "fill-extrusion", source: "inventory", minzoom: 12, layout: { visibility: "none" },
        paint: { "fill-extrusion-color": buildingColor, "fill-extrusion-base": 0, "fill-extrusion-vertical-gradient": true,
          "fill-extrusion-height": ["*", ["coalesce", ["get", "height"], ["number", ["global-state", "fallback"], DEFAULT_HEIGHT]], ["number", ["feature-state", "rise"], 1]] } },
      { id: "building-labels", type: "symbol", source: "anchors", minzoom: 16, layout: { ...text, visibility: "none", "text-size": 11, "text-field": ["get", "label"] }, paint: labelPaint },
      ...(project.basemap ? places : []),
    ],
  };
}
