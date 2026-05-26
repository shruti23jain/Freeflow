import type { BoardObject, PathObject, Point } from "../types/board";

/**
 * Geometry helpers — bounds, hit-testing, transforms.
 *
 * Shapes store axis-aligned (x, y, width, height) plus rotation in radians.
 * Hit-testing for rotated shapes happens by rotating the test point into the
 * shape's local space (so width/height can stay axis-aligned).
 */

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function objectBounds(obj: BoardObject): Bounds {
  if (obj.type === "pencil" || obj.type === "highlighter") {
    const path = obj as PathObject;
    if (path.points.length === 0) {
      return { minX: obj.x, minY: obj.y, maxX: obj.x, maxY: obj.y };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of path.points) {
      const wx = obj.x + p.x;
      const wy = obj.y + p.y;
      if (wx < minX) minX = wx;
      if (wy < minY) minY = wy;
      if (wx > maxX) maxX = wx;
      if (wy > maxY) maxY = wy;
    }
    const pad = obj.strokeWidth / 2 + 2;
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }
  const minX = Math.min(obj.x, obj.x + obj.width);
  const minY = Math.min(obj.y, obj.y + obj.height);
  const maxX = Math.max(obj.x, obj.x + obj.width);
  const maxY = Math.max(obj.y, obj.y + obj.height);
  return { minX, minY, maxX, maxY };
}

export function unionBounds(list: BoardObject[]): Bounds | null {
  if (!list.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const o of list) {
    const b = objectBounds(o);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return { minX, minY, maxX, maxY };
}

export function intersects(a: Bounds, b: Bounds): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
}

export function pointInBounds(p: Point, b: Bounds): boolean {
  return p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
}

export function rotatePoint(p: Point, around: Point, angle: number): Point {
  if (angle === 0) return p;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = p.x - around.x;
  const dy = p.y - around.y;
  return { x: around.x + dx * c - dy * s, y: around.y + dx * s + dy * c };
}

export function objectCenter(obj: BoardObject): Point {
  const b = objectBounds(obj);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

export function hitTest(obj: BoardObject, point: Point): boolean {
  // Rotate the test point into the object's local frame.
  const center = objectCenter(obj);
  const local = rotatePoint(point, center, -obj.rotation);

  if (obj.type === "pencil" || obj.type === "highlighter") {
    const path = obj as PathObject;
    const tolerance = Math.max(obj.strokeWidth, 6);
    for (let i = 0; i < path.points.length - 1; i++) {
      const a = { x: obj.x + path.points[i].x, y: obj.y + path.points[i].y };
      const b = { x: obj.x + path.points[i + 1].x, y: obj.y + path.points[i + 1].y };
      if (distanceToSegment(local, a, b) <= tolerance) return true;
    }
    return false;
  }
  if (obj.type === "line" || obj.type === "arrow") {
    const a = { x: obj.x, y: obj.y };
    const b = { x: obj.x + obj.width, y: obj.y + obj.height };
    return distanceToSegment(local, a, b) <= Math.max(obj.strokeWidth, 8);
  }
  const b = objectBounds(obj);
  if (obj.type === "ellipse") {
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const rx = Math.max(1, (b.maxX - b.minX) / 2);
    const ry = Math.max(1, (b.maxY - b.minY) / 2);
    const dx = (local.x - cx) / rx;
    const dy = (local.y - cy) / ry;
    return dx * dx + dy * dy <= 1;
  }
  return pointInBounds(local, b);
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = a.x + t * vx;
  const py = a.y + t * vy;
  return Math.hypot(p.x - px, p.y - py);
}
