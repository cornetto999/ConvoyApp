import { isValidCoordinate, type Coordinate } from "./convoy-position";
import { parseDrivingRoute, type RouteOption } from "./convoy-routing";
import type { DestinationSuggestion } from "./destination-suggestions";

const OWNER_KEY = "convoy.offline.owner.v1";
const PLACES_PREFIX = "convoy.offline.places.v1.";
const DB_NAME = "convoy-offline-v1";
const STORE = "trips";
const MAX_TRIPS = 20;
const MAX_SEARCHES = 40;

export type OfflineDestination = Coordinate & { name: string };
export type OfflineTrip = {
  key: string;
  id: string;
  ownerId: string;
  convoyId: string;
  convoyName: string;
  destination: OfflineDestination;
  origin: Coordinate;
  route: RouteOption;
  savedAt: number;
};
export type OfflineTripInput = Pick<OfflineTrip, "ownerId" | "convoyId" | "convoyName" | "destination" | "origin" | "route">;

export function getOfflineOwner(): string | null {
  try { return localStorage.getItem(OWNER_KEY); } catch { return null; }
}

export function rememberOfflineOwner(ownerId: string) {
  try {
    const previous = getOfflineOwner();
    if (previous === ownerId) return;
    localStorage.setItem(OWNER_KEY, ownerId);
    if (previous) void clearOwnerData(previous);
  } catch { /* Device storage may be unavailable. */ }
}

export async function forgetOfflineOwner() {
  const owner = getOfflineOwner();
  try { localStorage.removeItem(OWNER_KEY); } catch { /* Storage may be unavailable. */ }
  if (owner) await clearOwnerData(owner);
}

let database: Promise<IDBDatabase> | undefined;
function openDatabase(): Promise<IDBDatabase> {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === "undefined") { reject(new Error("Device storage is unavailable")); return; }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: "key" });
        store.createIndex("ownerId", "ownerId");
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => { request.result.close(); database = undefined; };
        resolve(request.result);
      };
      request.onerror = () => reject(request.error ?? new Error("Device storage is unavailable"));
      request.onblocked = () => reject(new Error("Device storage is busy"));
    }).catch((error) => { database = undefined; throw error; });
  }
  return database;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("Device storage was interrupted"));
  });
}

function validTrip(trip: OfflineTrip): OfflineTrip | null {
  if (!trip || typeof trip.id !== "string" || typeof trip.ownerId !== "string"
    || typeof trip.convoyId !== "string" || !trip.destination
    || !isValidCoordinate(trip.destination.lat, trip.destination.lng)
    || !trip.origin || !isValidCoordinate(trip.origin.lat, trip.origin.lng)) return null;
  const route = parseDrivingRoute(trip.route);
  return route ? { ...trip, route } : null;
}

export async function listOfflineTrips(ownerId: string): Promise<OfflineTrip[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE, "readonly");
  const trips = await requestResult(tx.objectStore(STORE).index("ownerId").getAll(ownerId)) as OfflineTrip[];
  return trips.map(validTrip).filter((trip): trip is OfflineTrip => Boolean(trip))
    .sort((a, b) => b.savedAt - a.savedAt);
}

export async function getOfflineTrip(ownerId: string, id: string): Promise<OfflineTrip | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE, "readonly");
  const trip = await requestResult(tx.objectStore(STORE).get(`${ownerId}:${id}`)) as OfflineTrip | undefined;
  return trip ? validTrip(trip) : null;
}

export async function latestOfflineTrip(ownerId: string, convoyId: string): Promise<OfflineTrip | null> {
  return (await listOfflineTrips(ownerId)).find((trip) => trip.convoyId === convoyId) ?? null;
}

export async function saveOfflineTrip(input: OfflineTripInput): Promise<OfflineTrip> {
  const route = parseDrivingRoute(input.route);
  if (!route || !input.destination || !isValidCoordinate(input.destination.lat, input.destination.lng)
    || !input.origin || !isValidCoordinate(input.origin.lat, input.origin.lng)
    || getOfflineOwner() !== input.ownerId) throw new Error("A signed-in account and driving route are required");
  const db = await openDatabase();
  if (getOfflineOwner() !== input.ownerId) throw new Error("Account changed");
  const tx = db.transaction(STORE, "readwrite");
  const done = transactionDone(tx);
  const store = tx.objectStore(STORE);
  const existing = await requestResult(store.index("ownerId").getAll(input.ownerId)) as OfflineTrip[];
  const match = existing.find((trip) => trip.convoyId === input.convoyId
    && trip.destination.lat === input.destination.lat && trip.destination.lng === input.destination.lng);
  const id = match?.id ?? (typeof crypto.randomUUID === "function"
    ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const trip: OfflineTrip = { ...input, route, id, key: `${input.ownerId}:${id}`, savedAt: Date.now() };
  store.put(trip);
  const others = existing.filter((item) => item.id !== id).sort((a, b) => b.savedAt - a.savedAt);
  for (const item of others.slice(MAX_TRIPS - 1)) store.delete(item.key);
  await done;
  return trip;
}

export async function deleteOfflineTrip(ownerId: string, id: string) {
  const db = await openDatabase();
  const tx = db.transaction(STORE, "readwrite");
  const done = transactionDone(tx);
  tx.objectStore(STORE).delete(`${ownerId}:${id}`);
  await done;
}

async function clearOwnerData(ownerId: string) {
  try { localStorage.removeItem(PLACES_PREFIX + ownerId); } catch { /* Storage may be unavailable. */ }
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE, "readwrite");
    const done = transactionDone(tx);
    const store = tx.objectStore(STORE);
    const keys = await requestResult(store.index("ownerId").getAllKeys(ownerId));
    for (const key of keys) store.delete(key);
    await done;
  } catch { /* Storage may be unavailable. */ }
}

type PlaceSearch = { query: string; places: DestinationSuggestion[]; savedAt: number };
function readSearches(ownerId: string): PlaceSearch[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(PLACES_PREFIX + ownerId) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

export function savePlaceSearch(query: string, places: DestinationSuggestion[]) {
  const owner = getOfflineOwner();
  if (!owner || !places.length) return;
  const normalized = query.trim().toLowerCase();
  try {
    const searches = readSearches(owner).filter((item) => item.query !== normalized);
    searches.unshift({ query: normalized, places: places.slice(0, 8), savedAt: Date.now() });
    localStorage.setItem(PLACES_PREFIX + owner, JSON.stringify(searches.slice(0, MAX_SEARCHES)));
  } catch { /* Search still works when device storage is full. */ }
}

export function cachedPlaceSearch(query: string): DestinationSuggestion[] {
  const owner = getOfflineOwner();
  if (!owner) return [];
  const normalized = query.trim().toLowerCase();
  if (normalized.length < 3) return [];
  const searches = readSearches(owner);
  const exact = searches.find((item) => item.query === normalized);
  if (exact) return exact.places;
  const results = searches.flatMap((item) => item.places ?? [])
    .filter((place) => place.display_name?.toLowerCase().includes(normalized));
  return [...new Map(results.map((place) => [place.display_name, place])).values()].slice(0, 8);
}
