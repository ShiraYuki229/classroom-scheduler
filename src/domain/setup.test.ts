import { describe, expect, it } from "vitest";
import { dayEndChoices, dayStartChoices, DEFAULT_GRID, normalizeGrid, parseBlocks, periodBlocks, periodMarks, snapDayEnd } from "./setup";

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

describe("choosing the teaching day on the period template", () => {
  it("offers only period starts that leave a period before 21:00, and ends a whole number of periods later", () => {
    expect(dayStartChoices(90)).toEqual([450, 540, 630, 720, 810, 900, 990, 1080, 1170]);
    expect(dayEndChoices(450, 90)).toEqual([540, 630, 720, 810, 900, 990, 1080, 1170, 1260]);
    expect(dayEndChoices(1170, 90)).toEqual([1260]);
  });

  it("keeps the latest end not after the current one when the start changes, with at least one period", () => {
    expect(snapDayEnd(540, 1080, 90)).toBe(1080);
    expect(snapDayEnd(630, 1080, 90)).toBe(1080);
    expect(snapDayEnd(540, 1100, 90)).toBe(1080);
    expect(snapDayEnd(990, 900, 90)).toBe(1080);
  });

  it("snaps a saved day that is off the template onto it", () => {
    expect(normalizeGrid({ ...DEFAULT_GRID, start: 420, end: 1260 })).toMatchObject({ start: 450, end: 1260 });
    expect(normalizeGrid({ ...DEFAULT_GRID, start: 480, end: 1200 })).toMatchObject({ start: 450, end: 1170 });
    expect(normalizeGrid({ ...DEFAULT_GRID, start: 1200, end: 1230 })).toMatchObject({ start: 1170, end: 1260 });
    expect(normalizeGrid({ ...DEFAULT_GRID, end: 1080 })).toEqual({ ...DEFAULT_GRID, end: 1080 });
  });
});
