import type { Coordinate } from "./convoy-position";
import type { NavigationPath } from "./convoy-navigation";
import type { RouteOption } from "./convoy-routing";

const TILE_ZOOM = 12;
const TILE_SIZE = 256;
const WORLD_PIXELS = TILE_SIZE * 2 ** TILE_ZOOM;
const SAMPLE_METERS = 100;
const WINDOW_METERS = 1000;
const TILE_CACHE_LIMIT = 48;
const MAX_WINDOW_TILES = 24;
const MAX_LATITUDE = 85.05112878;

export type TerrainSample = { meters: number; elevation: number };
export type TerrainAdvisory = {
  kind: "uphill" | "downhill";
  gradePercent: number;
  startMeters: number;
  endMeters: number;
  steep: boolean;
};
export type SharpTurnAdvisory = { kind: "sharp-turn"; distance: number };

type Pixel = { x: number; y: number };
type Tile = { pixels: Uint8ClampedArray; source: string };
const tileCache = new Map<string, Tile>();
const pendingTiles = new Map<string, Promise<Tile>>();

function wrapLongitude(lng: number) {
  return ((lng + 540) % 360) - 180;
}

export function pointAtRouteDistance(path: NavigationPath, meters: number): Coordinate {
  const target = path.distance > 0 ? Math.max(0, Math.min(1, meters / path.distance)) * path.length : 0;
  let low = 0;
  let high = path.cumulative.length - 1;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (path.cumulative[mid] < target) low = mid + 1;
    else high = mid;
  }
  const end = Math.max(1, low);
  const [aLng, aLat] = path.coordinates[end - 1];
  const [bLng, bLat] = path.coordinates[end];
  const segment = path.cumulative[end] - path.cumulative[end - 1];
  const fraction = segment ? (target - path.cumulative[end - 1]) / segment : 0;
  return { lat: aLat + (bLat - aLat) * fraction, lng: wrapLongitude(aLng + wrapLongitude(bLng - aLng) * fraction) };
}

export function terrainWindow(progress: number, distance: number) {
  const anchor = Math.floor(Math.max(0, progress) / WINDOW_METERS) * WINDOW_METERS;
  return {
    start: Math.max(0, anchor - WINDOW_METERS),
    end: Math.min(distance, anchor + WINDOW_METERS * 3),
  };
}

function worldPixel({ lat, lng }: Coordinate): Pixel | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > MAX_LATITUDE) return null;
  return {
    x: (wrapLongitude(lng) + 180) / 360 * WORLD_PIXELS - 0.5,
    y: (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * WORLD_PIXELS - 0.5,
  };
}

function pixelAddress(x: number, y: number) {
  const worldX = ((x % WORLD_PIXELS) + WORLD_PIXELS) % WORLD_PIXELS;
  const worldY = Math.max(0, Math.min(WORLD_PIXELS - 1, y));
  const tileX = Math.floor(worldX / TILE_SIZE);
  const tileY = Math.floor(worldY / TILE_SIZE);
  return { key: `${TILE_ZOOM}/${tileX}/${tileY}`, offset: ((worldY % TILE_SIZE) * TILE_SIZE + worldX % TILE_SIZE) * 4 };
}

export function decodeTerrarium(red: number, green: number, blue: number) {
  return red * 256 + green + blue / 256 - 32768;
}

async function loadTile(key: string): Promise<Tile> {
  const cached = tileCache.get(key);
  if (cached) {
    tileCache.delete(key);
    tileCache.set(key, cached);
    return cached;
  }
  const pending = pendingTiles.get(key);
  if (pending) return pending;
  const request = (async () => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Terrain tile unavailable");
      const source = response.headers.get("x-amz-meta-x-imagery-sources") ?? "";
      const blob = await response.blob();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = TILE_SIZE;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Terrain canvas unavailable");
      if (typeof createImageBitmap === "function") {
        const image = await createImageBitmap(blob, { colorSpaceConversion: "none" });
        try {
          if (image.width !== TILE_SIZE || image.height !== TILE_SIZE) throw new Error("Unexpected terrain tile size");
          context.drawImage(image, 0, 0);
        } finally {
          image.close();
        }
      } else {
        const url = URL.createObjectURL(blob);
        try {
          const image = new Image();
          image.src = url;
          await image.decode();
          if (image.naturalWidth !== TILE_SIZE || image.naturalHeight !== TILE_SIZE) throw new Error("Unexpected terrain tile size");
          context.drawImage(image, 0, 0);
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      const tile = { pixels: context.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data, source };
      tileCache.set(key, tile);
      if (tileCache.size > TILE_CACHE_LIMIT) tileCache.delete(tileCache.keys().next().value);
      return tile;
    } finally {
      window.clearTimeout(timeout);
    }
  })();
  pendingTiles.set(key, request);
  try {
    return await request;
  } finally {
    pendingTiles.delete(key);
  }
}

