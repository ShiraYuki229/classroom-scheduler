import { describe, expect, it } from "vitest";
import curriculumCsv from "../data/mme-curriculum.csv?raw";
import { BS_PROGRAMS, cleanCurriculum, periodsFor } from "./curriculum";
import { buildTerm } from "./sessions";
import { DEFAULT_SETUP, guessLabRoomType, parseBlocks, roomsFromCsv, roomsToCsv, SAMPLE_ROOMS, type Setup } from "./setup";

const curriculum = cleanCurriculum(curriculumCsv);
const term = (setup: Partial<Setup> = {}) =>
  buildTerm({
    curriculum,
    setup: { ...DEFAULT_SETUP, ...setup },
    includedPrograms: [...BS_PROGRAMS],
    electiveChoices: {},
  });

describe("Term 1 with default inputs", () => {
  const plan = term();
  const countBySection = Object.fromEntries(
    plan.sections.map((s) => [s.id, plan.sessions.filter((x) => x.sectionId === s.id).length]),
  );

  it("produces the expected session count for each section", () => {
    // Hand-derived from the CSV after term alignment: a lecture meets once per 90-minute period; each lab is one
    // block per lab group, and a 40-student section has 2 lab groups at the default lab cap of 24.
    expect(countBySection).toEqual({
      "BSME 1-A": 18,
      "BSME 2-A": 25,
      "BSME 3-A": 20,
      "BSME 4-A": 8,
      "BSMFGE 1-A": 19,
      "BSMFGE 2-A": 18,
      "BSMFGE 3-A": 18,
      "BSMFGE 4-A": 16,
      "BSNRGE 1-A": 17,
      "BSNRGE 2-A": 15,
      "BSNRGE 3-A": 20,
      "BSNRGE 4-A": 3,
    });
    expect(plan.sessions.length).toBe(197);
    expect(plan.sessions.filter((s) => s.kind === "lab").length).toBe(44);
  });

  it("uses the version mapping Year N → 2027 − N", () => {
    expect(Object.fromEntries(plan.sections.filter((s) => s.program === "BSME").map((s) => [s.year, s.version]))).toEqual({
      1: 2026,
      2: 2025,
      3: 2024,
      4: 2023,
    });
  });

  it("leaves off on-the-job training", () => {
    expect(plan.skipped).toContainEqual(expect.objectContaining({ code: "NRGY199R-2", reason: "on-the-job training, no classroom" }));
    expect(plan.sessions.some((s) => s.code === "NRGY199R-2")).toBe(false);
  });

  it("rounds hours to whole periods and shows the rounding", () => {
    const me134 = plan.sessions.filter((s) => s.code === "ME134-4" && s.sectionId === "BSME 3-A");
    expect(me134.map((s) => s.minutes)).toEqual([90, 90]);
    expect(me134[0]!.roundingNote).toBe("3.7 h a week rounded down to 3 h (2 periods)");
    const phy = plan.sessions.filter((s) => s.code === "PHY104" && s.sectionId === "BSME 2-A");
    expect(phy.map((s) => s.minutes)).toEqual([90, 90]);
    expect(phy[0]!.roundingNote).toBe("2.34 h a week rounded up to 3 h (2 periods)");
    const ged = plan.sessions.filter((s) => s.code === "GED108" && s.sectionId === "BSME 1-A");
    expect(ged.map((s) => [s.id.split("|")[2], s.minutes])).toEqual([
      ["lec1", 90],
      ["lec2", 90],
      ["lec3", 90],
    ]);
    expect(ged[0]!.roundingNote).toBeNull();
  });

  it("schedules a lecture and its lab as one unit", () => {
    const lec = plan.sessions.find((s) => s.code === "PHY104" && s.sectionId === "BSME 2-A")!;
    const lab = plan.sessions.find((s) => s.code === "PHY104L" && s.sectionId === "BSME 2-A")!;
    expect(lec.unitId).toBe(lab.unitId);
    expect(lab.partnerCode).toBe("PHY104");
    expect(lab.coupledNote).toBe("lecture-lab pair with PHY104");
  });

  it("gives rooms only to MME-owned courses by default", () => {
    expect(plan.sessions.find((s) => s.code === "ME130-3")!.getsRoom).toBe(true);
    expect(plan.sessions.find((s) => s.code === "PHY104L")!.getsRoom).toBe(false);
    expect(plan.sessions.find((s) => s.code === "MATH165")!.getsRoom).toBe(false);
  });
});

