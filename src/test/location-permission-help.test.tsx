import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocationPermissionHelp } from "@/components/LocationPermissionHelp";
import { isStandaloneWebApp } from "@/lib/geolocation";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("location permission help", () => {
  it("recognizes the iPhone Home Screen app and explains both options", () => {
    vi.stubGlobal("navigator", { userAgent: "iPhone", platform: "iPhone", standalone: true });
    expect(isStandaloneWebApp()).toBe(true);
    render(<LocationPermissionHelp />);
    expect(screen.getByText(/Home Screen app: check Settings/)).toBeInTheDocument();
    expect(screen.getByText(/Home Screen app: check Settings/)).toHaveTextContent("open this site in Safari");
  });

  it("shows Safari instructions in a regular iPhone tab", () => {
    vi.stubGlobal("navigator", { userAgent: "iPhone", platform: "iPhone" });
    expect(isStandaloneWebApp()).toBe(false);
    render(<LocationPermissionHelp />);
    expect(screen.getByText(/In Safari, open Page Menu/)).toBeInTheDocument();
  });

  it("recognizes standalone display mode on other devices", () => {
    vi.stubGlobal("navigator", { userAgent: "Android", platform: "Linux" });
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(isStandaloneWebApp()).toBe(true);
    render(<LocationPermissionHelp />);
    expect(screen.getByText(/Check location access for this web app/)).toBeInTheDocument();
  });
});
