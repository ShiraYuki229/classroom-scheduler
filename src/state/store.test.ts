import { describe, expect, it } from "vitest";
import { DEFAULT_GRID, DEFAULT_SETUP } from "../domain/setup";
import { DEFAULT_STATE, restoreState } from "./store";

describe("restoring a saved state", () => {
  it("replaces a version 1 grid with the 90-minute period grid and keeps pins", () => {
    const v1 = {
      setup: { ...DEFAULT_SETUP, term: 2, grid: { days: [0, 1, 2, 3, 4], start: 7 * 60, end: 21 * 60, blocked: [] } },
      timetable: { pins: { x: { day: 0, start: 7 * 60, roomId: null } }, saved: null },
    };
    const state = restoreState(JSON.stringify(v1));
    expect(state.setup.grid).toEqual(DEFAULT_GRID);
    expect(state.setup.term).toBe(2);
    expect(state.timetable.pins).toEqual(v1.timetable.pins);
  });

  it("keeps a grid that already has a period length", () => {
    const grid = { ...DEFAULT_GRID, days: [0, 2, 4], end: 18 * 60 };
    const state = restoreState(JSON.stringify({ setup: { ...DEFAULT_SETUP, grid } }));
    expect(state.setup.grid).toEqual(grid);
    expect(restoreState(null)).toBe(DEFAULT_STATE);
  });
});
