import { describe, expect, it } from "vitest";
import { DEFAULT_GRID, parseBlocks, periodBlocks, periodMarks } from "./setup";

describe("drawing the period grid", () => {
  it("shades every whole period a blocked time touches", () => {
    const { blocks } = parseBlocks("Wed 12:00-13:00; Fri 15:00-17:00; Mon 6:00-7:45");
    expect(periodBlocks(DEFAULT_GRID, blocks)).toEqual([
      { day: 0, start: 450, end: 540 },
      { day: 2, start: 720, end: 810 },
      { day: 4, start: 900, end: 1080 },
    ]);
  });

  it("labels each period start and the day end, and nothing when no period fits", () => {
    expect(periodMarks(DEFAULT_GRID)).toEqual([450, 540, 630, 720, 810, 900, 990, 1080, 1170, 1260]);
    expect(periodMarks({ ...DEFAULT_GRID, start: 450, end: 480 })).toEqual([]);
  });
});