describe("setup inputs", () => {
  it("computes sections from enrollment at the lecture cap plus overflow", () => {
    const withEnrollment = (enrollment: number, overflow = DEFAULT_SETUP.overflow) =>
      term({
        overflow,
        sections: { ...DEFAULT_SETUP.sections, BSME: { ...DEFAULT_SETUP.sections.BSME, "1": { count: 1, enrollment } } },
      }).sections.filter((s) => s.program === "BSME" && s.year === 1);
    const bsme1 = withEnrollment(95);
    expect(bsme1.map((s) => s.id)).toEqual(["BSME 1-A", "BSME 1-B", "BSME 1-C"]);
    expect(bsme1.every((s) => s.students === 32 && s.kind === "block")).toBe(true);
    expect(withEnrollment(66).map((s) => s.students)).toEqual([33, 33]);
    expect(withEnrollment(67).map((s) => s.students)).toEqual([23, 23, 23]);
    expect(withEnrollment(67, 0.2).map((s) => s.students)).toEqual([34, 34]);
  });

  it.each([
    [4.5, 3],
    [3.0, 2],
    [1.5, 1],
    [3.5, 2],
    [2.34, 2],
    [2.25, 2],
    [0.5, 1],
    [7.5, 5],
    [9, 6],
  ])("turns %s weekly hours into %s periods of 90 minutes", (hours, periods) => {
    expect(periodsFor(hours, 90)).toBe(periods);
  });

  it("makes a 9-hour lab one 6-period block for each lab group", () => {
    const lab = curriculum.entries.find((e) => e.code === "ME123L-5" && e.version === 2026)!;
    expect(lab.labHours).toBe(9);
    const plan = buildTerm({ curriculum, setup: { ...DEFAULT_SETUP, term: 2 }, includedPrograms: ["BSME"], electiveChoices: {} });
    const sessions = plan.sessions.filter((s) => s.entryId === lab.id && s.kind === "lab");
    expect(sessions.map((s) => [s.id.split("|")[2], s.minutes, s.roundingNote])).toEqual([
      ["lab1", 540, null],
      ["lab2", 540, null],
    ]);
  });

  it("splits a 40-student section's lab into 2 lab groups at a lab cap of 24, and keeps lectures whole", () => {
    const sessions = term().sessions.filter((s) => s.sectionId === "BSME 2-A" && s.unitId.includes("+"));
    const lab = sessions.filter((s) => s.code === "PHY104L");
    expect(lab.map((s) => [s.id.split("|")[2], s.meeting, s.meetings, s.students, s.attendees])).toEqual([
      ["lab1", 1, 2, 20, ["BSME 2-A group 1"]],
      ["lab2", 2, 2, 20, ["BSME 2-A group 2"]],
    ]);
    const lectures = sessions.filter((s) => s.code === "PHY104");
    expect(lectures.length).toBe(2);
    for (const s of lectures) expect([s.students, s.attendees]).toEqual([40, ["BSME 2-A group 1", "BSME 2-A group 2"]]);
    expect(new Set([...lab, ...lectures].map((s) => s.unitId)).size).toBe(1);
  });

  it("sizes lab groups as evenly as it can, and keeps one group at or under the lab cap", () => {
    const sizes = (sectionSize: number, labCap = 24) =>
      term({ sectionSize, labCap })
        .sessions.filter((s) => s.sectionId === "BSME 2-A" && s.code === "PHY104L")
        .map((s) => s.students);
    expect(sizes(41)).toEqual([21, 20]);
    expect(sizes(49)).toEqual([17, 16, 16]);
    expect(sizes(24)).toEqual([24]);
    expect(sizes(40, 40)).toEqual([40]);
    const whole = term({ sectionSize: 24 }).sessions.find((s) => s.sectionId === "BSME 2-A")!;
    expect(whole.attendees).toEqual(["BSME 2-A"]);
  });

  it("guesses lab room types from department and title", () => {
    const g = (code: string, title: string, owners: string[]) => guessLabRoomType({ code, title, owners }).type;
    expect(g("PHY104L", "PHYSICS FOR ENGINEERS LABORATORY 1", ["PHYSICS"])).toBe("physics-lab");
    expect(g("CM011L", "GENERAL CHEMISTRY", ["CBMES"])).toBe("chemistry-lab");
    expect(g("CAD10L", "COMPUTER-AIDED DRAFTING", ["SMS"])).toBe("computer-lab");
    expect(g("EE22L-2", "ELECTRICAL LAB", ["EECE"])).toBe("electrical-lab");
    expect(g("ME123L-5", "MECHANICAL PROCESSES 1", ["MME"])).toBe("mme-lab");
    expect(g("NSTP100", "NATIONAL SERVICE TRAINING PROGRAM 1", ["NSTP"])).toBe("lecture");
  });

  it("applies a room-type override", () => {
    const plan = term({ roomTypeOverrides: { "ME201L-3": "computer-lab" } });
    const lab = plan.sessions.find((s) => s.code === "ME201L-3")!;
    expect(lab.roomType).toBe("computer-lab");
    expect(lab.roomTypeNote).toBe("set by you");
  });

  it("round-trips rooms through CSV export and import", () => {
    const rooms = [
      ...SAMPLE_ROOMS,
      { id: "room:big-hall", name: "Big Hall", type: "lecture" as const, capacity: 120, building: 'North, "B"', blocked: parseBlocks("Wed 12:00-13:00; Fri 15:30-17:00").blocks },
    ];
    const back = roomsFromCsv(roomsToCsv(rooms));
    expect(back.errors).toEqual([]);
    expect(back.rooms).toEqual(rooms);
  });

  it("reports bad rows when importing rooms", () => {
    const { errors } = roomsFromCsv("Name,Type,Capacity\nX,Sauna,10\nY,Lecture room,-3\n");
    expect(errors).toEqual(['Line 2: unknown room type "Sauna".', "Line 3: capacity must be a positive number."]);
  });
});
