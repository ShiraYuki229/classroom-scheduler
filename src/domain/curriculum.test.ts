import { describe, expect, it } from "vitest";
import curriculumCsv from "../data/mme-curriculum.csv?raw";
import { parseCsv, toCsv } from "./csv";
import { CsvFormatError, cleanCurriculum, DEFAULT_CLEANING_RULES } from "./curriculum";
import { activeAlignment, DEFAULT_SETUP } from "./setup";

const curriculum = cleanCurriculum(curriculumCsv);
const issue = (id: string) => {
  const found = curriculum.report.issues.find((i) => i.id === id);
  if (!found) throw new Error(`missing issue ${id}`);
  return found;
};

describe("CSV reader", () => {
  it("handles quoted commas, escaped quotes and CRLF", () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
  });

  it("round-trips through toCsv", () => {
    const rows = [["Name", "Note"], ["LR 101", 'has "quotes", commas']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it("rejects a file without the curriculum columns", () => {
    expect(() => cleanCurriculum("a,b\n1,2\n")).toThrow(CsvFormatError);
  });
});

describe("profiling counts on the real curriculum file", () => {
  it("has 1,252 rows and 592 distinct codes", () => {
    expect(curriculum.report.rows).toBe(1252);
    expect(curriculum.report.distinctCodes).toBe(592);
  });

  it("counts rows per program", () => {
    expect(Object.fromEntries(curriculum.report.programs.map((p) => [p.program, p.rows]))).toEqual({
      BSME: 415,
      BSNRGE: 393,
      BSMFGE: 378,
      MSME: 28,
      "MSME-O": 28,
      DME: 10,
    });
  });

  it("classifies course types by hours", () => {
    expect(curriculum.report.kinds).toEqual({ lectureOnly: 852, labOnly: 238, both: 109, zeroHours: 53 });
  });

  it("finds 88 courses shared by all three BS programs", () => {
    expect(curriculum.report.sharedByAllBsPrograms).toBe(88);
  });

  it("finds 15 lecture-lab pairs, 5 missing from the co-requisite column", () => {
    expect(curriculum.report.pairsAsWritten).toBe(15);
    expect(issue("paired-empty").examples).toEqual([
      "ME152-5 + ME152L-5 (not in co-requisites)",
      "MECH222 + MECH222L (not in co-requisites)",
      "MECH332 + MECH332L (not in co-requisites)",
      "MFGE212 + MFGE212L (not in co-requisites)",
      "NRGY152-2 + NRGY152L-2 (not in co-requisites)",
    ]);
  });

  it("reports every data problem from the plan with its count", () => {
    expect(issue("paired-empty").count).toBe(1252);
    expect(issue("hours-differ").count).toBe(138);
    expect(issue("department-variants").count).toBe(43);
    expect(issue("text-prerequisites").count).toBe(8);
    expect(issue("dangling-references").count).toBe(6);
    expect(issue("elective-placeholders").count).toBe(8);
    expect(issue("elective-pool").count).toBe(18);
    expect(issue("no-classroom").count).toBe(20);
    expect(issue("off-grid-hours").count).toBe(531);
    expect(issue("title-variants").count).toBe(26);
    expect(issue("stray-spaces").count).toBe(1253);
  });

  it("lists hours that are not whole 90-minute periods with the change in weekly class time", () => {
    const { title, examples } = issue("off-grid-hours");
    expect(title).toBe("Hours that are not whole 90-minute periods");
    expect(examples).toContain("3.5 h → 3 h (2 periods), 30 min less a week (266 values)");
    expect(examples).toContain("7 h → 7.5 h (5 periods), 30 min more a week (3 values)");
    expect(examples.map((e) => e.split(" h ")[0])).toEqual(["1.17", "1.2", "1.25", "2.33", "2.34", "2.5", "3.5", "3.7", "3.75", "7"]);
  });

  it("reports the extra problems the profiling found", () => {
    expect(issue("lowercase-code").count).toBe(1);
    expect(issue("blank-lab-hours").count).toBe(2);
    expect(issue("space-separated-corequisites").count).toBe(1);
    expect(issue("zero-hours").count).toBe(53);
  });

  it("lists department variants with their alias", () => {
    expect(issue("department-variants").examples.sort()).toEqual(
      [
        '"(blank)" → MME (1 rows)',
        '"DAL-1" → DLA-INT (11 rows)',
        '"DLA  - I" → DLA-INT (20 rows)',
        '"DLA - I" → DLA-INT (10 rows)',
        '"MMES" → MME (1 rows)',
      ].sort(),
    );
  });

  it("flags bad references with a suggested match", () => {
    const byValue = Object.fromEntries(curriculum.flaggedReferences.map((f) => [f.value, f]));
    expect(byValue["ME150-4"]).toMatchObject({ kind: "missing-code", rows: 5, suggestion: "ME150P-4" });
    expect(byValue["CPE100l"]).toMatchObject({ kind: "missing-code", rows: 1, suggestion: "CPE100L" });
    expect(byValue["PHY104l"]).toMatchObject({ kind: "lowercase-code", rows: 1, suggestion: "PHY104L" });
  });

  it("keeps text prerequisites as notes", () => {
    const emg = curriculum.entries.find(
      (e) => e.code === "EMG22-2" && e.version === 2026 && e.program === "BSMFGE",
    )!;
    expect(emg.prerequisiteNotes).toEqual(["2nd Year Standing"]);
    expect(emg.prerequisites).toEqual([]);
  });

  it("uses 2026 hours for an older course at the same year level and keeps its own hours otherwise", () => {
    const ged108 = (program: string, version: number) =>
      curriculum.entries.find((e) => e.code === "GED108" && e.program === program && e.version === version)!;
    expect(ged108("BSME", 2026)).toMatchObject({ year: 1, lecHours: 4.5 });
    expect(ged108("BSME", 2025)).toMatchObject({ year: 1, lecHours: 4.5 });
    expect(ged108("BSNRGE", 2023)).toMatchObject({ year: 2, lecHours: 3.5 });
  });

  it("shows the most common title spelling", () => {
    expect(curriculum.titleByCode.get("MATH165")).toBe("COLLEGE ALGEBRA WITH ANALYTIC GEOMETRY");
  });

  it("marks OJT, dissertations and zero-hour courses as no-classroom", () => {
    const reasons = (code: string) => curriculum.entries.find((e) => e.code === code)?.noClassroom;
    expect(reasons("ME199R-4")).toBe("ojt");
    expect(reasons("DME802")).toBe("dissertation");
    expect(reasons("MATH147X")).toBe("zero-hours");
    expect(reasons("MATH176")).toBeNull();
  });

  it("counts prerequisite bottlenecks like the profiling", () => {
    expect(curriculum.dependentsByCode.get("MATH165")).toBe(302);
    expect(curriculum.dependentsByCode.get("MATH166")).toBe(301);
    expect(curriculum.dependentsByCode.get("MATH176")).toBe(300);
    expect(curriculum.maxDependents).toBe(302);
  });
});

describe("term alignment to the 2026 version", () => {
  const active = activeAlignment(curriculum.alignment, DEFAULT_SETUP);
  const countBy = (items: { program: string; year: number }[]) => {
    const counts: Record<string, number> = {};
    for (const { program, year } of items) {
      const key = `${program} Y${year}`;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  };

  it("moves 15 courses and lists 14 prerequisite conflicts under the default versions", () => {
    expect(active.moves).toHaveLength(15);
    expect(countBy(active.moves)).toEqual({ "BSME Y2": 4, "BSME Y3": 1, "BSMFGE Y2": 4, "BSMFGE Y3": 1, "BSNRGE Y2": 5 });
    expect(active.conflicts).toHaveLength(14);
    expect(countBy(active.conflicts)).toEqual({ "BSME Y2": 6, "BSMFGE Y2": 6, "BSNRGE Y2": 2 });
  });

  it("only reports conflicts that a move created", () => {
    const moved = new Set(active.moves.map((m) => `${m.program}|${m.version}|${m.year}|${m.code}`));
    for (const c of active.conflicts) {
      const key = (code: string) => `${c.program}|${c.version}|${c.year}|${code}`;
      expect(moved.has(key(c.courseCode)) || moved.has(key(c.prerequisiteCode))).toBe(true);
    }
  });

  it("moves BSME 2025 Year 2 PHY105 into Term 1, where its prerequisite PHY104 stays", () => {
    expect(active.moves).toContainEqual(
      expect.objectContaining({ program: "BSME", version: 2025, year: 2, code: "PHY105", fromTerm: 2, toTerm: 1 }),
    );
    expect(active.conflicts).toContainEqual({
      program: "BSME",
      version: 2025,
      year: 2,
      courseCode: "PHY105",
      courseTerm: 1,
      prerequisiteCode: "PHY104",
      prerequisiteTerm: 1,
    });
  });

  it("grows BSME 2025 Year 2 Term 1 to 47.3 weekly class hours", () => {
    const hours = curriculum.entries
      .filter((e) => e.program === "BSME" && e.version === 2025 && e.year === 2 && e.term === 1)
      .reduce((n, e) => n + e.lecHours + e.labHours, 0);
    expect(hours).toBeCloseTo(47.34, 2);
  });

  it("aligns versions the setup does not schedule, and follows the setup's version choice", () => {
    expect(curriculum.alignment.moves.length).toBeGreaterThan(active.moves.length);
    const bsmeYear2On2024 = { ...DEFAULT_SETUP.versionMapping, BSME: { ...DEFAULT_SETUP.versionMapping.BSME, 2: 2024 } };
    const shifted = activeAlignment(curriculum.alignment, { ...DEFAULT_SETUP, versionMapping: bsmeYear2On2024 });
    const bsmeYear2 = shifted.conflicts.filter((c) => c.program === "BSME" && c.year === 2);
    expect(bsmeYear2.map((c) => c.version)).toEqual(bsmeYear2.map(() => 2024));
    expect(bsmeYear2).toContainEqual(expect.objectContaining({ courseCode: "PHY105", prerequisiteCode: "PHY104" }));
  });
});

describe("cleaning rules", () => {
  it("applies an accepted reference fix to codes and references", () => {
    const fixed = cleanCurriculum(curriculumCsv, {
      ...DEFAULT_CLEANING_RULES,
      referenceFixes: { PHY104l: "PHY104L", "ME150-4": "ME150P-4" },
    });
    expect(fixed.codes.has("PHY104l")).toBe(false);
    const bsmeTerm4 = fixed.entries.filter(
      (e) => e.program === "BSME" && e.version === 2026 && e.year === 1 && e.term === 4,
    );
    expect(bsmeTerm4.map((e) => e.code)).toEqual(expect.arrayContaining(["PHY104", "PHY104L"]));
    expect(fixed.flaggedReferences.find((f) => f.value === "ME150-4")?.fixedTo).toBe("ME150P-4");
    const me158 = fixed.entries.find((e) => e.code === "ME158P-3")!;
    expect(me158.prerequisites).toContain("ME150P-4");
  });

  it("maps department aliases and splits shared owners", () => {
    const blank = curriculum.entries.find((e) => e.rawDepartment === "" )!;
    expect(blank.department).toBe("MME");
    const shared = curriculum.entries.find((e) => e.rawDepartment === "EECE/MME")!;
    expect(shared.owners).toEqual(["EECE", "MME"]);
  });
});
