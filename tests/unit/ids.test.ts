import { describe, expect, it } from "vitest";
import { formatCode } from "@/lib/ids";

describe("formatCode", () => {
  it("formats each entity with its prefix and padding", () => {
    expect(formatCode("candidate", 1)).toBe("CAND-0001");
    expect(formatCode("vendor", 42)).toBe("VND-0042");
    expect(formatCode("project", 7)).toBe("TSB-PRJ-0007");
    expect(formatCode("assignment", 1)).toBe("ASN-00001");
  });
  it("grows past the pad width instead of truncating", () => {
    expect(formatCode("candidate", 9999)).toBe("CAND-9999");
    expect(formatCode("candidate", 12345)).toBe("CAND-12345");
    expect(formatCode("assignment", 1234567)).toBe("ASN-1234567");
  });
});
