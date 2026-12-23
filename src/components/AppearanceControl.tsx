import { Clock3, Moon, Sun } from "lucide-react";
import { useAppearance } from "@/lib/appearance";
import { cn } from "@/lib/utils";

const options = [
  { value: "auto", label: "Auto", icon: Clock3 },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const;

export function AppearanceControl() {
  const { appearance, setAppearance } = useAppearance();
  return (
    <div className="flex h-16 items-center justify-end gap-3 bg-background px-4 sm:px-6">
      <span className="hidden text-xs text-muted-foreground sm:inline">
        {appearance === "auto" ? "Dark from 6 PM to 6 AM" : "Appearance"}
      </span>
      <div role="group" aria-label="Appearance" className="inline-flex rounded-full border bg-muted/60 p-1">
        {options.map(({ value, label, icon: Icon }) => (
          <button key={value} type="button" aria-pressed={appearance === value}
            onClick={() => setAppearance(value)}
            title={value === "auto" ? "Dark from 6 PM to 6 AM, using your device's time" : `${label} mode`}
            className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              appearance === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />{label}
          </button>
        ))}
      </div>
    </div>
  );
}
