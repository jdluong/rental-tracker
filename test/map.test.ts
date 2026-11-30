import { describe, expect, it } from "vitest";
import { pinLabel } from "@/components/map/types";

describe("V2: map pins", () => {
  it("labels pins with a short price", () => {
    expect(pinLabel(2400)).toBe("$2.4k");
    expect(pinLabel(3000)).toBe("$3k");
    expect(pinLabel(3250)).toBe("$3.3k");
    expect(pinLabel(950)).toBe("$950");
    expect(pinLabel(null)).toBe("•");
  });
});
