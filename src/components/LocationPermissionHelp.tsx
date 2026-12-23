import { isStandaloneWebApp } from "@/lib/geolocation";

export function LocationPermissionHelp() {
  const standalone = isStandaloneWebApp();
  const appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {appleMobile && standalone
        ? "Home Screen app: check Settings → Privacy & Security → Location Services. You can also open this site in Safari and choose Page Menu → Website Settings → Location → Ask or Allow. Return here and request location again."
        : appleMobile
          ? "In Safari, open Page Menu → Website Settings → Location and choose Ask or Allow. Check Settings → Privacy & Security → Location Services, then request location again."
          : standalone
            ? "Check location access for this web app and your device’s Location Services. You can also open the site in your browser and request location there."
            : "Allow location for this site in your browser settings and check your device’s Location Services. Then request location again."}
    </p>
  );
}
