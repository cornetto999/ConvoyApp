import type { StyleSpecification } from "maplibre-gl";

// The saved route and GPS markers are drawn locally on this tile-free style.
export const offlineMapStyles = {
  light: {
    version: 8, sources: {},
    layers: [{ id: "offline-background", type: "background", paint: { "background-color": "#e8edf0" } }],
  } satisfies StyleSpecification,
  dark: {
    version: 8, sources: {},
    layers: [{ id: "offline-background", type: "background", paint: { "background-color": "#202b35" } }],
  } satisfies StyleSpecification,
};
