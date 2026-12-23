import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConvoyDestinationForm } from "@/components/ConvoyDestinationForm";

const place = { display_name: "San Isidro, Talakag", lat: 7.07, lon: 125.61, source: "search" as const };

describe("convoy destination form", () => {
  it("lets users choose a search result and submit the destination", () => {
    const onChange = vi.fn();
    const onSelect = vi.fn();
    const onSubmit = vi.fn((event) => event.preventDefault());
    const { rerender } = render(<ConvoyDestinationForm value="San" onChange={onChange} onSelect={onSelect}
      onSubmit={onSubmit} suggestions={[place]} quickPicks={[]} searching={false} searchFailed={false}
      submitting={false} submitLabel="Save destination" />);
    fireEvent.change(screen.getByRole("textbox", { name: "Destination" }), { target: { value: "San Isidro" } });
    expect(onChange).toHaveBeenCalledWith("San Isidro");
    fireEvent.click(screen.getByRole("button", { name: /San Isidro, Talakag/ }));
    expect(onSelect).toHaveBeenCalledWith(place);
    fireEvent.click(screen.getByRole("button", { name: "Save destination" }));
    expect(onSubmit).toHaveBeenCalledOnce();
    rerender(<ConvoyDestinationForm value="" onChange={onChange} onSelect={onSelect} onSubmit={onSubmit}
      suggestions={[]} quickPicks={[place]} searching={false} searchFailed={false} submitting submitLabel="Set destination" />);
    expect(screen.getByText("Mindanao suggestions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  });
});
