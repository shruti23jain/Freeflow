import type {
  BoardObject,
  PathObject,
  ShapeObject,
  StickyObject,
  TextObject,
  ViewportState,
} from "../types/board";
import { intersects, objectBounds, type Bounds } from "./geometry";

/**
 * Canvas rendering pipeline. The renderer is intentionally a plain function
 * so it can be reused for export-to-PNG via an offscreen canvas.
 *
 * Performance notes:
 *  - We cull objects whose world bounds don't intersect the viewport.
 *  - Path objects use a single Path2D batched stroke per object.
 *  - We avoid per-frame allocations by reusing a `tmp` viewport bounds object.
 */

export interface RenderOptions {
  width: number;
  height: number;
  dpr: number;
  viewport: ViewportState;
  /** Optional clip the renderer uses to skip off-screen draws. */
  background?: string;
}

const tmpViewportBounds: Bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

export function viewportBounds(opts: RenderOptions): Bounds {
  const { width, height, viewport } = opts;
  tmpViewportBounds.minX = -viewport.panX / viewport.zoom;
  tmpViewportBounds.minY = -viewport.panY / viewport.zoom;
  tmpViewportBounds.maxX = tmpViewportBounds.minX + width / viewport.zoom;
  tmpViewportBounds.maxY = tmpViewportBounds.minY + height / viewport.zoom;
  return tmpViewportBounds;
}

export function drawDotGrid(ctx: CanvasRenderingContext2D, opts: RenderOptions): void {
  const { width, height, viewport } = opts;
  const baseSpacing = 24;
  const spacing = baseSpacing * viewport.zoom;
  if (spacing < 6) return;

  const offsetX = ((viewport.panX % spacing) + spacing) % spacing;
  const offsetY = ((viewport.panY % spacing) + spacing) % spacing;

  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.07)";
  const r = Math.max(0.6, Math.min(1.4, viewport.zoom * 0.9));
  for (let x = offsetX; x < width; x += spacing) {
    for (let y = offsetY; y < height; y += spacing) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function applyWorldTransform(
  ctx: CanvasRenderingContext2D,
  opts: RenderOptions
): void {
  ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
  ctx.translate(opts.viewport.panX, opts.viewport.panY);
  ctx.scale(opts.viewport.zoom, opts.viewport.zoom);
}

export function renderObject(ctx: CanvasRenderingContext2D, obj: BoardObject): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, obj.opacity));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (obj.rotation) {
    const b = objectBounds(obj);
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    ctx.translate(cx, cy);
    ctx.rotate(obj.rotation);
    ctx.translate(-cx, -cy);
  }

  switch (obj.type) {
    case "pencil":
    case "highlighter":
      renderPath(ctx, obj as PathObject);
      break;
    case "rectangle":
      renderRect(ctx, obj as ShapeObject);
      break;
    case "ellipse":
      renderEllipse(ctx, obj as ShapeObject);
      break;
    case "line":
      renderLine(ctx, obj as ShapeObject);
      break;
    case "arrow":
      renderArrow(ctx, obj as ShapeObject);
      break;
    case "text":
      renderText(ctx, obj as TextObject);
      break;
    case "sticky":
      renderSticky(ctx, obj as StickyObject);
      break;
    default:
      break;
  }

  ctx.restore();
}

function renderPath(ctx: CanvasRenderingContext2D, obj: PathObject): void {
  if (obj.points.length === 0) return;
  ctx.strokeStyle = obj.stroke;
  ctx.lineWidth = obj.strokeWidth;
  ctx.beginPath();
  ctx.moveTo(obj.x + obj.points[0].x, obj.y + obj.points[0].y);
  for (let i = 1; i < obj.points.length; i++) {
    const p = obj.points[i];
    ctx.lineTo(obj.x + p.x, obj.y + p.y);
  }
  ctx.stroke();
}

