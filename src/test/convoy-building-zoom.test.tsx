import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ConvoyUrban from "@/geomapperph/ConvoyUrban";

const map = vi.hoisted(() => ({ getStyle: () => ({ layers: [] }), getZoom: () => 16, zoomTo: vi.fn() }));
const stopOrbit = vi.hoisted(() => vi.fn());

vi.mock("@/components/ui/map", () => ({ MapPopup: () => null, useMap: () => ({ map, isLoaded: true }) }));
vi.mock("@/geomapperph/use-urban-layers", () => ({
  perspective: { pitch: 55, bearing: -24 }, transitionMs: 850,
  useOrbit: () => stopOrbit, useTerrain: () => ({ unavailable: false }),
}));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("building zoom on the convoy map", () => {
  it("remains available at close zoom and restores the building layer when tapped", () => {
    const onZoomToBuildings = vi.fn();
    render(<ConvoyUrban enabled onZoomToBuildings={onZoomToBuildings} />);
    const zoom = screen.getByRole("button", { name: "Zoom to buildings near my location" });
    fireEvent.click(screen.getByRole("button", { name: "3D Layers" }));
    const buildings = screen.getByRole("switch", { name: "3D Buildings" });
    fireEvent.click(buildings);
    expect(buildings).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByRole("button", { name: "3D Layers" }));
    fireEvent.click(zoom);
    fireEvent.click(zoom);
    expect(onZoomToBuildings).toHaveBeenCalledTimes(2);
    expect(stopOrbit).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "3D Layers" }));
    expect(screen.getByRole("switch", { name: "3D Buildings" })).toHaveAttribute("aria-checked", "true");
  });

  it("hides the shortcut while another map panel is open", () => {
    const { rerender } = render(<ConvoyUrban enabled onZoomToBuildings={vi.fn()} />);
    rerender(<ConvoyUrban enabled suspended onZoomToBuildings={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Zoom to buildings near my location" })).not.toBeInTheDocument();
    rerender(<ConvoyUrban enabled onZoomToBuildings={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Zoom to buildings near my location" })).toBeInTheDocument();
  });
});
