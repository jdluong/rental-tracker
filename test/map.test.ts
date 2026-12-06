import { describe, expect, it } from "vitest";
import {
  centerForVisibleArea,
  fitPadding,
  insetsFromCards,
  NO_INSETS,
  pinLabel,
  pointBox,
  previewPlacement,
  revealDelta,
} from "@/components/map/types";

describe("V2: map pins", () => {
  it("labels pins with a short price", () => {
    expect(pinLabel(2400)).toBe("$2.4k");
    expect(pinLabel(3000)).toBe("$3k");
    expect(pinLabel(3250)).toBe("$3.3k");
    expect(pinLabel(950)).toBe("$950");
    expect(pinLabel(null)).toBe("•");
  });
});

describe("UI9: the map pans into the part the cards leave visible", () => {
  const size = { width: 1000, height: 600 };

  it("leaves a pin alone when it's already in view", () => {
    expect(revealDelta(pointBox({ x: 300, y: 300 }), size, { right: 400, bottom: 0 })).toEqual({ x: 0, y: 0 });
  });

  it("pans just enough to bring a pin out from under a card on the right", () => {
    // Visible width 600; the pin at 800 is under the card, and must end 48px inside: 552.
    expect(revealDelta(pointBox({ x: 800, y: 300 }), size, { right: 400, bottom: 0 })).toEqual({ x: 248, y: 0 });
  });

  it("pans the other way for a pin off the top or left edge, and above a bottom sheet", () => {
    expect(revealDelta(pointBox({ x: -20, y: 10 }), size, NO_INSETS)).toEqual({ x: -68, y: -38 });
    expect(revealDelta(pointBox({ x: 500, y: 500 }), size, { right: 0, bottom: 300 })).toEqual({ x: 0, y: 248 });
  });

  it("centers the pin when the visible part is too small for the margins", () => {
    expect(revealDelta(pointBox({ x: 0, y: 300 }), { width: 100, height: 600 }, { right: 40, bottom: 0 })).toEqual({ x: -30, y: 0 });
  });

  it("D14: brings a wide pin wholly into view, not just its middle", () => {
    // A pin 300px wide whose middle is in view, but its right half under a card at 600.
    const pin = { left: 400, top: 290, right: 700, bottom: 310 };
    expect(revealDelta(pin, size, { right: 400, bottom: 0 })).toEqual({ x: 148, y: 0 });
    expect(revealDelta({ ...pin, left: 100, right: 400 }, size, { right: 400, bottom: 0 })).toEqual({ x: 0, y: 0 });
  });

  it("centers a selected pin in the visible part: shifted by half of each inset", () => {
    expect(centerForVisibleArea({ x: 100, y: 100 }, { right: 400, bottom: 0 })).toEqual({ x: 300, y: 100 });
  });

  it("keeps fitted pins clear of the cards", () => {
    expect(fitPadding({ right: 400, bottom: 0 })).toEqual({ top: 48, left: 48, right: 448, bottom: 48 });
  });

  describe("insets from the cards over the pane", () => {
    const pane = { left: 400, top: 100, right: 1400, bottom: 900, width: 1000, height: 800 };
    const card = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });

    it("desktop: cards down the right side cover up to the leftmost one", () => {
      // Details at the right edge, destinations to its left.
      const details = card(1008, 112, 380, 776);
      const destinations = card(616, 112, 360, 500);
      expect(insetsFromCards(pane, [details, destinations])).toEqual({ right: 784, bottom: 0 });
    });

    it("phone: a bottom sheet covers the bottom", () => {
      expect(insetsFromCards(pane, [card(400, 500, 1000, 400)])).toEqual({ right: 0, bottom: 400 });
    });

    it("ignores a card over the whole pane (details full screen) and hidden ones", () => {
      expect(insetsFromCards(pane, [card(400, 100, 1000, 800), card(0, 0, 0, 0)])).toEqual(NO_INSETS);
    });
  });
});