/** Samples the existing Mapzen terrain tiles along a bounded section of the route. */
export async function loadTerrainProfile(
  path: NavigationPath, start: number, end: number, signal: AbortSignal,
): Promise<TerrainSample[]> {
  if (signal.aborted || end - start < SAMPLE_METERS * 4 || path.coordinates.length < 2) return [];
  const samples: { meters: number; pixel: Pixel }[] = [];
  for (let meters = start; meters <= end; meters += SAMPLE_METERS) {
    const pixel = worldPixel(pointAtRouteDistance(path, meters));
    if (!pixel) return [];
    samples.push({ meters, pixel });
  }
  const keys = new Set<string>();
  for (const { pixel } of samples) {
    const x = Math.floor(pixel.x);
    const y = Math.floor(pixel.y);
    for (const dx of [0, 1]) for (const dy of [0, 1]) keys.add(pixelAddress(x + dx, y + dy).key);
  }
  if (keys.size > MAX_WINDOW_TILES) return [];
  const tiles = new Map(await Promise.all([...keys].map(async (key) => [key, await loadTile(key)] as const)));
  if (signal.aborted) return [];
  return samples.flatMap(({ meters, pixel }) => {
    const x = Math.floor(pixel.x);
    const y = Math.floor(pixel.y);
    const fx = pixel.x - x;
    const fy = pixel.y - y;
    let elevation = 0;
    for (const dx of [0, 1]) for (const dy of [0, 1]) {
      const { key, offset } = pixelAddress(x + dx, y + dy);
      const pixels = tiles.get(key)?.pixels;
      if (!pixels || pixels[offset + 3] === 0) return [];
      const height = decodeTerrarium(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
      if (height < -11000 || height > 9000) return [];
      elevation += height * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
    }
    return [{ meters, elevation }];
  });
}

function median(a: number, b: number, c: number) {
  return [a, b, c].sort((x, y) => x - y)[1];
}

/** Find sustained terrain changes using multiple samples, rejecting gaps and reversals. */
export function findTerrainAdvisory(samples: TerrainSample[], progress: number): TerrainAdvisory | null {
  if (samples.length < 5) return null;
  const heights = samples.map((sample, i) => i > 0 && i < samples.length - 1
    ? median(samples[i - 1].elevation, sample.elevation, samples[i + 1].elevation) : sample.elevation);
  const candidates: TerrainAdvisory[] = [];
  for (let i = 0; i < samples.length - 4; i++) {
    for (const [steps, threshold, steep] of [[8, 3, false], [4, 6, true]] as const) {
      const j = i + steps;
      if (j >= samples.length) continue;
      const start = samples[i].meters;
      const end = samples[j].meters;
      const length = end - start;
      if (length < steps * SAMPLE_METERS - 1 || start > progress + 300 || end < progress + 50) continue;
      const grade = (heights[j] - heights[i]) / length * 100;
      // Extreme terrain changes often indicate cliffs, water, or a bridge crossing.
      if (Math.abs(grade) < threshold || Math.abs(grade) > 25) continue;
      const direction = Math.sign(grade);
      let supporting = 0;
      let reversal = false;
      for (let k = i + 1; k <= j; k++) {
        const distance = samples[k].meters - samples[k - 1].meters;
        if (distance <= 0 || distance > SAMPLE_METERS + 1) { reversal = true; break; }
        const segmentGrade = (heights[k] - heights[k - 1]) / distance * 100 * direction;
        if (segmentGrade >= 1) supporting++;
        if (segmentGrade < -2) reversal = true;
      }
      if (reversal || supporting < Math.ceil(steps * 0.75)) continue;
      if (start <= progress) {
        const current = samples.findIndex((sample, index) => index > i && sample.meters > progress);
        if (current > i && current <= j) {
          const currentGrade = (heights[current] - heights[current - 1])
            / (samples[current].meters - samples[current - 1].meters) * 100 * direction;
          if (currentGrade < 0.5) continue;
        }
      }
      candidates.push({ kind: grade > 0 ? "uphill" : "downhill", gradePercent: Math.abs(grade),
        startMeters: start, endMeters: end, steep });
    }
  }
  candidates.sort((a, b) => Math.max(0, a.startMeters - progress) - Math.max(0, b.startMeters - progress)
    || Number(b.steep) - Number(a.steep) || b.endMeters - a.endMeters);
  return candidates[0] ?? null;
}

export function findSharpTurn(route: RouteOption, progress: number, speedKph: number | null): SharpTurnAdvisory | null {
  const lookAhead = speedKph === null ? 150 : Math.max(100, Math.min(350, speedKph / 3.6 * 5));
  const maneuver = route.maneuvers?.find(({ type, modifier, offsetMeters }) =>
    type !== "depart" && offsetMeters >= progress - 10 && offsetMeters - progress <= lookAhead
    && (modifier === "uturn" || modifier?.startsWith("sharp ")));
  return maneuver ? { kind: "sharp-turn", distance: Math.max(0, maneuver.offsetMeters - progress) } : null;
}

/** Advisory thresholds are heuristics and never represent a posted speed limit. */
export function shouldReduceSpeed(
  sharp: SharpTurnAdvisory | null, terrain: TerrainAdvisory | null, speedKph: number | null,
) {
  if (sharp && (speedKph === null || speedKph >= 25)) return true;
  return terrain?.kind === "downhill" && (terrain.steep
    ? speedKph === null || speedKph >= 35
    : speedKph !== null && speedKph >= 60);
}
