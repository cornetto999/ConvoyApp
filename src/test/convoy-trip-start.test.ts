import { beforeEach, describe, expect, it, vi } from "vitest";
import { startConvoyTrip } from "@/lib/convoy-trip-start";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));

function updateQuery(result: unknown) {
  return {
    update: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue(result),
  };
}

beforeEach(() => mocks.from.mockReset());

describe("starting a convoy", () => {
  it("starts a forming convoy and records the event", async () => {
    const convoy = { id: "trip", status: "active" };
    const update = updateQuery({ data: convoy, error: null });
    const insert = vi.fn().mockResolvedValue({ error: null });
    mocks.from.mockReturnValueOnce(update).mockReturnValueOnce({ insert });
    await expect(startConvoyTrip("trip", "leader")).resolves.toEqual(convoy);
    expect(update.update).toHaveBeenCalledWith({ status: "active" });
    expect(update.eq).toHaveBeenCalledWith("status", "forming");
    expect(insert).toHaveBeenCalledWith({ convoy_id: "trip", event_type: "convoy.started", user_id: "leader" });
  });

  it("does not record another event if the convoy is already active", async () => {
    const convoy = { id: "trip", status: "active" };
    mocks.from.mockReturnValueOnce(updateQuery({ data: null, error: null }))
      .mockReturnValueOnce({ select: () => ({ eq: () => ({ single: async () => ({ data: convoy, error: null }) }) }) });
    await expect(startConvoyTrip("trip", "leader")).resolves.toEqual(convoy);
    expect(mocks.from).toHaveBeenCalledTimes(2);
  });

  it("reports failures and never starts a completed convoy", async () => {
    const error = new Error("connection failed");
    mocks.from.mockReturnValueOnce(updateQuery({ data: null, error }));
    await expect(startConvoyTrip("trip", "leader")).rejects.toThrow("connection failed");
    mocks.from.mockReturnValueOnce(updateQuery({ data: null, error: null }))
      .mockReturnValueOnce({ select: () => ({ eq: () => ({ single: async () => ({ data: { status: "completed" }, error: null }) }) }) });
    await expect(startConvoyTrip("trip", "leader")).rejects.toThrow("no longer be started");
  });
});
