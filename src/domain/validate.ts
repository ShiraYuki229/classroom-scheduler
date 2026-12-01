import type { Session } from "./sessions";
import { DAY_NAMES, formatClock, roomTypeLabel, type Grid, type Room, type TimeBlock } from "./setup";

export interface Placement {
  sessionId: string;
  day: number;
  start: number;
  roomId: string | null;
  pinned: boolean;
}

export type HardRule =
  | "room-clash"
  | "section-clash"
  | "instructor-clash"
  | "room-type"
  | "room-capacity"
  | "missing-room"
  | "outside-day"
  | "blocked-time"
  | "room-blocked";

export interface Violation {
  rule: HardRule;
  sessionIds: string[];
  message: string;
}

const overlaps = (blocks: readonly TimeBlock[], day: number, start: number, end: number) =>
  blocks.some((b) => b.day === day && start < b.end && end > b.start);

export function describeSlot(day: number, start: number, end: number): string {
  return `${DAY_NAMES[day] ?? `day ${day}`} ${formatClock(start)}–${formatClock(end)}`;
}

export function validateTimetable(
  sessions: readonly Session[],
  rooms: readonly Room[],
  grid: Grid,
  placements: readonly Placement[],
): Violation[] {
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const violations: Violation[] = [];
  const byResource = new Map<string, { p: Placement; s: Session; end: number }[]>();
  const addTo = (key: string, item: { p: Placement; s: Session; end: number }) => {
    const list = byResource.get(key) ?? [];
    list.push(item);
    byResource.set(key, list);
  };

  for (const p of placements) {
    const s = sessionById.get(p.sessionId);
    if (!s) continue;
    const end = p.start + s.minutes;
    const where = `${s.code} (${s.sectionId}) at ${describeSlot(p.day, p.start, end)}`;
    if (!grid.days.includes(p.day) || p.start < grid.start || end > grid.end) {
      violations.push({ rule: "outside-day", sessionIds: [s.id], message: `${where} is outside the teaching day.` });
    }
    if (overlaps(grid.blocked, p.day, p.start, end)) {
      violations.push({ rule: "blocked-time", sessionIds: [s.id], message: `${where} overlaps a blocked time.` });
    }
    if (s.getsRoom) {
      const room = p.roomId ? roomById.get(p.roomId) : undefined;
      if (!room) {
        violations.push({ rule: "missing-room", sessionIds: [s.id], message: `${where} has no room.` });
      } else {
        if (room.type !== s.roomType) {
          violations.push({
            rule: "room-type",
            sessionIds: [s.id],
            message: `${where} is in ${room.name}, which is not a ${roomTypeLabel(s.roomType).toLowerCase()}.`,
          });
        }
        if (room.capacity < s.students) {
          violations.push({
            rule: "room-capacity",
            sessionIds: [s.id],
            message: `${where}: ${room.name} seats ${room.capacity}, fewer than ${s.students} students.`,
          });
        }
        if (overlaps(room.blocked, p.day, p.start, end)) {
          violations.push({ rule: "room-blocked", sessionIds: [s.id], message: `${where}: ${room.name} is blocked then.` });
        }
      }
    }
    const item = { p, s, end };
    addTo(`section|${s.sectionId}|${p.day}`, item);
    if (p.roomId) addTo(`room|${p.roomId}|${p.day}`, item);
    if (s.instructorId) addTo(`instructor|${s.instructorId}|${p.day}`, item);
  }

  for (const [key, items] of byResource) {
    items.sort((a, b) => a.p.start - b.p.start);
    const kind = key.split("|")[0] as "section" | "room" | "instructor";
    let latest = items[0]!;
    for (let i = 1; i < items.length; i++) {
      const cur = items[i]!;
      if (cur.p.start < latest.end) {
        const rule: HardRule = kind === "section" ? "section-clash" : kind === "room" ? "room-clash" : "instructor-clash";
        const who =
          kind === "section"
            ? cur.s.sectionId
            : kind === "room"
              ? (roomById.get(cur.p.roomId ?? "")?.name ?? cur.p.roomId ?? "a room")
              : `instructor ${cur.s.instructorId}`;
        violations.push({
          rule,
          sessionIds: [latest.s.id, cur.s.id],
          message: `${who} has ${latest.s.code} and ${cur.s.code} at the same time on ${DAY_NAMES[cur.p.day]}.`,
        });
      }
      if (cur.end > latest.end) latest = cur;
    }
  }
  return violations;
}
