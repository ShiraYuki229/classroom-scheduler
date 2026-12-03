import { describe, expect, it } from "vitest";
import curriculumCsv from "../data/mme-curriculum.csv?raw";
import { BS_PROGRAMS, cleanCurriculum } from "./curriculum";
import { checkMove } from "./moves";
import { DEFAULT_WEIGHTS, FACTORS, prioritize, type Weights } from "./priority";
import { mulberry32 } from "./random";
import { schedule, type Pin, type ScheduleInput } from "./scheduler";
import { buildTerm } from "./sessions";
import { DEFAULT_SETUP, formatClock, slotStarts, YEAR_LEVELS, type Setup } from "./setup";
import { validateTimetable, type Placement } from "./validate";

const curriculum = cleanCurriculum(curriculumCsv);

function setupFor(term: number, n: number): Setup {
  const sections: Setup["sections"] = {};
  for (const p of BS_PROGRAMS) {
    sections[p] = {};
    for (const y of YEAR_LEVELS) sections[p][String(y)] = { count: n, enrollment: null };
  }
  return { ...DEFAULT_SETUP, term, sections };
}

function inputFor(setup: Setup, weights: Weights = DEFAULT_WEIGHTS, pins: Record<string, Pin> = {}): ScheduleInput {
  const term = buildTerm({ curriculum, setup, includedPrograms: [...BS_PROGRAMS], electiveChoices: {} });
  const order = prioritize(term, curriculum, setup, weights, {});
  return { sessions: term.sessions, units: order.units, rooms: setup.rooms, grid: setup.grid, pins };
}

const pinOf = (p: Placement): Pin => ({ day: p.day, start: p.start, roomId: p.roomId });

describe("regenerating around pins", () => {
  it.each([
    { term: 1, n: 1 },
    { term: 2, n: 1 },
    { term: 2, n: 3 },
    { term: 3, n: 1 },
  ])("pinned sessions keep their slot in Term $term with $n section(s), under new weights", ({ term, n }) => {
    const setup = setupFor(term, n);
    const first = schedule(inputFor(setup));
    const pins: Record<string, Pin> = {};
    first.placements.forEach((p, k) => {
      if (k % 9 === 0) pins[p.sessionId] = pinOf(p);
    });
    expect(Object.keys(pins).length).toBeGreaterThan(10);
    const rand = mulberry32(term * 10 + n);
    for (let run = 0; run < 5; run++) {
      const weights: Weights = {
        factors: Object.fromEntries(FACTORS.map((f) => [f.id, Math.floor(rand() * 11)])) as Weights["factors"],
        boostEnabled: true,
      };
      const input = inputFor(setup, weights, pins);
      const again = schedule(input);
      expect(validateTimetable(input.sessions, input.rooms, input.grid, again.placements)).toEqual([]);
      const at = new Map(again.placements.map((p) => [p.sessionId, p]));
      for (const [id, pin] of Object.entries(pins)) {
        expect(at.get(id), id).toEqual({ sessionId: id, ...pin, pinned: true });
      }
      expect(again.placements.filter((p) => p.pinned).length).toBe(Object.keys(pins).length);
    }
  });

  it("keeps a session moved by hand where it was dropped", () => {
    const setup = setupFor(2, 1);
    const input = inputFor(setup);
    const first = schedule(input);
    const id = first.placements.find((p) => p.sessionId.startsWith("BSME 1-A|") && p.sessionId.endsWith("lec1"))!.sessionId;
    let target: Placement | null = null;
    for (const day of setup.grid.days) {
      for (const start of slotStarts(setup.grid)) {
        if (target) break;
        const check = checkMove(input.sessions, input.rooms, input.grid, first.placements, id, { day, start });
        const old = first.placements.find((p) => p.sessionId === id)!;
        if (check.ok && (day !== old.day || start !== old.start)) target = check.placement;
      }
    }
    expect(target).not.toBeNull();
    const again = schedule({ ...input, pins: { [id]: pinOf(target!) } });
    expect(again.placements.find((p) => p.sessionId === id)).toEqual({ ...target!, pinned: true });
  });

  it("explains a pin that clashes with another pin", () => {
    const setup = setupFor(2, 1);
    const input = inputFor(setup);
    const [a, b] = input.sessions.filter((s) => s.sectionId === "BSME 1-A" && s.kind === "lecture");
    const pins = { [a!.id]: { day: 0, start: 450, roomId: null }, [b!.id]: { day: 0, start: 450, roomId: null } };
    const result = schedule({ ...input, pins });
    expect(result.placements.find((p) => p.sessionId === a!.id)).toMatchObject({ day: 0, start: 450, pinned: true });
    const u = result.unplaced.find((x) => x.sessionId === b!.id)!;
    expect(u.reason).toBe(`Pinned to Mon 7:30–${formatClock(450 + b!.minutes)}, but BSME 1-A already has ${a!.code} then.`);
    expect(u.fixes).toEqual(["Unpin it", "Drag it to a free time"]);
  });
});

