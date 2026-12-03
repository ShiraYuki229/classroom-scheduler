import {
  BS_PROGRAMS,
  findLectureLabPairs,
  GRADUATE_PROGRAMS,
  type Curriculum,
  type CurriculumEntry,
  type NoClassroomReason,
} from "./curriculum";
import {
  formatDuration,
  guessLabRoomType,
  sectionPlan,
  versionFor,
  YEAR_LEVELS,
  type RoomType,
  type Setup,
} from "./setup";

export interface Section {
  id: string;
  program: string;
  year: number;
  letter: string;
  version: number;
  students: number;
}

export type SessionKind = "lecture" | "lab";

export interface Session {
  id: string;
  sectionId: string;
  program: string;
  year: number;
  entryId: string;
  code: string;
  title: string;
  department: string;
  owners: string[];
  kind: SessionKind;
  meeting: number;
  meetings: number;
  minutes: number;
  weeklyHours: number;
  roundingNote: string | null;
  roomType: RoomType;
  roomTypeNote: string;
  getsRoom: boolean;
  unitId: string;
  partnerCode: string | null;
  coupledNote: string | null;
  students: number;
  instructorId: string | null;
}

export interface SkippedCourse {
  cohort: string;
  code: string;
  title: string;
  reason: string;
}

export interface TermPlan {
  term: number;
  sections: Section[];
  sessions: Session[];
  skipped: SkippedCourse[];
}

export interface TermInputs {
  curriculum: Curriculum;
  setup: Setup;
  includedPrograms: readonly string[];
  electiveChoices: Readonly<Record<string, string>>;
}

const NO_CLASSROOM_REASON: Record<NoClassroomReason, string> = {
  "zero-hours": "no contact hours",
  ojt: "on-the-job training, no classroom",
  dissertation: "dissertation, no classroom",
};

const PROGRAM_ORDER: readonly string[] = [...BS_PROGRAMS, ...GRADUATE_PROGRAMS];

export function periodsFor(hours: number, slotMinutes: number): number {
  return Math.max(1, Math.floor((hours * 60) / slotMinutes + 0.5 + 1e-9));
}

function sectionLetter(i: number): string {
  return i < 26 ? String.fromCharCode(65 + i) : `S${i + 1}`;
}

function resolveElective(entry: CurriculumEntry, curriculum: Curriculum, choices: Readonly<Record<string, string>>) {
  const chosen = entry.isElectivePlaceholder ? choices[entry.id] : undefined;
  if (!chosen) return entry;
  const pick =
    curriculum.entries.find((e) => e.code === chosen && e.program === entry.program && e.isElectivePool) ??
    curriculum.entries.find((e) => e.code === chosen);
  if (!pick) return entry;
  return { ...entry, code: pick.code, title: pick.title, department: pick.department, owners: pick.owners };
}

function roundingNote(hours: number, periods: number, slotMinutes: number): string | null {
  const total = periods * slotMinutes;
  if (Math.abs(total - hours * 60) < 1e-6) return null;
  const count = `${periods} ${periods === 1 ? "period" : "periods"}`;
  return `${hours} h a week rounded ${total > hours * 60 ? "up" : "down"} to ${formatDuration(total)} (${count})`;
}

export function buildTerm({ curriculum, setup, includedPrograms, electiveChoices }: TermInputs): TermPlan {
  const sections: Section[] = [];
  const sessions: Session[] = [];
  const skipped: SkippedCourse[] = [];
  const programs = [...includedPrograms].sort(
    (a, b) => (PROGRAM_ORDER.indexOf(a) + 1 || 99) - (PROGRAM_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b),
  );

  for (const program of programs) {
    for (const year of YEAR_LEVELS) {
      const version = versionFor(setup, program, year);
      const cohort = `${program} ${year} (${version})`;
      const rows = curriculum.entries
        .filter((e) => e.program === program && e.version === version && e.year === year && e.term === setup.term)
        .map((e) => resolveElective(e, curriculum, electiveChoices));
      const schedulable = rows.filter((e) => {
        if (e.noClassroom) {
          skipped.push({ cohort, code: e.code, title: e.title, reason: NO_CLASSROOM_REASON[e.noClassroom] });
          return false;
        }
        return true;
      });
      if (schedulable.length === 0) continue;

      const pairs = findLectureLabPairs(schedulable);
      const partnerOf = new Map<string, string>();
      for (const p of pairs) {
        partnerOf.set(p.lectureCode, p.labCode);
        partnerOf.set(p.labCode, p.lectureCode);
      }
      const byCode = new Map(schedulable.map((e) => [e.code, e]));
      const coupledNote = (e: CurriculumEntry): string | null => {
        const partner = partnerOf.get(e.code);
        if (partner) return `lecture-lab pair with ${partner}`;
        if (e.lecHours > 0 && e.labHours > 0) return "has its own lecture and lab";
        const coreqs = schedulable
          .filter((o) => o !== e && (e.corequisites.includes(o.code) || o.corequisites.includes(e.code)))
          .map((o) => o.code);
        return coreqs.length > 0 ? `co-requisite with ${coreqs.join(", ")}` : null;
      };

      const { count, students } = sectionPlan(setup, program, year);
      for (let s = 0; s < count; s++) {
        const section: Section = { id: `${program} ${year}-${sectionLetter(s)}`, program, year, letter: sectionLetter(s), version, students };
        sections.push(section);
        for (const e of schedulable) {
          const partnerCode = partnerOf.get(e.code) ?? null;
          const partner = partnerCode ? byCode.get(partnerCode) : undefined;
          const unitEntries = partner ? [e, partner].sort((a, b) => a.line - b.line) : [e];
          const base = {
            sectionId: section.id,
            program,
            year,
            entryId: e.id,
            code: e.code,
            title: e.title,
            department: e.department,
            owners: e.owners,
            getsRoom: e.owners.some((o) => setup.roomDepartments.includes(o)),
            unitId: `${section.id}|${unitEntries.map((u) => u.id).join("+")}`,
            partnerCode,
            coupledNote: coupledNote(e),
            students,
            instructorId: null,
          };
          const slot = setup.grid.slotMinutes;
          if (e.lecHours > 0) {
            const meetings = periodsFor(e.lecHours, slot);
            for (let m = 1; m <= meetings; m++) {
              sessions.push({
                ...base,
                id: `${section.id}|${e.id}|lec${m}`,
                kind: "lecture",
                meeting: m,
                meetings,
                minutes: slot,
                weeklyHours: e.lecHours,
                roundingNote: roundingNote(e.lecHours, meetings, slot),
                roomType: "lecture",
                roomTypeNote: "lecture",
              });
            }
          }
          if (e.labHours > 0) {
            const periods = periodsFor(e.labHours, slot);
            const override = setup.roomTypeOverrides[e.code];
            const guess = guessLabRoomType(e);
            sessions.push({
              ...base,
              id: `${section.id}|${e.id}|lab1`,
              kind: "lab",
              meeting: 1,
              meetings: 1,
              minutes: periods * slot,
              weeklyHours: e.labHours,
              roundingNote: roundingNote(e.labHours, periods, slot),
              roomType: override ?? guess.type,
              roomTypeNote: override ? "set by you" : `guessed: ${guess.reason}`,
            });
          }
        }
      }
    }
  }
  return { term: setup.term, sections, sessions, skipped };
}
