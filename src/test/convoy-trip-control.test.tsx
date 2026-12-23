import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConvoyTripControl } from "@/components/ConvoyTripControl";

afterEach(cleanup);

const defaults = {
  status: "forming" as const, isLeader: true, navigationStarted: false, starting: false,
  offlineRoute: false, online: true, onStart: vi.fn(), onStop: vi.fn(),
};

describe("trip controls on the map", () => {
  it("lets the leader start a forming convoy", () => {
    render(<ConvoyTripControl {...defaults} />);
    fireEvent.click(screen.getByRole("button", { name: "Start trip" }));
    expect(defaults.onStart).toHaveBeenCalledOnce();
  });

  it("waits for the leader and disables starting while offline", () => {
    const { rerender } = render(<ConvoyTripControl {...defaults} isLeader={false} />);
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for the leader");
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<ConvoyTripControl {...defaults} online={false} />);
    expect(screen.getByRole("button", { name: "Start trip" })).toBeDisabled();
  });

  it("offers local navigation for active and saved offline trips", () => {
    const { rerender } = render(<ConvoyTripControl {...defaults} status="active" isLeader={false} />);
    expect(screen.getByRole("button", { name: "Start trip" })).toBeEnabled();
    rerender(<ConvoyTripControl {...defaults} status={null} offlineRoute online={false} />);
    expect(screen.getByRole("button", { name: "Start trip" })).toBeEnabled();
    rerender(<ConvoyTripControl {...defaults} status="active" navigationStarted />);
    fireEvent.click(screen.getByRole("button", { name: "Stop navigation" }));
    expect(defaults.onStop).toHaveBeenCalledOnce();
    rerender(<ConvoyTripControl {...defaults} status="completed" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
