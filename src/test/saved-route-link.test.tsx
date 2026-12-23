import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { SavedRouteLink } from "@/components/SavedRouteLink";

describe("saved route navigation", () => {
  it("opens the current saved route", () => {
    render(
      <MemoryRouter initialEntries={["/map"]}>
        <Routes>
          <Route path="/map" element={<SavedRouteLink tripId="trip-123" />} />
          <Route path="/offline/:tripId" element={<p>Saved route details</p>} />
        </Routes>
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "View saved route" });
    expect(link).toHaveAttribute("href", "/offline/trip-123");
    fireEvent.click(link);
    expect(screen.getByText("Saved route details")).toBeInTheDocument();
  });

  it("opens the saved routes list when the current route has not been saved", () => {
    render(
      <MemoryRouter>
        <SavedRouteLink saveFailed />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Saved offline routes" });
    expect(link).toHaveAttribute("href", "/offline");
    expect(link).toHaveAttribute("title", "Current route could not be saved. View saved routes.");
  });
});
