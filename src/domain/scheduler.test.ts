import { describe, expect, it } from "vitest";
import curriculumCsv from "../data/mme-curriculum.csv?raw";
import { BS_PROGRAMS, cleanCurriculum } from "./curriculum";
import { FACTORS, MAX_BOOST, prioritize, type Weights } from "./priority";
import { mulberry32 } from "./random";
import { schedule, type ScheduleInput } from "./scheduler";
import { buildTerm, type Session } from "./sessions";
import { DEFAULT_SETUP, YEAR_LEVELS, type Room, type Setup } from "./setup";
import { validateTimetable } from "./validate";

const curriculum = cleanCurriculum(curriculumCsv);

function setupFor(term: number, sectionsPerCohort: number, rooms = DEFAULT_SETUP.rooms): Setup {
  const sections: Setup["sections"] = {};
  for (const p of BS_PROGRAMS) {
    sections[p] = {};
    for (const y of YEAR_LEVELS) sections[p][String(y)] = { count: sectionsPerCohort, enrollment: null };
  }
  return { ...DEFAULT_SETUP, term, sections, rooms };
}

function inputFor(setup: Setup, weights?: Weights, boosts: Record<string, number> = {}): ScheduleInput {
  const term = buildTerm({ curriculum, setup, includedPrograms: [...BS_PROGRAMS], electiveChoices: {} });
  const order = prioritize(term, curriculum, setup, weights ?? { factors: Object.fromEntries(FACTORS.map((f) => [f.id, f.defaultWeight])) as Weights["factors"], boostEnabled: true }, boosts);
  return { sessions: term.sessions, units: order.units, rooms: setup.rooms, grid: setup.grid, pins: {} };
}

function randomWeights(rand: () => number): Weights {
  return {
    factors: Object.fromEntries(FACTORS.map((f) => [f.id, Math.floor(rand() * 11)])) as Weights["factors"],
    boostEnabled: rand() < 0.7,
  };
}

function randomBoosts(rand: () => number, sessions: readonly Session[]): Record<string, number> {
  const codes = [...new Set(sessions.map((s) => s.code))];
  const boosts: Record<string, number> = {};
  for (const code of codes) if (rand() < 0.15) boosts[code] = Math.floor(rand() * (2 * MAX_BOOST + 1)) - MAX_BOOST;
  return boosts;
}

function expectSound(input: ScheduleInput) {
  const result = schedule(input);
  expect(validateTimetable(input.sessions, input.rooms, input.grid, result.placements)).toEqual([]);
  const ids = [...result.placements.map((p) => p.sessionId), ...result.unplaced.map((u) => u.sessionId)];
  expect(ids.length).toBe(input.sessions.length);
  expect(new Set(ids).size).toBe(input.sessions.length);
  for (const u of result.unplaced) expect(u.reason.length).toBeGreaterThan(10);
  return result;
}

describe("generated timetables never break a hard rule", () => {
  const cases = [1, 2, 3].flatMap((term) => [1, 3].map((n) => ({ term, n })));
  it.each(cases)("Term $term with $n section(s) per cohort, random weights and boosts", ({ term, n }) => {
    const rand = mulberry32(term * 100 + n);
    const setup = setupFor(term, n);
    const base = inputFor(setup);
    const runs = n === 1 ? 10 : 4;
    const unplacedCounts: number[] = [];
    for (let run = 0; run < runs; run++) {
      const input = inputFor(setup, randomWeights(rand), randomBoosts(rand, base.sessions));
      unplacedCounts.push(expectSound(input).unplaced.length);
    }
    console.log(`Term ${term}, ${n} section(s): ${base.sessions.length} sessions, unplaced per run ${unplacedCounts.join(" ")}`);
  });
});

describe("determinism and speed", () => {
  it("gives the same timetable for the same inputs", () => {
    const input = inputFor(setupFor(2, 3));
    const a = schedule(input);
    const b = schedule(structuredClone(input));
    expect(b.placements).toEqual(a.placements);
    expect(b.unplaced).toEqual(a.unplaced);
    expect(b.swaps).toBe(a.swaps);
  });

  it("generates a term with 3 sections per cohort in under 2 seconds", () => {
    for (const term of [1, 2, 3]) {
      const input = inputFor(setupFor(term, 3));
      schedule(input);
      const t0 = performance.now();
      const result = schedule(input);
      const ms = performance.now() - t0;
      console.log(`Term ${term}, 3 sections per cohort: ${input.sessions.length} sessions in ${ms.toFixed(0)} ms, ${result.unplaced.length} unplaced, ${result.swaps} swaps`);
      expect(ms).toBeLessThan(2000);
    }
  });
});

