import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConvoyTurnBanner } from "@/components/ConvoyTurnBanner";
import type { RouteOption } from "@/lib/convoy-routing";

vi.mock("@/lib/convoy-terrain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/convoy-terrain")>();
  return {
    ...actual,
    loadTerrainProfile: vi.fn(async () => Array.from({ length: 13 }, (_, i) => ({
      meters: i * 100, elevation: 500 - i * 7,
    }))),
  };
});

const route: RouteOption = {
  mode: "routed", coordinates: [[0, 0], [0.0108, 0]], distance: 1200, duration: 90,
  maneuvers: [
    { type: "depart", offsetMeters: 0 },
    { type: "turn", modifier: "sharp right", offsetMeters: 100 },
    { type: "arrive", offsetMeters: 1200 },
  ],
};

describe("terrain guidance banner", () => {
  it("shows estimated slopes and a speed caution, and clears them off route", async () => {
    const { rerender } = render(<ConvoyTurnBanner route={route} position={{ lat: 0, lng: 0 }}
      speedKph={45} is3D={false} onPlanRoute={() => {}} />);
    expect(await screen.findByText("Steep downhill")).toBeInTheDocument();
    expect(screen.getByText("Reduce speed")).toBeInTheDocument();
    expect(screen.getByText(/Sharp turn in 100 m/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mapzen data" })).toBeInTheDocument();
    rerender(<ConvoyTurnBanner route={route} position={{ lat: 0.01, lng: 0 }}
      speedKph={45} is3D onPlanRoute={() => {}} />);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Off route"));
    expect(screen.queryByText("Reduce speed")).not.toBeInTheDocument();
    expect(screen.queryByText("Steep downhill")).not.toBeInTheDocument();
  });
});
