import { DEFAULT_HEIGHT } from "./data";
import { initialLayers, type Layers } from "./style";

const layersKey = "convoy.3d.layers.v1";
const heights = [3, 4.5, 6, 9, 12, 15];

export function readLayerPreferences(): { layers: Layers; fallback: number } {
  const layers = { ...initialLayers };
  let fallback = DEFAULT_HEIGHT;
  try {
    const saved = JSON.parse(localStorage.getItem(layersKey) ?? "null");
    if (saved && typeof saved === "object") {
      for (const key of Object.keys(layers) as (keyof Layers)[]) {
        if (typeof saved.layers?.[key] === "boolean") layers[key] = saved.layers[key];
      }
      if (heights.includes(saved.fallback)) fallback = saved.fallback;
    }
  } catch {
    // Ignore invalid or unavailable browser storage.
  }
  return { layers, fallback };
}

export function saveLayerPreferences(layers: Layers, fallback: number): void {
  try {
    localStorage.setItem(layersKey, JSON.stringify({ layers, fallback }));
  } catch {
    // Layer controls remain available for this session.
  }
}
