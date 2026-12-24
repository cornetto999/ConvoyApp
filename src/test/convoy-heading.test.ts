import { describe, expect, it } from "vitest";
import { getFollowHeading, headingDifference } from "@/lib/convoy-heading";
import type { ConvoyFix } from "@/lib/convoy-position";

const fix = (overrides: Partial<ConvoyFix> = {}): ConvoyFix => ({
  lat: 7, lng: 125, accuracy: 5, timestamp: 1_000, speed: 20, heading: null, ...overrides,
});

describe("navigation camera heading", () => {
  it("uses the phone compass course while moving", () => {
    expect(getFollowHeading(fix({ heading: 91 }), null, null)).toBe(91);
  });

  it("keeps the last course while stopped", () => {
    expect(getFollowHeading(fix({ speed: 0, heading: 210 }), null, 88)).toBe(88);
  });

  it("derives a course from moving GPS fixes when the phone has no heading", () => {
    const previous = fix({ lat: 7, timestamp: 1_000 });
    const east = fix({ lat: 7, lng: 125.0002, timestamp: 2_000 });
    expect(getFollowHeading(east, previous, null)).toBeCloseTo(90, 0);
  });

  it("ignores stationary GPS noise and compares bearings across north", () => {
    expect(getFollowHeading(fix({ lat: 7.000001 }), fix({ timestamp: 900 }), 359)).toBe(359);
    expect(headingDifference(359, 1)).toBe(2);
  });
});
