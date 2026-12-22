import { describe, expect, it } from "vitest";
import { formatMoney } from "../index";

describe("example deep module", () => {
  it("formats positive and negative amounts through its root entry point", () => {
    expect(formatMoney(12.5)).toBe("R$ 12,50");
    expect(formatMoney(-3.456)).toBe("-R$ 3,46");
  });
});
