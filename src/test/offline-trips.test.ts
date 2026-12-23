import { beforeEach, describe, expect, it } from "vitest";
import { cachedPlaceSearch, forgetOfflineOwner, getOfflineOwner, rememberOfflineOwner, savePlaceSearch } from "@/lib/offline-trips";

const hill = { display_name: "Hill Road, Bukidnon", lat: 7.07, lon: 125.61, source: "search" as const };

describe("offline place searches", () => {
  beforeEach(() => localStorage.clear());

  it("restores exact and partial searches without mixing accounts", async () => {
    savePlaceSearch("Hill Road", [hill]);
    expect(cachedPlaceSearch("Hill Road")).toEqual([]);
    rememberOfflineOwner("first");
    savePlaceSearch(" Hill Road ", [hill]);
    expect(cachedPlaceSearch("hill road")).toEqual([hill]);
    expect(cachedPlaceSearch("Bukidnon")).toEqual([hill]);
    rememberOfflineOwner("second");
    expect(getOfflineOwner()).toBe("second");
    expect(cachedPlaceSearch("hill road")).toEqual([]);
    await forgetOfflineOwner();
    expect(getOfflineOwner()).toBeNull();
  });

  it("keeps only the most recent searches and replaces repeated queries", () => {
    rememberOfflineOwner("first");
    for (let i = 0; i < 45; i++) savePlaceSearch(`Road ${i}`, [{ ...hill, display_name: `Road ${i}` }]);
    savePlaceSearch("ROAD 44", [{ ...hill, display_name: "Updated Road" }]);
    expect(cachedPlaceSearch("Road 44")).toEqual([{ ...hill, display_name: "Updated Road" }]);
    expect(cachedPlaceSearch("Road 0")).toEqual([]);
    expect(JSON.parse(localStorage.getItem("convoy.offline.places.v1.first")!)).toHaveLength(40);
  });
});
