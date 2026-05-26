/**
 * Mirror of `server/src/types.ts`. Keep these structures in sync.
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

export interface ViewportState {
  /** World-space x of the screen origin (top-left of canvas). */
  panX: number;
  panY: number;
  /** Zoom factor (1 = 100%). */
  zoom: number;
}
