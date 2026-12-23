import { Loader2, LocateFixed, MapPin, RotateCcw, Route } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = {
  locationOpen: boolean;
  routeOpen: boolean;
  following: boolean;
  locating: boolean;
  onLocation: () => void;
  onRecenter: () => void;
  onRoute: () => void;
  onReset: () => void;
};

export function ConvoyMapToolbar({ locationOpen, routeOpen, following, locating, onLocation, onRecenter, onRoute, onReset }: Props) {
  const buttonClass = "size-11 rounded-xl hover:bg-muted hover:text-foreground";
  return (
    <div role="group" aria-label="Map tools"
      className="absolute left-3 top-3 z-30 flex items-center gap-1 rounded-2xl border bg-card/95 p-1 shadow-lg backdrop-blur-md">
      <Button type="button" size="icon" variant={following ? "secondary" : "ghost"} className={buttonClass}
        title="Recenter on my location" aria-label="Recenter on my location" aria-pressed={following}
        aria-busy={locating} onClick={onRecenter}>
        {locating ? <Loader2 className="size-5 animate-spin motion-reduce:animate-none" /> : <LocateFixed className="size-5" />}
      </Button>
      <Button type="button" size="icon" variant={locationOpen ? "secondary" : "ghost"} className={buttonClass}
        title="Location status" aria-label="Location status" aria-expanded={locationOpen}
        aria-controls={locationOpen ? "convoy-location-panel" : undefined} onClick={onLocation}>
        <MapPin className="size-5" />
      </Button>
      <Button type="button" size="icon" variant={routeOpen ? "secondary" : "ghost"} className={buttonClass}
        title="Route planner" aria-label="Route planner" aria-expanded={routeOpen}
        aria-controls={routeOpen ? "convoy-route-panel" : undefined} onClick={onRoute}>
        <Route className="size-5" />
      </Button>
      <span className="mx-0.5 h-6 w-px bg-border" aria-hidden="true" />
      <Button type="button" size="icon" variant="ghost" className={buttonClass}
        title="Reset map view" aria-label="Reset map view" onClick={onReset}>
        <RotateCcw className="size-5" />
      </Button>
    </div>
  );
}
