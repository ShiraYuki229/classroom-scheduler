import type { Session } from "./sessions";
import { roomTypeLabel, type Grid, type Room } from "./setup";
import { validateTimetable, type Placement, type Violation } from "./validate";

export interface MoveTarget {
  day: number;
  start: number;
  /** A room fixed by the view; when undefined the move keeps the current room or picks a free one. */
  roomId?: string | null;
}

export interface MoveCheck {
  ok: boolean;
  placement: Placement;
  problems: string[];
}

export function checkMove(
  sessions: readonly Session[],
  rooms: readonly Room[],
  grid: Grid,
  placements: readonly Placement[],
  sessionId: string,
  target: MoveTarget,
): MoveCheck {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const s = byId.get(sessionId);
  if (!s) throw new Error(`Unknown session ${sessionId}`);
  const current = placements.find((p) => p.sessionId === sessionId);
  const others = placements.filter((p) => p.sessionId !== sessionId);
  const end = target.start + s.minutes;
  const roomBusy = (room: Room) =>
    room.blocked.some((b) => b.day === target.day && target.start < b.end && end > b.start) ||
    others.some((p) => {
      if (p.roomId !== room.id || p.day !== target.day) return false;
      const o = byId.get(p.sessionId);
      return o !== undefined && p.start < end && p.start + o.minutes > target.start;
    });
  const fits = (room: Room) => room.type === s.roomType && room.capacity >= s.students;

  let roomId: string | null = null;
  if (s.getsRoom) {
    if (target.roomId !== undefined) roomId = target.roomId;
    else {
      const keep = rooms.find((r) => r.id === current?.roomId);
      if (keep && fits(keep) && !roomBusy(keep)) roomId = keep.id;
      else {
        const alt = rooms
          .filter((r) => fits(r) && !roomBusy(r))
          .sort((a, b) => a.capacity - b.capacity || a.name.localeCompare(b.name))[0];
        roomId = alt?.id ?? keep?.id ?? null;
      }
    }
  }

  const placement: Placement = { sessionId, day: target.day, start: target.start, roomId, pinned: true };
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const describe = (v: Violation): string => {
    const otherId = v.sessionIds.find((id) => id !== sessionId);
    const other = otherId ? byId.get(otherId) : undefined;
    const room = roomId ? roomById.get(roomId) : undefined;
    switch (v.rule) {
      case "section-clash":
        return `${s.sectionId} already has ${other?.code ?? "another class"} then.`;
      case "room-clash":
        return `${room?.name ?? "The room"} already has ${other?.code ?? "another class"}${other ? ` (${other.sectionId})` : ""} then.`;
      case "instructor-clash":
        return `Its instructor already teaches ${other?.code ?? "another class"} then.`;
      case "outside-day":
        return "That is outside the teaching day.";
      case "blocked-time":
        return "That overlaps a blocked time.";
      case "room-blocked":
        return `${room?.name ?? "The room"} is blocked then.`;
      case "missing-room":
        return `No ${roomTypeLabel(s.roomType).toLowerCase()} is free then.`;
      default:
        return v.message;
    }
  };
  const problems = validateTimetable(sessions, rooms, grid, [...others, placement])
    .filter((v) => v.sessionIds.includes(sessionId))
    .map(describe);
  return { ok: problems.length === 0, placement, problems: [...new Set(problems)] };
}
