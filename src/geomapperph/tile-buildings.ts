import type { ExpressionSpecification as Expr, LayerSpecification, MapGeoJSONFeature } from "maplibre-gl";
import { colors, FLOOR_HEIGHT, heightInfo, type Category, type Position } from "./data";

// CARTO uses Protomaps. Accept the equivalent OpenMapTiles and OSM field names too.
const heights = ["height", "render_height", "building:height", "Building_Height", "height_m"];
const levels = ["building:levels", "levels", "floors", "No_of_Floors"];
const uses = ["building:use", "building_use", "Building_Use", "kind_detail", "building", "class", "type"];
const categories: Partial<Record<Category, string[]>> = {
  Residential: ["residential", "house", "apartments", "detached", "terrace", "dormitory", "bungalow", "semidetached_house"],
  Commercial: ["commercial", "office", "retail", "hotel", "shop", "supermarket", "mall", "kiosk", "restaurant"],
  Institutional: ["institutional", "hospital", "clinic", "public", "civic", "community_centre", "sports_hall", "library"],
  Industrial: ["industrial", "factory", "warehouse", "manufacture", "hangar"],
  Government: ["government", "government offices", "townhall", "police", "fire_station", "courthouse"],
  Educational: ["educational", "school", "college", "university", "kindergarten", "education-related facilities"],
  Religious: ["religious", "mosque", "church", "temple", "chapel", "cathedral", "place_of_worship"],
};
const get = (keys: string[]): Expr => ["coalesce", ...keys.map((k): Expr => ["get", k]), ""];
const numeric = (keys: string[]): Expr => ["to-number", get(keys), 0];
const height = numeric(heights);
const floors = numeric(levels);
const base = numeric(["min_height", "render_min_height", "building:min_height"]);
const measured: Expr = ["all", [">", height, 0], ["<=", height, 1200]];
const knownFloors: Expr = ["all", [">", floors, 0], ["<=", floors, 300], ["==", ["floor", floors], floors]];
const rawUse: Expr = ["downcase", ["to-string", get(uses)]];
const categoryColor = Object.entries(categories).reduce<Expr>((rest, [category, values]) =>
  ["case", ["in", rawUse, ["literal", values]], colors[category], rest], ["to-color", colors.Unclassified]);

export function tileDetails(p: Record<string, unknown>, fallback: number) {
  const value = (keys: string[]) => keys.map(k => p[k]).find(v => v != null);
  const raw = String(value(uses) ?? "").toLowerCase();
  const category = Object.keys(categories).find(key => categories[key].includes(raw)) ?? "Unclassified";
  const number = (keys: string[]) => Number(value(keys));
  return { category, type: raw === "yes" ? "" : raw.replace(/_/g, " "),
    ...heightInfo({ height: number(heights), floors: number(levels) }, fallback) };
}

export function volumeHeight(fallback: number): Expr {
  return ["case", measured, height, knownFloors, ["*", FLOOR_HEIGHT, floors], fallback];
}

export function volumeBase(fallback: number): Expr {
  return ["case", ["all", [">", base, 0], ["<", base, volumeHeight(fallback)]],
    ["*", base, ["number", ["feature-state", "convoyRise"], 1]], 0];
}

export function volumeColor(classified: boolean): Expr {
  return ["case", ["boolean", ["feature-state", "convoySelected"], false], "#14c7ab",
    classified ? categoryColor : colors.Unclassified];
}