function renderRect(ctx: CanvasRenderingContext2D, obj: ShapeObject): void {
  const x = Math.min(obj.x, obj.x + obj.width);
  const y = Math.min(obj.y, obj.y + obj.height);
  const w = Math.abs(obj.width);
  const h = Math.abs(obj.height);
  if (obj.fill && obj.fill !== "transparent") {
    ctx.fillStyle = obj.fill;
    roundRectPath(ctx, x, y, w, h, Math.min(8, w / 6, h / 6));
    ctx.fill();
  }
  if (obj.strokeWidth > 0) {
    ctx.strokeStyle = obj.stroke;
    ctx.lineWidth = obj.strokeWidth;
    roundRectPath(ctx, x, y, w, h, Math.min(8, w / 6, h / 6));
    ctx.stroke();
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderEllipse(ctx: CanvasRenderingContext2D, obj: ShapeObject): void {
  const cx = obj.x + obj.width / 2;
  const cy = obj.y + obj.height / 2;
  const rx = Math.abs(obj.width / 2);
  const ry = Math.abs(obj.height / 2);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  if (obj.fill && obj.fill !== "transparent") {
    ctx.fillStyle = obj.fill;
    ctx.fill();
  }
  if (obj.strokeWidth > 0) {
    ctx.strokeStyle = obj.stroke;
    ctx.lineWidth = obj.strokeWidth;
    ctx.stroke();
  }
}

function renderLine(ctx: CanvasRenderingContext2D, obj: ShapeObject): void {
  ctx.strokeStyle = obj.stroke;
  ctx.lineWidth = obj.strokeWidth;
  ctx.beginPath();
  ctx.moveTo(obj.x, obj.y);
  ctx.lineTo(obj.x + obj.width, obj.y + obj.height);
  ctx.stroke();
}

function renderArrow(ctx: CanvasRenderingContext2D, obj: ShapeObject): void {
  const x1 = obj.x;
  const y1 = obj.y;
  const x2 = obj.x + obj.width;
  const y2 = obj.y + obj.height;
  ctx.strokeStyle = obj.stroke;
  ctx.fillStyle = obj.stroke;
  ctx.lineWidth = obj.strokeWidth;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  // arrowhead
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = 8 + obj.strokeWidth * 2;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle - Math.PI / 7),
    y2 - headLen * Math.sin(angle - Math.PI / 7)
  );
  ctx.lineTo(
    x2 - headLen * Math.cos(angle + Math.PI / 7),
    y2 - headLen * Math.sin(angle + Math.PI / 7)
  );
  ctx.closePath();
  ctx.fill();
}

function renderText(ctx: CanvasRenderingContext2D, obj: TextObject): void {
  if (!obj.text) return;
  ctx.fillStyle = obj.stroke;
  ctx.font = `${obj.fontSize}px Inter, system-ui, sans-serif`;
  ctx.textBaseline = "top";
  const lines = obj.text.split("\n");
  const lineHeight = obj.fontSize * 1.2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], obj.x, obj.y + i * lineHeight);
  }
}

function renderSticky(ctx: CanvasRenderingContext2D, obj: StickyObject): void {
  const x = Math.min(obj.x, obj.x + obj.width);
  const y = Math.min(obj.y, obj.y + obj.height);
  const w = Math.max(40, Math.abs(obj.width));
  const h = Math.max(40, Math.abs(obj.height));
  ctx.fillStyle = obj.fill && obj.fill !== "transparent" ? obj.fill : "#fef08a";
  ctx.shadowColor = "rgba(15,23,42,0.18)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  if (obj.text) {
    ctx.fillStyle = "#1f2937";
    ctx.font = `${obj.fontSize}px Inter, system-ui, sans-serif`;
    ctx.textBaseline = "top";
    const padding = 12;
    const lineHeight = obj.fontSize * 1.3;
    const wrapped = wrapText(ctx, obj.text, w - padding * 2);
    for (let i = 0; i < wrapped.length; i++) {
      ctx.fillText(wrapped[i], x + padding, y + padding + i * lineHeight);
    }
  }
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (!paragraph) {
      lines.push("");
      continue;
    }
    const words = paragraph.split(" ");
    let current = "";
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export function renderBoard(
  ctx: CanvasRenderingContext2D,
  opts: RenderOptions,
  order: string[],
  objects: Record<string, BoardObject>
): void {
  const { width, height, background } = opts;
  ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
  ctx.fillStyle = background ?? "#f8fafc";
  ctx.fillRect(0, 0, width, height);

  drawDotGrid(ctx, opts);

  applyWorldTransform(ctx, opts);
  const view = viewportBounds(opts);
  for (const id of order) {
    const obj = objects[id];
    if (!obj) continue;
    const b = objectBounds(obj);
    if (!intersects(b, view)) continue;
    renderObject(ctx, obj);
  }
}