describe("checking a drag before it is dropped", () => {
  const setup = setupFor(2, 1);
  const input = inputFor(setup);
  const { placements } = schedule(input);
  const byId = new Map(input.sessions.map((s) => [s.id, s]));
  const of = (section: string) => placements.filter((p) => byId.get(p.sessionId)!.sectionId === section);

  it("refuses a lecture dropped onto the section's existing class", () => {
    const [moving, other] = of("BSME 1-A").filter((p) => byId.get(p.sessionId)!.kind === "lecture");
    const target = placements.find((p) => p.sessionId === other!.sessionId)!;
    const check = checkMove(input.sessions, input.rooms, input.grid, placements, moving!.sessionId, { day: target.day, start: target.start });
    expect(check.ok).toBe(false);
    expect(check.problems).toContain(`BSME 1-A already has ${byId.get(target.sessionId)!.code} then.`);
  });

  it("refuses a drop into a room that is taken, when the room is fixed", () => {
    const roomed = placements.filter((p) => p.roomId === "room:mme-lab-1");
    expect(roomed.length).toBeGreaterThan(1);
    const [a, b] = roomed;
    const check = checkMove(input.sessions, input.rooms, input.grid, placements, a!.sessionId, { day: b!.day, start: b!.start, roomId: "room:mme-lab-1" });
    expect(check.ok).toBe(false);
    expect(check.problems.some((m) => m.startsWith("MME Lab 1 already has"))).toBe(true);
  });

  it("refuses a drop past the end of the day and accepts a free slot", () => {
    const p = of("BSME 1-A")[0]!;
    const late = checkMove(input.sessions, input.rooms, input.grid, placements, p.sessionId, { day: p.day, start: setup.grid.end - 15 });
    expect(late.ok).toBe(false);
    expect(late.problems).toContain("That is outside the teaching day.");
    const same = checkMove(input.sessions, input.rooms, input.grid, placements, p.sessionId, { day: p.day, start: p.start });
    expect(same.ok).toBe(true);
  });
});

describe("two meetings of one lecture on the same day", () => {
  const setup = setupFor(1, 1);
  const input = inputFor(setup);
  const { placements } = schedule(input);
  const at = (id: string, day: number, start: number, roomId: string | null) =>
    placements.map((p) => (p.sessionId === id ? { ...p, day, start, roomId } : p));
  const lec = (m: number) => `BSME 3-A|L419|lec${m}`;
  const rule = "meetings on the same day must be back to back in the same room";

  it("refuses a meeting dropped on the same day as another meeting with a gap between", () => {
    const moved = at(lec(1), 0, 15 * 60, "room:mme-303");
    const check = checkMove(input.sessions, input.rooms, input.grid, moved, lec(2), { day: 0, start: 18 * 60, roomId: "room:mme-303" });
    expect(check.ok).toBe(false);
    expect(check.problems).toContain(`ME130-3 already meets on Monday at 15:00; ${rule}.`);
    const violations = validateTimetable(input.sessions, input.rooms, input.grid, [...moved.filter((p) => p.sessionId !== lec(2)), check.placement]);
    expect(violations.map((v) => [v.rule, v.sessionIds])).toEqual([["same-day-meetings", [lec(1), lec(2)]]]);
    expect(violations[0]!.message).toBe(`ME130-3 (BSME 3-A) meets at 15:00, 18:00 on Monday, but ${rule}.`);
  });

  it("refuses back-to-back meetings in different rooms, and picks the other meeting's room when none is fixed", () => {
    const moved = at(lec(1), 5, 18 * 60, "room:anx-105").filter((p) => p.sessionId !== lec(3));
    const split = checkMove(input.sessions, input.rooms, input.grid, moved, lec(2), { day: 5, start: 19.5 * 60, roomId: "room:mme-301" });
    expect(split.ok).toBe(false);
    expect(split.problems).toEqual([`ME130-3 already meets on Saturday at 18:00; ${rule}.`]);
    const free = checkMove(input.sessions, input.rooms, input.grid, moved, lec(2), { day: 5, start: 19.5 * 60 });
    expect(free).toMatchObject({ ok: true, placement: { roomId: "room:anx-105" } });
  });

  it("refuses moving the middle meeting out of a 3-period block", () => {
    const block = (m: number) => `BSMFGE 3-A|L724|lec${m}`;
    expect(placements.filter((p) => p.sessionId.startsWith("BSMFGE 3-A|L724|")).map((p) => [p.day, p.start])).toEqual([
      [4, 540],
      [4, 630],
      [4, 720],
    ]);
    const middle = checkMove(input.sessions, input.rooms, input.grid, placements, block(2), { day: 0, start: 9 * 60 });
    expect(middle.ok).toBe(false);
    expect(middle.problems).toContain(`Its other EMG131-2 meetings on Friday at 9:00 and 12:00 would no longer be back to back; ${rule}.`);
    const last = checkMove(input.sessions, input.rooms, input.grid, placements, block(3), { day: 0, start: 9 * 60 });
    expect(last.problems.some((m) => m.includes(rule))).toBe(false);
  });

  it("leaves a pin that breaks the rule unplaced and says why", () => {
    const pins = {
      [lec(1)]: { day: 0, start: 15 * 60, roomId: "room:mme-303" },
      [lec(2)]: { day: 0, start: 18 * 60, roomId: "room:mme-303" },
    };
    const result = schedule({ ...input, pins });
    expect(result.placements.find((p) => p.sessionId === lec(1))).toMatchObject({ day: 0, start: 900, pinned: true });
    expect(result.placements.some((p) => p.sessionId === lec(2))).toBe(false);
    expect(result.unplaced.find((u) => u.sessionId === lec(2))).toEqual({
      sessionId: lec(2),
      reason: `Pinned to Mon 18:00–19:30, but ME130-3 already meets on Monday at 15:00, and ${rule}.`,
      fixes: ["Unpin it", "Drag it to a free time"],
    });
    expect(validateTimetable(input.sessions, input.rooms, input.grid, result.placements)).toEqual([]);
  });
});
