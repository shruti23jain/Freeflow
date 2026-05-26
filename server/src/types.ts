/**
 * Shared real-time + persistence types for the whiteboard.
 *
 * Mirrored on the client in `client/src/types/board.ts` so both ends stay in sync.
 */

export type ToolType =
  | "select"
  | "pencil"
  | "highlighter"
  | "rectangle"
  | "ellipse"
  | "line"
  | "arrow"
  | "text"
  | "sticky"
  | "eraser";

export interface Point {
  x: number;
  y: number;
}

export interface BaseObject {
  id: string;
  type: ToolType;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  stroke: string;
  fill: string;
  strokeWidth: number;
  opacity: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  /** monotonic counter; later writes win on conflict */
  version: number;
}

export interface PathObject extends BaseObject {
  type: "pencil" | "highlighter";
  points: Point[];
}

export interface ShapeObject extends BaseObject {
  type: "rectangle" | "ellipse" | "line" | "arrow";
}

export interface TextObject extends BaseObject {
  type: "text";
  text: string;
  fontSize: number;
}

export interface StickyObject extends BaseObject {
  type: "sticky";
  text: string;
  fontSize: number;
}

export type BoardObject =
  | PathObject
  | ShapeObject
  | TextObject
  | StickyObject;

export interface PresenceUser {
  id: string;
  name: string;
  color: string;
  avatar: string;
  cursor?: Point | null;
  selection?: string[];
}

export interface BoardSnapshot {
  roomId: string;
  objects: Record<string, BoardObject>;
  updatedAt: number;
}

export interface CommentThread {
  id: string;
  objectId: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: number;
}

/** Bounded by validation; see `src/validation.ts`. */
export const LIMITS = {
  MAX_NAME: 60,
  MAX_TEXT: 4000,
  MAX_POINTS_PER_PATH: 5000,
  MAX_OBJECTS_PER_ROOM: 5000,
  MAX_COMMENT: 1000,
  MAX_OBJECT_DIMENSION: 100000,
  MAX_ROOM_PARTICIPANTS: 50,
} as const;