describe("preferences on the default setup", () => {
  const input = inputFor(setupFor(2, 1));
  const result = schedule(input);
  const byId = new Map(input.sessions.map((s) => [s.id, s]));
  const at = new Map(result.placements.map((p) => [p.sessionId, p]));

  it("places every Term 2 session with the sample rooms and one section per cohort", () => {
    expect(result.unplaced).toEqual([]);
  });

  it("puts a course's two meetings at the same time, nearly always on non-consecutive days", () => {
    const pairs = input.sessions.filter((s) => s.kind === "lecture" && s.meetings === 2 && s.meeting === 1);
    expect(pairs.length).toBeGreaterThan(20);
    let apart = 0;
    for (const s of pairs) {
      const a = at.get(s.id)!;
      const b = at.get(s.id.replace(/lec1$/, "lec2"))!;
      expect(a.day).not.toBe(b.day);
      expect(a.start).toBe(b.start);
      if (Math.abs(a.day - b.day) >= 2) apart++;
    }
    console.log(`meetings on non-consecutive days: ${apart}/${pairs.length}`);
    expect(apart / pairs.length).toBeGreaterThanOrEqual(0.9);
  });

  it("puts most labs on the same day as their lecture or the next day", () => {
    const labs = input.sessions.filter((s) => s.kind === "lab");
    let near = 0;
    let paired = 0;
    for (const lab of labs) {
      const lectures = input.sessions.filter((s) => s.unitId === lab.unitId && s.kind === "lecture");
      if (lectures.length === 0) continue;
      paired++;
      const d = at.get(lab.id)!.day;
      if (lectures.some((l) => d === at.get(l.id)!.day || d === at.get(l.id)!.day + 1)) near++;
    }
    console.log(`labs near their lecture: ${near}/${paired}`);
    expect(paired).toBeGreaterThan(10);
    expect(near / paired).toBeGreaterThanOrEqual(0.8);
  });

  it("keeps section days short, with a lunch hour and no gap over 3 hours", () => {
    const bySectionDay = new Map<string, [number, number][]>();
    for (const p of result.placements) {
      const s = byId.get(p.sessionId)!;
      const key = `${s.sectionId}|${p.day}`;
      const list = bySectionDay.get(key) ?? [];
      list.push([p.start, p.start + s.minutes]);
      bySectionDay.set(key, list);
    }
    const long: string[] = [];
    const noLunch: string[] = [];
    let fixable = 0;
    for (const [key, list] of bySectionDay) {
      list.sort((x, y) => x[0] - y[0]);
      for (let k = 1; k < list.length; k++) expect(list[k]![0] - list[k - 1]![1], `${key} gap`).toBeLessThanOrEqual(180);
      if (list.some(([a, b]) => b - a > 480)) continue;
      fixable++;
      const load = list.reduce((n, [a, b]) => n + b - a, 0);
      if (load > 480) long.push(`${key} ${load / 60} h`);
      const busyInLunch = list.filter(([a, b]) => a < 14 * 60 && b > 11 * 60);
      let free = 0;
      let cursor = 11 * 60;
      for (const [a, b] of busyInLunch) {
        free = Math.max(free, a - cursor);
        cursor = Math.max(cursor, b);
      }
      free = Math.max(free, 14 * 60 - cursor);
      if (busyInLunch.length > 0 && free < 60) noLunch.push(key);
    }
    console.log(`over 8 h: ${long.length}/${fixable}`, long, `no lunch hour: ${noLunch.length}/${fixable}`, noLunch);
    expect(long.length / fixable).toBeLessThanOrEqual(0.1);
    expect(noLunch.length / fixable).toBeLessThanOrEqual(0.1);
  });
});

