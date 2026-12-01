import { describe, expect, it } from "vitest";
import {
  centerForVisibleArea,
  fitPadding,
  insetsFromCards,
  NO_INSETS,
  pinLabel,
  pointBox,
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