export function tileLayers(source: string, sourceLayer: string, fallback: number, classified: boolean, dark: boolean): LayerSpecification[] {
  const building = { source, "source-layer": sourceLayer, minzoom: 13 };
  // This tileset includes full outlines and their constituent building parts.
  // Rendering both creates coincident roofs and flickering walls.
  const filter: Expr = ["all", ["==", ["geometry-type"], "Polygon"], ["!=", ["get", "kind"], "building_part"],
    [">=", ["to-number", ["get", "layer"], 0], 0], ["!=", ["get", "hide_3d"], true]];
  const text = { "text-font": ["Montserrat Medium", "Open Sans Regular", "Noto Sans Regular", "Noto Sans CJK JP Regular"], "text-size": 11 };
  const labelPaint = { "text-color": dark ? "#f0f7ff" : "#233748", "text-halo-color": dark ? "#132432" : "#ffffff", "text-halo-width": 1.5 };
  const hidden = { visibility: "none" as const };
  const layers: LayerSpecification[] = [
    { id: "urban-shadow", type: "fill", ...building, filter, layout: hidden,
      paint: { "fill-color": "#081827", "fill-opacity": .14, "fill-translate-anchor": "map",
        "fill-translate": ["interpolate", ["exponential", 2], ["zoom"], 14, ["literal", [.4, .6]], 20, ["literal", [24, 32]]] } },
    { id: "urban-volume", type: "fill-extrusion", ...building, filter, layout: hidden,
      paint: { "fill-extrusion-color": volumeColor(classified), "fill-extrusion-vertical-gradient": true,
        "fill-extrusion-base": volumeBase(fallback),
        "fill-extrusion-height": ["*", volumeHeight(fallback), ["number", ["feature-state", "convoyRise"], 1]],
        "fill-extrusion-opacity": 0, "fill-extrusion-opacity-transition": { duration: 420, delay: 0 } } },
    { id: "urban-labels", type: "symbol", ...building, minzoom: 17, filter,
      layout: { ...text, ...hidden, "text-field": ["coalesce", ["get", "name"], ["get", "addr_housenumber"], ["get", "housenumber"],
        ["case", ["!=", ["id"], null], ["concat", "#", ["slice", ["to-string", ["id"]], -6]], ""]] },
      paint: labelPaint },
  ];
  if (sourceLayer !== "buildings") return layers;
  return [...layers,
    { id: "urban-landmarks", type: "symbol", source, "source-layer": "pois", minzoom: 15,
      filter: ["all", ["has", "name"], ["in", ["get", "kind"], ["literal", ["hospital", "townhall", "university", "school", "library", "museum", "memorial", "place_of_worship", "police", "bus_station", "fire_station", "monument", "mall", "hotel"]]]],
      layout: { ...text, ...hidden, "text-field": ["get", "name"], "text-padding": 7 }, paint: labelPaint },
    { id: "urban-crossings", type: "line", source, "source-layer": "roads", minzoom: 16, layout: hidden,
      filter: ["==", ["get", "kind_detail"], "crossing"],
      paint: { "line-color": dark ? "#f0efe3" : "#576472", "line-width": ["interpolate", ["exponential", 2], ["zoom"], 16, 2, 20, 28], "line-dasharray": [.4, .4] } },
    { id: "urban-crossing-points", type: "circle", source, "source-layer": "pois", minzoom: 16, layout: hidden,
      filter: ["==", ["get", "kind"], "crossing"],
      paint: { "circle-radius": 3, "circle-color": "#f6c35e", "circle-stroke-width": 1, "circle-stroke-color": "#71592c" } },
    { id: "urban-intersections", type: "circle", source, "source-layer": "pois", minzoom: 15, layout: hidden,
      filter: ["in", ["get", "kind"], ["literal", ["traffic_signals", "junction", "motorway_junction", "mini_roundabout"]]],
      paint: { "circle-radius": 3.2, "circle-color": "#157c78", "circle-stroke-width": 1.4, "circle-stroke-color": "#f6faf9" } },
  ];
}

// Use a point inside the actual picked polygon. At high pitch, unprojecting a roof
// click directly would put the marker on the street behind the building.
export function featureAnchor(feature: MapGeoJSONFeature, clicked: Position): Position {
  const g = feature.geometry;
  if (g.type === "Point") return g.coordinates as Position;
  const polygons = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
  let closest = clicked;
  let distance = Infinity;
  for (const rings of polygons) {
    const ys = rings[0].map(p => p[1]);
    const y = (Math.min(...ys) + Math.max(...ys)) / 2;
    const xs: number[] = [];
    for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
      if ((y1 > y) !== (y2 > y)) xs.push(x1 + (y - y1) * (x2 - x1) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i += 2) {
      const x = (xs[i - 1] + xs[i]) / 2;
      const d = Math.hypot(x - clicked[0], y - clicked[1]);
      if (d < distance) { closest = [x, y]; distance = d; }
    }
  }
  return closest;
}
