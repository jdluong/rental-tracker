import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";

// jsdom doesn't implement scrolling; the app only uses it to reveal list rows.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

// jsdom has no object URLs (used for previews of a chosen photo).
if (typeof URL !== "undefined" && !URL.createObjectURL) {
  let n = 0;
  URL.createObjectURL = () => `blob:test-${++n}`;
  URL.revokeObjectURL = () => {};
}

// Unmount rendered components between tests (only component tests have a DOM).
afterEach(async () => {
  if (typeof document === "undefined") return;
  const { cleanup } = await import("@testing-library/react");
  cleanup();
});
