import { useBoardStore } from "../store/boardStore";
import { getSocket } from "./socket";
import type { BoardObject } from "../types/board";

export interface StylePatch {
  stroke?: string;
  fill?: string;
  strokeWidth?: number;
  opacity?: number;
  fontSize?: number;
}

interface ApplyOptions {
  /** When true, push a single undo entry covering the whole change. */
  record?: boolean;
  /**
   * Optional per-id override of the "before" snapshot. Useful when the change
   * spans multiple `apply()` calls (e.g. a slider drag) and we want one undo
   * step covering the entire gesture rather than one per tick.
   */
  beforeOverride?: Record<string, BoardObject | null>;
}

/**
 * Apply a style patch to every object currently in the selection.
 *
 * Returns the new "before"/"after" snapshots for the affected objects so a
 * caller managing a multi-tick gesture (e.g. a slider) can finalize history
 * later via `endGesture(before, after)`.
 */
export function applySelectionStyle(
  patch: StylePatch,
  options: ApplyOptions = { record: true }
): {
  before: Record<string, BoardObject | null>;
  after: Record<string, BoardObject | null>;
  updated: BoardObject[];
} {
  const { selection, objects } = useBoardStore.getState();
  const before: Record<string, BoardObject | null> = {};
  const after: Record<string, BoardObject | null> = {};
  const updated: BoardObject[] = [];

  if (!selection.length) {
    return { before, after, updated };
  }

  const socket = getSocket();
  const now = Date.now();

  for (const id of selection) {
    const obj = objects[id];
    if (!obj) continue;

    const applicable: Partial<BoardObject> = {};
    if (patch.stroke !== undefined) applicable.stroke = patch.stroke;
    if (patch.fill !== undefined) applicable.fill = patch.fill;
    if (patch.strokeWidth !== undefined) applicable.strokeWidth = patch.strokeWidth;
    if (patch.opacity !== undefined) applicable.opacity = patch.opacity;
    // fontSize is only valid for text & sticky.
    if (
      patch.fontSize !== undefined &&
      (obj.type === "text" || obj.type === "sticky")
    ) {
      (applicable as { fontSize?: number }).fontSize = patch.fontSize;
    }

    if (Object.keys(applicable).length === 0) continue;

    const beforeSnap = options.beforeOverride?.[id] ?? { ...obj };
    before[id] = beforeSnap;

    const next = {
      ...obj,
      ...applicable,
      version: obj.version + 1,
      updatedAt: now,
    } as BoardObject;
    useBoardStore.getState().applyLocalUpsert(next, false);
    after[id] = next;
    updated.push(next);
    socket.emit("object-update", next);
  }

  if (options.record && updated.length > 0) {
    useBoardStore.getState().endGesture(before, after);
  }
  return { before, after, updated };
}
