import type { FormEventHandler } from "react";
import { ArrowRight, Loader2, MapPin, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DestinationSuggestion } from "@/lib/destination-suggestions";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSelect: (suggestion: DestinationSuggestion) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  suggestions: DestinationSuggestion[];
  quickPicks: DestinationSuggestion[];
  searching: boolean;
  searchFailed: boolean;
  submitting: boolean;
  submitLabel: string;
};

export function ConvoyDestinationForm({
  value, onChange, onSelect, onSubmit, suggestions, quickPicks,
  searching, searchFailed, submitting, submitLabel,
}: Props) {
  const choices = suggestions.length ? suggestions : !value.trim() ? quickPicks : [];
  const showingQuickPicks = !value.trim() && !suggestions.length;
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="convoy-destination">Destination</Label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="convoy-destination" value={value} onChange={(event) => onChange(event.target.value)}
            placeholder="Search a place or enter coordinates" className="pl-9" disabled={submitting} required />
        </div>
        {searching && <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Searching places…
        </p>}
        {searchFailed && <p className="text-xs text-muted-foreground">Search is unavailable. Enter latitude, longitude or try the convoy map.</p>}
      </div>
      {choices.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">{showingQuickPicks ? "Mindanao suggestions" : "Search results"}</p>
          <ul className={showingQuickPicks ? "grid gap-2 sm:grid-cols-2" : "max-h-56 space-y-1 overflow-y-auto"}>
            {choices.map((suggestion) => (
              <li key={suggestion.display_name}>
                <button type="button" onClick={() => onSelect(suggestion)}
                  className="flex w-full items-start gap-2 rounded-lg border bg-background p-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium leading-snug">{suggestion.display_name}</span>
                    {suggestion.category && <Badge variant="outline" className="mt-1 text-[10px]">{suggestion.category}</Badge>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Button type="submit" disabled={submitting} className="w-full gap-2">
        {submitting ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
        {submitting ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}
