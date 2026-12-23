import { Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ConvoyStatus } from "@/types/convoy";

type Props = {
  status: ConvoyStatus | null;
  isLeader: boolean;
  navigationStarted: boolean;
  starting: boolean;
  offlineRoute: boolean;
  online: boolean;
  onStart: () => void;
  onStop: () => void;
};

export function ConvoyTripControl({
  status, isLeader, navigationStarted, starting, offlineRoute, online, onStart, onStop,
}: Props) {
  if (status === "completed" || (!status && !offlineRoute)) return null;
  const waiting = status === "forming" && !isLeader;
  return (
    <div className="flex min-h-12 items-center justify-between gap-2 border-t border-border/70 px-3 py-1.5 sm:px-4">
      <p className="min-w-0 text-xs text-muted-foreground" role="status">
        {navigationStarted ? "Navigation active on this device" : waiting ? "Waiting for the leader to start"
          : status === "forming" ? "Ready to start the convoy" : "Start navigation on this device"}
      </p>
      {!waiting && (navigationStarted ? (
        <Button type="button" size="sm" variant="outline" className="shrink-0 gap-2" onClick={onStop}>
          <Square className="size-4" aria-hidden="true" /> Stop navigation
        </Button>
      ) : (
        <Button type="button" size="sm" className="shrink-0 gap-2" disabled={starting || (status === "forming" && !online)} onClick={onStart}>
          <Play className="size-4" aria-hidden="true" /> {starting ? "Starting…" : "Start trip"}
        </Button>
      ))}
    </div>
  );
}
