// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { KeepPageInPlace } from "@/components/KeepPageInPlace";

// iOS Safari scrolls the whole page to keep a focused field above the keyboard, and leaves it
// scrolled when the keyboard closes. Simulated here: the page's scroll offset and the visible
// height (shorter while the keyboard is open).
let scrollY = 0;
let visibleHeight = 800;
const viewport = new EventTarget() as EventTarget & { height: number };

beforeEach(() => {
  scrollY = 0;
  visibleHeight = 800;
  Object.defineProperty(viewport, "height", { get: () => visibleHeight, configurable: true });
  Object.defineProperty(window, "visualViewport", { value: viewport, configurable: true });
  Object.defineProperty(window, "scrollY", { get: () => scrollY, configurable: true });
  Object.defineProperty(document.documentElement, "clientHeight", { value: 800, configurable: true });
  window.scrollTo = ((x: number, y: number) => {
    scrollY = y;
  }) as typeof window.scrollTo;
});
afterEach(() => vi.useRealTimers());

describe("L1: the add form's bar stays at the bottom after the keyboard closes (iOS Safari)", () => {
  it("L1: when the keyboard closes, a page Safari left scrolled goes back to the top", () => {
    render(<KeepPageInPlace />);
    // Keyboard open: Safari scrolls the page to the field, and that's left alone.
    visibleHeight = 450;
    scrollY = 320;
    viewport.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("scroll"));
    expect(scrollY).toBe(320);
    // Keyboard closed.
    visibleHeight = 800;
    viewport.dispatchEvent(new Event("resize"));
    expect(scrollY).toBe(0);
  });

  it("L1: with no keyboard open, the page can't be scrolled into blank space", () => {
    render(<KeepPageInPlace />);
    scrollY = 200;
    window.dispatchEvent(new Event("scroll"));
    expect(scrollY).toBe(0);
  });

  it("L1: leaving a field checks again once the keyboard has closed", () => {
    vi.useFakeTimers();
    render(<KeepPageInPlace />);
    scrollY = 150;
    document.dispatchEvent(new FocusEvent("focusout"));
    expect(scrollY).toBe(150);
    vi.advanceTimersByTime(300);
    expect(scrollY).toBe(0);
  });
});
