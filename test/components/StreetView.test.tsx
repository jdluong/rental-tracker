// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { GoogleStreetView } from "@/components/map/streetview";

/** A stand-in for Google's Street View library: one panorama 50 m south of the listing, or none. */
const google = vi.hoisted(() => {
  const panoramas: { node: HTMLElement; options: { pano: string; pov: { heading: number } }; setPano: ReturnType<typeof vi.fn>; setPov: ReturnType<typeof vi.fn> }[] = [];
  const state = { coverage: true };
  class StreetViewPanorama {
    setPano = vi.fn();
    setPov = vi.fn();
    setZoom = vi.fn();
    constructor(node: HTMLElement, options: { pano: string; pov: { heading: number } }) {
      panoramas.push({ node, options, setPano: this.setPano, setPov: this.setPov });
    }
  }
  class StreetViewService {
    async getPanorama({ location }: { location: { lat: number; lng: number } }) {
      if (!state.coverage) throw new Error("ZERO_RESULTS");
      const lat = location.lat - 0.00045;
      return {
        data: { location: { pano: `pano@${location.lat}`, latLng: { lat: () => lat, lng: () => location.lng } } },
      };
    }
  }
  const lib = {
    StreetViewPanorama,
    StreetViewService,
    StreetViewSource: { OUTDOOR: "outdoor" },
    StreetViewPreference: { NEAREST: "nearest" },
  };
  return { lib, panoramas, state };
});
vi.mock("@vis.gl/react-google-maps", () => ({ useMapsLibrary: () => google.lib }));

beforeEach(() => {
  google.panoramas.length = 0;
  google.state.coverage = true;
});

describe("V6: Street View in the listing details", () => {
  it("opens the nearest panorama in the details, facing the listing", async () => {
    render(<GoogleStreetView location={{ lat: 37.75, lng: -122.42 }} title="1 Main St" />);
    const view = screen.getByRole("region", { name: "Street View of 1 Main St" });
    await waitFor(() => expect(google.panoramas).toHaveLength(1));
    expect(google.panoramas[0].node).toBe(view);
    expect(google.panoramas[0].options.pano).toBe("pano@37.75");
    // The panorama is south of the listing, so it looks north.
    expect(google.panoramas[0].options.pov.heading).toBeCloseTo(0, 1);
  });

  it("moves the same panorama to another listing instead of making a second one", async () => {
    const { rerender } = render(<GoogleStreetView location={{ lat: 37.75, lng: -122.42 }} title="1 Main St" />);
    await waitFor(() => expect(google.panoramas).toHaveLength(1));
    rerender(<GoogleStreetView location={{ lat: 37.8, lng: -122.42 }} title="2 Oak Ave" />);
    await waitFor(() => expect(google.panoramas[0].setPano).toHaveBeenCalledWith("pano@37.8"));
    expect(google.panoramas).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Street View of 2 Oak Ave" })).toBeInTheDocument();
  });

  it("says so when there's no Street View near the address", async () => {
    google.state.coverage = false;
    render(<GoogleStreetView location={{ lat: 37.75, lng: -122.42 }} title="1 Main St" />);
    expect(await screen.findByText("No Street View near this address.")).toBeInTheDocument();
    expect(google.panoramas).toHaveLength(0);
  });
});
