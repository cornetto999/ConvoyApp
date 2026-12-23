import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConvoyMapToolbar } from "@/components/ConvoyMapToolbar";

describe("Convoy map toolbar", () => {
  it("exposes labeled icon controls and calls their actions", () => {
    const onLocation = vi.fn();
    const onRecenter = vi.fn();
    const onRoute = vi.fn();
    const onReset = vi.fn();
    render(<ConvoyMapToolbar locationOpen={false} routeOpen={false} following={false} locating={false}
      {...{ onLocation, onRecenter, onRoute, onReset }} />);

    const location = screen.getByRole("button", { name: "Location status" });
    const route = screen.getByRole("button", { name: "Route planner" });
    expect(location).toHaveAttribute("aria-expanded", "false");
    expect(route).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(location);
    fireEvent.click(screen.getByRole("button", { name: "Recenter on my location" }));
    fireEvent.click(route);
    fireEvent.click(screen.getByRole("button", { name: "Reset map view" }));
    expect(onLocation).toHaveBeenCalledOnce();
    expect(onRecenter).toHaveBeenCalledOnce();
    expect(onRoute).toHaveBeenCalledOnce();
    expect(onReset).toHaveBeenCalledOnce();
  });

  it("identifies the open panel to assistive technology", () => {
    render(<ConvoyMapToolbar locationOpen={false} routeOpen following locating
      onLocation={() => {}} onRecenter={() => {}} onRoute={() => {}} onReset={() => {}} />);
    const route = screen.getByRole("button", { name: "Route planner" });
    expect(route).toHaveAttribute("aria-expanded", "true");
    expect(route).toHaveAttribute("aria-controls", "convoy-route-panel");
    expect(screen.getByRole("button", { name: "Recenter on my location" })).toHaveAttribute("aria-pressed", "true");
  });
});