describe("UI12: the listing preview card along the top of the map", () => {
  const pane = { left: 400, top: 100, right: 1260, width: 860, height: 640 };
  const rect = (left: number, top: number, width: number, height: number) => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
  });
  const button = rect(1120, 112, 128, 38); // Destinations, top right

  it("sits at the top, right of the map controls and left of the Destinations button", () => {
    expect(previewPlacement(pane, [button])).toEqual({ top: 12, left: 56, right: 152 });
  });

  it("with details open, drops below the button and stays left of the details card", () => {
    const details = rect(868, 112, 380, 616);
    const movedButton = rect(728, 112, 128, 38);
    expect(previewPlacement(pane, [movedButton, details])).toEqual({ top: 58, left: 56, right: 404 });
  });

  it("beside the destinations card when it's open (and the button is gone)", () => {
    const destinations = rect(888, 112, 360, 400);
    expect(previewPlacement(pane, [destinations])).toEqual({ top: 12, left: 56, right: 384 });
  });

  it("on a narrow phone map, below the button, full width; a bottom sheet doesn't matter", () => {
    const phone = { left: 0, top: 300, right: 412, width: 412, height: 500 };
    const phoneButton = rect(272, 312, 128, 38);
    const sheet = rect(0, 500, 412, 300);
    expect(previewPlacement(phone, [phoneButton, sheet])).toEqual({ top: 58, left: 56, right: 12 });
  });
});

describe("UI12: the preview card covers the top of the map", () => {
  const size = { width: 1000, height: 600 };

  it("brings a pin out from under the preview card", () => {
    // Card down to 82px: a pin at 60 must end 48px below it, at 130.
    expect(revealDelta(pointBox({ x: 500, y: 60 }), size, { right: 0, bottom: 0, top: 82 })).toEqual({ x: 0, y: -70 });
  });

  it("centers a selected pin below it, and fits pins below it", () => {
    expect(centerForVisibleArea({ x: 100, y: 100 }, { right: 0, bottom: 0, top: 80 })).toEqual({ x: 100, y: 60 });
    expect(fitPadding({ right: 0, bottom: 0, top: 80 }).top).toBe(128);
  });

  it("measures the preview card as a top inset", () => {
    const pane = { left: 0, top: 100, right: 1000, bottom: 700, width: 1000, height: 600 };
    expect(insetsFromCards(pane, [], [{ top: 112, height: 70 }])).toEqual({ right: 0, bottom: 0, top: 82 });
  });
});

describe("UI12: a phone centers the preview card at the top", () => {
  const phone = { left: 0, top: 300, right: 412, width: 412, height: 500 };
  const rect = (left: number, top: number, width: number, height: number) => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
  });

  it("the same room on both sides: clear of OpenStreetMap's zoom buttons on the left", () => {
    expect(previewPlacement(phone, [rect(0, 500, 412, 300)], { left: 56, center: true })).toEqual({
      top: 12,
      left: 56,
      right: 56,
    });
  });

  it("with Google's map (no controls at the top left), nearly full width", () => {
    expect(previewPlacement(phone, [], { left: 12, center: true })).toEqual({ top: 12, left: 12, right: 12 });
  });

  it("below the Destinations button, still centered", () => {
    const button = rect(272, 312, 128, 38);
    expect(previewPlacement(phone, [button], { left: 56, center: true })).toEqual({ top: 58, left: 56, right: 56 });
  });
});

describe("UI21: the listing details card on the map's left keeps pins clear of it", () => {
  const pane = { left: 400, top: 100, right: 1400, bottom: 900, width: 1000, height: 800 };
  const card = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });

  it("the details card covers the left, while the destinations card covers the right", () => {
    const details = card(412, 112, 400, 776);
    const destinations = card(1028, 112, 360, 500);
    expect(insetsFromCards(pane, [destinations], [], [details])).toEqual({ right: 372, bottom: 0, left: 412 });
  });

  it("a phone's full-screen details cover nothing to pan around", () => {
    expect(insetsFromCards(pane, [], [], [card(0, 0, 1000, 900)])).toEqual(NO_INSETS);
  });

  it("a pin under the left card pans out to its right; a selected pin centers in what's left", () => {
    const size = { width: 1000, height: 600 };
    // Visible from 412 to 1000; a pin at 200 must end 48px inside: at 460.
    expect(revealDelta(pointBox({ x: 200, y: 300 }), size, { right: 0, bottom: 0, left: 412 })).toEqual({ x: -260, y: 0 });
    expect(centerForVisibleArea({ x: 500, y: 100 }, { right: 0, bottom: 0, left: 400 })).toEqual({ x: 300, y: 100 });
    expect(fitPadding({ right: 0, bottom: 0, left: 412 })).toEqual({ top: 48, left: 460, right: 48, bottom: 48 });
  });
});
