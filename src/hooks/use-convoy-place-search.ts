import { useEffect, useState } from "react";
import { parseCoordinateSuggestion, searchConvoyPlaces } from "@/lib/convoy-place-search";
import { cachedPlaceSearch, savePlaceSearch } from "@/lib/offline-trips";
import {
  getCuratedDestinationSuggestions,
  mergeDestinationSuggestions,
  type DestinationSuggestion,
} from "@/lib/destination-suggestions";

export function useConvoyPlaceSearch(input: string, enabled: boolean) {
  const [connected, setConnected] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setConnected(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const query = enabled ? input.trim() : "";
  const [result, setResult] = useState<{
    query: string;
    places: DestinationSuggestion[];
    error: boolean;
  } | null>(null);
  const coordinates = parseCoordinateSuggestion(query);
  const shouldSearch = query.length >= 3 && !coordinates;

  useEffect(() => {
    if (!shouldSearch || !connected) return;
    const controller = new AbortController();
    let canceled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const debounce = setTimeout(async () => {
      timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const places = await searchConvoyPlaces(query, controller.signal);
        if (!canceled) {
          savePlaceSearch(query, places);
          setResult({ query, places, error: false });
        }
      } catch {
        if (!canceled) setResult({ query, places: [], error: true });
      } finally {
        clearTimeout(timeout);
      }
    }, 450);

    return () => {
      canceled = true;
      clearTimeout(debounce);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [connected, query, shouldSearch]);

  const current = shouldSearch && result?.query === query ? result : null;
  const cached = shouldSearch ? cachedPlaceSearch(query) : [];
  return {
    suggestions: coordinates ? [coordinates] : shouldSearch
      ? mergeDestinationSuggestions(current?.places.length ? current.places : cached, getCuratedDestinationSuggestions(query, 4))
      : [],
    searching: connected && shouldSearch && !current,
    failed: Boolean(shouldSearch && !cached.length && (!connected || current?.error)),
  };
}
