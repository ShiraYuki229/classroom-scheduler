/// <reference types="node" />
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  activeOffTermSections,
  isAbolished,
  isUndergraduate,
  labGroups,
  meetingOnPeriodGrid,
  overSoftCap,
  parseRegistrarXlsx,
  sectionsNeeded,
  summarizeRegistrar,
} from "./registrar";
import { DEFAULT_SETUP } from "./setup";
import { inflateRaw, unzipFiles, zipFiles } from "./zip";

// Registrar export TCSI_20260730083036 (2026 Term 1, as of 2026-07-30), an early snapshot taken during registration.
const july = parseRegistrarXlsx(readFileSync("src/data/tcsi-sample.xlsx"), "tcsi-sample.xlsx");

describe("reading the July registrar file", () => {
  it("reads the title lines and 161 section rows, 4 of them abolished", () => {
    expect(july.asOf).toBe("2026-07-30 08:30:36 AM");
    expect(july.heading).toContain("2026-1ST - Undergraduate");
    expect(july.sections.length).toBe(161);
    expect(july.sections.filter(isAbolished).length).toBe(4);
  });

  it("trims cells and reads numbers", () => {
    const me112 = july.sections.find((s) => s.course === "ME112" && s.section === "A28")!;
    expect(me112).toMatchObject({ degree: "ME", type: "REGULAR-INTRA", title: "ORIENTATION TO MECHANICAL ENGINEERING" });
    expect(july.sections.filter((s) => s.degree === "GE").map((s) => `${s.course} ${s.section}`)).toEqual([
      "ME112 A40",
      "ME112 B32",
      "ME112 B33",
      "NRGY111 A40",
      "NRGY111 B33",
    ]);
    expect(july.sections.every((s) => Number.isInteger(s.maxSlots) && s.maxSlots > 0)).toBe(true);
  });

  it("keeps each line of a multi-line cell as its own meeting", () => {
    const active = july.sections.filter((s) => !isAbolished(s));
    expect(active.flatMap((s) => s.meetings).length).toBe(176);
    const multi = active.filter((s) => s.meetings.length > 1);
    expect(multi.length).toBe(39);
    const first = multi[0]!;
    expect(first.meetings.map((m) => [m.day, m.start, m.end, m.room])).toEqual([
      ["S", "07:30 AM", "10:30 AM", "N309"],
      ["F", "06:00 PM", "07:30 PM", "ONLINE"],
    ]);
    expect(first.meetings.map((m) => [m.startMinutes, m.endMinutes])).toEqual([
      [450, 630],
      [1080, 1170],
    ]);
  });

  it("finds 176 of 176 meeting lines on the 90-minute period grid", () => {
    const summary = summarizeRegistrar(july, DEFAULT_SETUP.overflow);
    expect(summary.meetings).toBe(176);
    expect(summary.meetingsOnPeriodGrid).toBe(176);
  });

  it("counts 117 active undergraduate sections, 59 of them off-term, and none over the cap at 10% overflow", () => {
    expect(summarizeRegistrar(july, 0.1)).toEqual({
      rows: 161,
      abolished: 4,
      meetings: 176,
      meetingsOnPeriodGrid: 176,
      undergraduate: 117,
      offTerm: 59,
      overSoftCap: 0,
    });
    expect(july.sections.filter((s) => !isAbolished(s) && isUndergraduate(s)).length).toBe(117);
    expect(activeOffTermSections(july).every((s) => s.section.startsWith("E"))).toBe(true);
  });

  it("splits 40 students into 2 lab groups at a lab cap of 24, and opens 2 sections for 40 at a cap of 30 with 10% overflow", () => {
    expect(labGroups(40, 24)).toBe(2);
    expect(sectionsNeeded(40, 30, 0.1)).toBe(2);
    expect(overSoftCap(40, 30, 0.1)).toBe(true);
  });
});

describe("period grid check", () => {
  const m = (start: number | null, end: number | null) => ({ day: "M", start: "", end: "", room: "", startMinutes: start, endMinutes: end });

  it("accepts whole periods from 7:30 to 21:00 and rejects the rest", () => {
    expect(meetingOnPeriodGrid(m(450, 540))).toBe(true);
    expect(meetingOnPeriodGrid(m(450, 990))).toBe(true);
    expect(meetingOnPeriodGrid(m(1170, 1260))).toBe(true);
    expect(meetingOnPeriodGrid(m(420, 510))).toBe(false);
    expect(meetingOnPeriodGrid(m(450, 510))).toBe(false);
    expect(meetingOnPeriodGrid(m(1170, 1350))).toBe(false);
    expect(meetingOnPeriodGrid(m(null, 540))).toBe(false);
  });
});

describe("reading ZIP archives", () => {
  const text = new TextEncoder().encode("Course,Section\n".repeat(400) + "ME133-3,E01\n");

  it.each([0, 1, 9])("inflates DEFLATE data at zlib level %i", (level) => {
    expect(inflateRaw(deflateRawSync(text, { level }))).toEqual(text);
  });

  it("reads back the stored archives the export writes", () => {
    const files = unzipFiles(zipFiles([{ name: "a/b.csv", data: text }]));
    expect([...files.keys()]).toEqual(["a/b.csv"]);
    expect(files.get("a/b.csv")).toEqual(text);
  });

  it("refuses a file that is not a ZIP archive", () => {
    expect(() => parseRegistrarXlsx(text)).toThrow("not a ZIP archive");
  });
});
