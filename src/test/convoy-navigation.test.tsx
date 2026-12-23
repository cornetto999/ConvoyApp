import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConvoyTurnBanner } from "@/components/ConvoyTurnBanner";
import { buildNavigationPath, formatTurnDistance, getTurnGuidance, projectRouteProgress } from "@/lib/convoy-navigation";
import { haversineMeters, type RouteOption } from "@/lib/convoy-routing";

const segment = haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 0.001 });
const route: RouteOption = {
  mode: "routed",
  coordinates: [[0, 0], [0.001, 0], [0.002, 0], [0.003, 0]],
  distance: segment * 3,
  duration: 60,
  maneuvers: [
    { type: "depart", offsetMeters: 0 },
    { type: "turn", modifier: "right", name: "Rizal Street", offsetMeters: segment },
    { type: "turn", modifier: "left", offsetMeters: segment * 2 },
    { type: "arrive", offsetMeters: segment * 3 },
  ],
};

describe("turn guidance", () => {
  it("projects progress onto the route and advances from right to left", () => {
    const path = buildNavigationPath(route);
    const first = projectRouteProgress(path, { lat: 0, lng: 0.0005 });
    expect(first.meters).toBeCloseTo(segment / 2, 1);
    expect(getTurnGuidance(route, first, { lat: 0, lng: 0.0005 })).toMatchObject({
      kind: "right", instruction: "Turn right", street: "Rizal Street", status: "live",
      turnDistance: expect.closeTo(segment / 2, 1),
    });
    const second = projectRouteProgress(path, { lat: 0, lng: 0.0013 }, {
      position: { lat: 0, lng: 0.0005 }, meters: first.meters,
    });
    expect(getTurnGuidance(route, second, { lat: 0, lng: 0.0013 })?.instruction).toBe("Turn left");
  });

  it("handles previews, arrival, off-route fixes and missing directions", () => {
    expect(getTurnGuidance(route, null)).toMatchObject({ status: "preview", instruction: "Turn right" });
    expect(getTurnGuidance(route, { meters: route.distance, offRouteMeters: 0 }, { lat: 0, lng: 0.003 }))
      .toMatchObject({ status: "arrived", instruction: "You have arrived" });
    const fix = { lat: 0.002, lng: 0.001 };
    const progress = projectRouteProgress(buildNavigationPath(route), fix);
    expect(getTurnGuidance(route, progress, fix)?.status).toBe("off-route");
    expect(getTurnGuidance({ ...route, mode: "direct" }, null)).toBeNull();
    expect(getTurnGuidance({ ...route, maneuvers: undefined }, null)).toBeNull();
    expect(formatTurnDistance(8)).toBe("Now");
    expect(formatTurnDistance(254)).toBe("250 m");
  });

  it("handles routes crossing the date line", () => {
    const crossing: RouteOption = {
      mode: "routed", coordinates: [[179.999, 0], [-179.999, 0]],
      distance: segment * 2, duration: 30,
    };
    const progress = projectRouteProgress(buildNavigationPath(crossing), { lat: 0, lng: 180 });
    expect(progress.offRouteMeters).toBeLessThan(0.1);
    expect(progress.meters).toBeCloseTo(segment, 1);
  });

  it("shows a compact live banner and lets users open the planner without a route", () => {
    const onPlanRoute = vi.fn();
    const { rerender } = render(<ConvoyTurnBanner route={null} position={null} is3D={false} onPlanRoute={onPlanRoute} />);
    fireEvent.click(screen.getByRole("button", { name: "Plan a route for turn guidance" }));
    expect(onPlanRoute).toHaveBeenCalledOnce();
    rerender(<ConvoyTurnBanner route={route} position={{ lat: 0, lng: 0.0005 }} is3D={false} onPlanRoute={onPlanRoute} />);
    expect(screen.getByRole("region", { name: "Turn guidance" })).toHaveTextContent("Turn right");
    expect(screen.getByText("Rizal Street")).toBeInTheDocument();
    rerender(<ConvoyTurnBanner route={route} position={{ lat: 0, lng: 0.0014 }} is3D onPlanRoute={onPlanRoute} />);
    expect(screen.getByRole("region", { name: "Turn guidance" })).toHaveTextContent("Turn left");
  });

  it("labels the last known GPS position during offline guidance", () => {
    render(<ConvoyTurnBanner route={route} position={{ lat: 0, lng: 0.0005 }}
      offline locationStale is3D={false} onPlanRoute={() => {}} />);
    const banner = screen.getByRole("region", { name: "Turn guidance" });
    expect(banner).toHaveTextContent("Last GPS position");
    expect(screen.getByRole("status")).toHaveTextContent("GPS signal lost");
  });
});
