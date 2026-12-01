import type { CSSProperties, DragEvent, ReactNode } from "react";
import { DAY_LONG_NAMES, formatClock, SLOT_MINUTES, type Grid, type TimeBlock } from "../domain/setup";

export interface GridItem {
  id: string;
  day: number;
  start: number;
  minutes: number;
  className: string;
  title: string;
  lines: string[];
  pinned: boolean;
  selected: boolean;
}

export interface GhostBox {
  day: number;
  start: number;
  minutes: number;
  clash: boolean;
  label: string;
}

export interface WeekGridProps {
  grid: Grid;
  items: readonly GridItem[];
  blocked: readonly TimeBlock[];
  slotHeight?: number;
  testId?: string;
  onSelect?: (id: string) => void;
  draggable?: boolean;
  onDragStart?: (id: string, e: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
  onDragOverSlot?: (day: number, start: number, e: DragEvent<HTMLDivElement>) => void;
  onDropSlot?: (day: number, start: number, e: DragEvent<HTMLDivElement>) => void;
  ghost?: GhostBox | null;
  draggingId?: string | null;
  footer?: ReactNode;
}

export function WeekGrid({
  grid,
  items,
  blocked,
  slotHeight = 11,
  testId,
  onSelect,
  draggable,
  onDragStart,
  onDragEnd,
  onDragOverSlot,
  onDropSlot,
  ghost,
  draggingId,
}: WeekGridProps) {
  const days = [...grid.days].sort((a, b) => a - b);
  const slots = Math.max(1, Math.round((grid.end - grid.start) / SLOT_MINUTES));
  const height = slots * slotHeight;
  const y = (minute: number) => ((minute - grid.start) / SLOT_MINUTES) * slotHeight;
  const hours: number[] = [];
  for (let h = Math.ceil(grid.start / 60) * 60; h <= grid.end; h += 60) hours.push(h);
  const lineOffset = ((60 - (grid.start % 60)) % 60) / SLOT_MINUTES * slotHeight;

  const slotFromEvent = (e: DragEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const slot = Math.floor((e.clientY - rect.top) / slotHeight);
    return grid.start + Math.max(0, Math.min(slots - 1, slot)) * SLOT_MINUTES;
  };

  return (
    <div
      className="tt-grid"
      data-testid={testId}
      style={{ "--days": days.length, "--slot-h": `${slotHeight}px` } as CSSProperties}
    >
      <div className="tt-corner" />
      {days.map((d) => (
        <div key={d} className="tt-dayhead">
          {DAY_LONG_NAMES[d]}
        </div>
      ))}
      <div className="tt-times" style={{ height }}>
        {hours.map((h) => (
          <span key={h} className="tt-time" style={{ top: y(h) }}>
            {formatClock(h)}
          </span>
        ))}
      </div>
      {days.map((d) => (
        <div
          key={d}
          className="tt-col"
          data-day={d}
          style={{ height, backgroundPositionY: lineOffset }}
          onDragOver={onDragOverSlot ? (e) => onDragOverSlot(d, slotFromEvent(e), e) : undefined}
          onDrop={onDropSlot ? (e) => onDropSlot(d, slotFromEvent(e), e) : undefined}
        >
          {blocked
            .filter((b) => b.day === d && b.end > grid.start && b.start < grid.end)
            .map((b, k) => (
              <div
                key={k}
                className="tt-blocked"
                style={{ top: y(Math.max(b.start, grid.start)), height: y(Math.min(b.end, grid.end)) - y(Math.max(b.start, grid.start)) }}
              />
            ))}
          {items
            .filter((it) => it.day === d)
            .map((it) => (
              <div
                key={it.id}
                className={`tt-session ${it.className}${it.selected ? " selected" : ""}${draggingId === it.id ? " dragging" : ""}`}
                style={{ top: y(it.start) + 1, height: (it.minutes / SLOT_MINUTES) * slotHeight - 2 }}
                title={it.title}
                data-session-id={it.id}
                data-testid="tt-session"
                draggable={draggable}
                onDragStart={onDragStart ? (e) => onDragStart(it.id, e) : undefined}
                onDragEnd={onDragEnd}
                onClick={onSelect ? () => onSelect(it.id) : undefined}
              >
                <strong>{it.lines[0]}</strong>
                {it.lines.slice(1).map((l, k) => (
                  <span key={k} className="tt-line">
                    {l}
                  </span>
                ))}
                {it.pinned && (
                  <span className="pin" aria-label="pinned">
                    📌
                  </span>
                )}
              </div>
            ))}
          {ghost && ghost.day === d && (
            <div
              className={`tt-ghost${ghost.clash ? " clash" : ""}`}
              data-testid="tt-ghost"
              style={{ top: y(ghost.start) + 1, height: (ghost.minutes / SLOT_MINUTES) * slotHeight - 2 }}
            >
              {ghost.label}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
