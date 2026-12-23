import { describe, expect, it } from "vitest";
import { buildNavigationPath } from "@/lib/convoy-navigation";
import type { RouteOption } from "@/lib/convoy-routing";
import {
  decodeTerrarium, findSharpTurn, findTerrainAdvisory, pointAtRouteDistance,
  shouldReduceSpeed, terrainWindow, type TerrainSample,
} from "@/lib/convoy-terrain";

function profile(grade: number, count = 13): TerrainSample[] {
  return Array.from({ length: count }, (_, i) => ({ meters: i * 100, elevation: 500 + i * grade }));
}

const route: RouteOption = {
  mode: "routed", coordinates: [[179.999, 0], [-179.999, 0]], distance: 222.4, duration: 30,
  maneuvers: [
    { type: "depart", offsetMeters: 0 },
    { type: "turn", modifier: "sharp right", offsetMeters: 120 },
    { type: "arrive", offsetMeters: 222.4 },
  ],
};

describe("terrain and speed advisories", () => {
  it("detects sustained uphill and downhill terrain in either direction", () => {
    expect(findTerrainAdvisory(profile(4), 0)).toMatchObject({
      kind: "uphill", gradePercent: 4, startMeters: 0, endMeters: 800, steep: false,
    });
    expect(findTerrainAdvisory(profile(-7), 0)).toMatchObject({
      kind: "downhill", gradePercent: expect.closeTo(7, 3), startMeters: 0, endMeters: 400, steep: true,
    });
    expect(findTerrainAdvisory(profile(-7), 900)?.kind).toBe("downhill");
  });

  it("rejects short spikes, gaps, reversals and terrain already passed", () => {
    expect(findTerrainAdvisory(profile(0), 0)).toBeNull();
    const spike = profile(0);
    spike[3].elevation += 100;
    expect(findTerrainAdvisory(spike, 0)).toBeNull();
    expect(findTerrainAdvisory(profile(7, 5).filter((_, i) => i !== 2), 0)).toBeNull();
    const reversal = profile(8, 5);
    reversal[2].elevation = 490;
    reversal[3].elevation = 480;
    expect(findTerrainAdvisory(reversal, 0)).toBeNull();
    expect(findTerrainAdvisory(profile(7, 5), 400)).toBeNull();
  });

  it("samples the route across the date line and bounds the moving window", () => {
    const path = buildNavigationPath(route);
    expect(Math.abs(pointAtRouteDistance(path, route.distance / 2).lng)).toBeCloseTo(180, 3);
    expect(terrainWindow(2350, 9000)).toEqual({ start: 1000, end: 5000 });
    expect(terrainWindow(2350, 2700)).toEqual({ start: 1000, end: 2700 });
    expect(decodeTerrarium(128, 10, 128)).toBe(10.5);
  });

  it("warns for nearby sharp turns and avoids treating estimates as speed limits", () => {
    const sharp = findSharpTurn(route, 30, null);
    expect(sharp).toEqual({ kind: "sharp-turn", distance: 90 });
    expect(findSharpTurn(route, 140, 50)).toBeNull();
    expect(shouldReduceSpeed(sharp, null, 45)).toBe(true);
    expect(shouldReduceSpeed(sharp, null, 10)).toBe(false);
    const descent = findTerrainAdvisory(profile(-7), 0);
    expect(shouldReduceSpeed(null, descent, null)).toBe(true);
    expect(shouldReduceSpeed(null, descent, 15)).toBe(false);
    expect(shouldReduceSpeed(null, findTerrainAdvisory(profile(7), 0), 60)).toBe(false);
  });
});
