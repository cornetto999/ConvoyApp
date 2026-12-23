import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppearanceProvider } from "@/components/AppearanceProvider";
import { AppearanceControl } from "@/components/AppearanceControl";
import { APPEARANCE_KEY, getTimeTheme } from "@/lib/appearance";

function showControl() {
  return render(<AppearanceProvider><AppearanceControl /></AppearanceProvider>);
}

describe("scheduled appearance", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 17, 59, 59));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.documentElement.classList.remove("dark", "light");
    localStorage.clear();
  });

  it.each([[5, 59, "dark"], [6, 0, "light"], [17, 59, "light"], [18, 0, "dark"], [0, 0, "dark"]])(
    "uses local clock at %i:%i for %s", (hour, minute, expected) => {
      expect(getTimeTheme(new Date(2026, 11, 22, Number(hour), Number(minute)))).toBe(expected);
    },
  );

  it("defaults to Auto and switches an open page at exactly 6 PM", () => {
    showControl();
    expect(screen.getByRole("button", { name: "Auto" })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement).toHaveClass("light");
    act(() => vi.advanceTimersByTime(1000));
    expect(document.documentElement).toHaveClass("dark");
  });

  it("switches back to light at 6 AM", () => {
    vi.setSystemTime(new Date(2026, 11, 23, 5, 59, 59));
    showControl();
    expect(document.documentElement).toHaveClass("dark");
    act(() => vi.advanceTimersByTime(1000));
    expect(document.documentElement).toHaveClass("light");
  });

  it("remembers a manual choice across remounts and lets Auto restore the schedule", () => {
    const view = showControl();
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    act(() => vi.advanceTimersByTime(1000));
    expect(document.documentElement).toHaveClass("light");
    expect(localStorage.getItem(APPEARANCE_KEY)).toBe("light");
    view.unmount();
    showControl();
    expect(screen.getByRole("button", { name: "Light" })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement).toHaveClass("light");
    fireEvent.click(screen.getByRole("button", { name: "Auto" }));
    expect(document.documentElement).toHaveClass("dark");
  });

  it("rechecks the local clock on wake and syncs preferences from another tab", () => {
    showControl();
    vi.setSystemTime(new Date(2026, 11, 22, 22));
    fireEvent.focus(window);
    expect(document.documentElement).toHaveClass("dark");
    localStorage.setItem(APPEARANCE_KEY, "light");
    fireEvent(window, new StorageEvent("storage", { key: APPEARANCE_KEY, newValue: "light" }));
    expect(document.documentElement).toHaveClass("light");
  });
});
