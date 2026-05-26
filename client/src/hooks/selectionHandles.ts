export type HandleId =
  | "nw"
  | "n"
  | "ne"
  | "w"
  | "e"
  | "sw"
  | "s"
  | "se"
  | "rotate";

export const HANDLE_HIT_RADIUS = 10;
export const ROTATION_HANDLE_DISTANCE = 22;

/** Visual offsets in screen space relative to selection bounding box. */
export const HANDLE_OFFSETS: Record<HandleId, { fx: number; fy: number }> = {
  nw: { fx: 0, fy: 0 },
  n: { fx: 0.5, fy: 0 },
  ne: { fx: 1, fy: 0 },
  w: { fx: 0, fy: 0.5 },
  e: { fx: 1, fy: 0.5 },
  sw: { fx: 0, fy: 1 },
  s: { fx: 0.5, fy: 1 },
  se: { fx: 1, fy: 1 },
  rotate: { fx: 0.5, fy: 0 },
};