describe("Unplaced reasons", () => {
  it("explains labs with no room of their type", () => {
    const rooms = DEFAULT_SETUP.rooms.filter((r) => r.type !== "mme-lab");
    const input = inputFor(setupFor(2, 1, rooms));
    const result = expectSound(input);
    const mmeLabs = input.sessions.filter((s) => s.getsRoom && s.roomType === "mme-lab");
    expect(mmeLabs.length).toBeGreaterThan(0);
    const reasons = new Map(result.unplaced.map((u) => [u.sessionId, u]));
    for (const s of mmeLabs) {
      const u = reasons.get(s.id)!;
      expect(u.reason).toContain("There is no MME engineering lab in the room list");
      expect(u.fixes[0]).toBe("Add an MME engineering lab on the Setup screen");
    }
  });

  it("explains labs that no longer fit when a lab room is removed", () => {
    const rooms = DEFAULT_SETUP.rooms.filter((r) => r.name !== "MME Lab 2" && r.name !== "MME Lab 3");
    const input = inputFor(setupFor(2, 1, rooms));
    const result = expectSound(input);
    console.log(result.unplaced.map((u) => `${u.sessionId}: ${u.reason}`));
    expect(result.unplaced.length).toBeGreaterThan(0);
    const byId = new Map(input.sessions.map((s) => [s.id, s]));
    for (const u of result.unplaced) {
      expect(byId.get(u.sessionId)!.roomType).toBe("mme-lab");
      expect(u.reason).toMatch(/MME engineering lab/);
    }
  });
});

describe("one-swap repair", () => {
  const room: Room = { id: "room:r1", name: "R1", type: "lecture", capacity: 40, building: "B", blocked: [] };
  const make = (id: string, sectionId: string, minutes: number, getsRoom: boolean): Session => ({
    id,
    sectionId,
    program: "BSME",
    year: 1,
    entryId: id,
    code: id,
    title: id,
    department: "MME",
    owners: ["MME"],
    kind: "lecture",
    meeting: 1,
    meetings: 1,
    minutes,
    weeklyHours: minutes / 60,
    roundingNote: null,
    roomType: "lecture",
    roomTypeNote: "lecture",
    getsRoom,
    unitId: id,
    partnerCode: null,
    coupledNote: null,
    students: 30,
    instructorId: null,
  });

  it("moves a placed session to make room for one that fits nowhere", () => {
    const sessions = [make("P", "S1", 60, false), make("A", "S1", 60, true), make("B", "S2", 120, true)];
    const input: ScheduleInput = {
      sessions,
      units: [{ unitId: "A", sessionIds: ["A"] }, { unitId: "B", sessionIds: ["B"] }],
      rooms: [room],
      grid: { days: [0], start: 7 * 60, end: 10 * 60, blocked: [] },
      pins: { P: { day: 0, start: 7 * 60, roomId: null } },
    };
    const result = expectSound(input);
    expect(result.unplaced).toEqual([]);
    expect(result.swaps).toBe(1);
    const at = Object.fromEntries(result.placements.map((p) => [p.sessionId, p.start / 60]));
    expect(at).toEqual({ P: 7, A: 9, B: 7 });
  });

  it("splits a lecture's two meetings across different times when no same-time pair fits", () => {
    const meeting = (m: number): Session => ({ ...make(`L|lec${m}`, "S1", 90, false), entryId: "L", meeting: m, meetings: 2, unitId: "L" });
    const sessions = [make("P1", "S1", 90, false), make("P2", "S1", 90, false), meeting(1), meeting(2)];
    const input: ScheduleInput = {
      sessions,
      units: [{ unitId: "L", sessionIds: ["L|lec1", "L|lec2"] }],
      rooms: [room],
      grid: { days: [0, 3], start: 7 * 60, end: 10 * 60, blocked: [] },
      pins: { P1: { day: 0, start: 7 * 60, roomId: null }, P2: { day: 3, start: 8.5 * 60, roomId: null } },
    };
    const result = expectSound(input);
    expect(result.unplaced).toEqual([]);
    const at = Object.fromEntries(result.placements.map((p) => [p.sessionId, [p.day, p.start / 60]]));
    expect([at["L|lec1"], at["L|lec2"]].sort()).toEqual([
      [0, 8.5],
      [3, 7],
    ]);
  });

  it("gives up and explains when no single move helps", () => {
    const sessions = [make("P", "S1", 60, false), make("A", "S1", 60, true), make("B", "S2", 180, true)];
    const input: ScheduleInput = {
      sessions,
      units: [{ unitId: "A", sessionIds: ["A"] }, { unitId: "B", sessionIds: ["B"] }],
      rooms: [room],
      grid: { days: [0], start: 7 * 60, end: 10 * 60, blocked: [] },
      pins: { P: { day: 0, start: 7 * 60, roomId: null } },
    };
    const result = expectSound(input);
    expect(result.unplaced.map((u) => u.sessionId)).toEqual(["B"]);
    expect(result.unplaced[0]!.reason).toBe("No lecture room has 3 hours free in a row.");
  });
});
