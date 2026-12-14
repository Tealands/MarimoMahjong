import { describe, expect, it } from "vitest";
import { getRaiseBonusHan } from "./raise";

describe("getRaiseBonusHan", () => {
  it.each([
    [1000, 0],
    [2000, 2],
    [4000, 4],
    [8000, 6],
    [16000, 8],
  ])("returns %i han for a %i point raise", (stake, bonus) => {
    expect(getRaiseBonusHan(stake)).toBe(bonus);
  });

  it.each([0, 999, 1001, -1000, 3000, 5000, 6000])(
    "rejects invalid raise amount %i",
    (stake) => {
      expect(() => getRaiseBonusHan(stake)).toThrow(RangeError);
    },
  );
});
