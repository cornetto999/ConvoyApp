import { FolderOpen, Route } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

export function SavedRouteLink({ tripId, saveFailed = false }: { tripId?: string; saveFailed?: boolean }) {
  const label = tripId ? "View saved route" : "Saved offline routes";
  const Icon = tripId ? Route : FolderOpen;
  return (
    <Button asChild variant="outline" size="sm" className="h-10 shrink-0 gap-1.5 rounded-lg px-2.5 hover:bg-muted hover:text-foreground sm:px-3">
      <Link to={tripId ? `/offline/${tripId}` : "/offline"} aria-label={label}
        title={saveFailed ? "Current route could not be saved. View saved routes." : label}>
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span className="text-xs sm:hidden">{tripId ? "View saved" : "Saved routes"}</span>
        <span className="hidden text-xs sm:inline">{tripId ? "View saved route" : "Saved routes"}</span>
      </Link>
    </Button>
  );
}
