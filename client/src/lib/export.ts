import type { BoardObject, PathObject, ShapeObject, StickyObject, TextObject } from "../types/board";
import { renderBoard, type RenderOptions } from "./render";
import { unionBounds } from "./geometry";

const EXPORT_PADDING = 32;

function safeFilename(roomId: string, ext: string): string {
  const safeId = roomId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `freeflow_${safeId}_${stamp}.${ext}`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

interface ExportArgs {
  roomId: string;
  order: string[];
  objects: Record<string, BoardObject>;
}

export function exportJson(args: ExportArgs): void {
  const payload = {
    version: 1,
    roomId: args.roomId,
    exportedAt: new Date().toISOString(),
    objects: args.order
      .map((id) => args.objects[id])
      .filter((o): o is BoardObject => Boolean(o)),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  downloadBlob(blob, safeFilename(args.roomId, "json"));
}

interface ExportImageArgs extends ExportArgs {
  scale?: number;
  background?: string;
}

function buildOffscreenRender({ order, objects, scale = 2, background }: ExportImageArgs): {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
} | null {
  const list = order.map((id) => objects[id]).filter((o): o is BoardObject => Boolean(o));
  const bounds = unionBounds(list);
  if (!bounds) return null;
  const minX = bounds.minX - EXPORT_PADDING;
  const minY = bounds.minY - EXPORT_PADDING;
  const maxX = bounds.maxX + EXPORT_PADDING;
  const maxY = bounds.maxY + EXPORT_PADDING;
  const width = Math.max(1, Math.ceil(maxX - minX));
  const height = Math.max(1, Math.ceil(maxY - minY));

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const opts: RenderOptions = {
    width,
    height,
    dpr: scale,
    viewport: { panX: -minX, panY: -minY, zoom: 1 },
    background: background ?? "#ffffff",
  };
  renderBoard(ctx, opts, order, objects);
  return { canvas, width, height };
}

export async function exportPng(args: ExportImageArgs): Promise<void> {
  const result = buildOffscreenRender(args);
  if (!result) return;
  const blob: Blob | null = await new Promise((resolve) =>
    result.canvas.toBlob((b) => resolve(b), "image/png")
  );
  if (!blob) return;
  downloadBlob(blob, safeFilename(args.roomId, "png"));
}

export async function exportPdf(args: ExportImageArgs): Promise<void> {
  const result = buildOffscreenRender(args);
  if (!result) return;
  // jsPDF is large; load it on demand only when the user exports a PDF.
  const { default: jsPDF } = await import("jspdf");
  const dataUrl = result.canvas.toDataURL("image/png");
  const orientation = result.width >= result.height ? "landscape" : "portrait";
  const pdf = new jsPDF({
    orientation,
    unit: "px",
    format: [result.width, result.height],
    compress: true,
  });
  pdf.addImage(dataUrl, "PNG", 0, 0, result.width, result.height);
  const blob = pdf.output("blob");
  downloadBlob(blob, safeFilename(args.roomId, "pdf"));
}

/**
 * SVG export. We synthesize markup by walking the object list — this keeps
 * vector fidelity and avoids embedding a raster.
 */
export function exportSvg(args: ExportArgs): void {
  const list = args.order
    .map((id) => args.objects[id])
    .filter((o): o is BoardObject => Boolean(o));
  const bounds = unionBounds(list);
  if (!bounds) return;
  const minX = bounds.minX - EXPORT_PADDING;
  const minY = bounds.minY - EXPORT_PADDING;
  const width = Math.max(1, Math.ceil(bounds.maxX - bounds.minX + EXPORT_PADDING * 2));
  const height = Math.max(1, Math.ceil(bounds.maxY - bounds.minY + EXPORT_PADDING * 2));

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">`
  );
  parts.push(`<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#ffffff"/>`);
  for (const obj of list) {
    parts.push(serializeObject(obj));
  }
  parts.push(`</svg>`);
  const blob = new Blob([parts.join("")], { type: "image/svg+xml" });
  downloadBlob(blob, safeFilename(args.roomId, "svg"));
}

function transformAttr(obj: BoardObject): string {
  if (!obj.rotation) return "";
  const cx = obj.x + obj.width / 2;
  const cy = obj.y + obj.height / 2;
  const deg = (obj.rotation * 180) / Math.PI;
  return ` transform="rotate(${deg.toFixed(3)} ${cx} ${cy})"`;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function serializeObject(obj: BoardObject): string {
  const fill = obj.fill && obj.fill !== "transparent" ? obj.fill : "none";
  const opacity = obj.opacity ?? 1;
  switch (obj.type) {
    case "pencil":
    case "highlighter": {
      const path = obj as PathObject;
      if (!path.points.length) return "";
      const d = path.points
        .map((p, i) =>
          `${i === 0 ? "M" : "L"}${(obj.x + p.x).toFixed(2)} ${(obj.y + p.y).toFixed(2)}`
        )
        .join(" ");
      return `<path d="${d}" fill="none" stroke="${obj.stroke}" stroke-width="${obj.strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"${transformAttr(obj)}/>`;
    }
    case "rectangle": {
      const s = obj as ShapeObject;
      const x = Math.min(s.x, s.x + s.width);
      const y = Math.min(s.y, s.y + s.height);
      const w = Math.abs(s.width);
      const h = Math.abs(s.height);
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" ry="6" fill="${fill}" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" opacity="${opacity}"${transformAttr(obj)}/>`;
    }
    case "ellipse": {
      const s = obj as ShapeObject;
      const cx = s.x + s.width / 2;
      const cy = s.y + s.height / 2;
      const rx = Math.abs(s.width / 2);
      const ry = Math.abs(s.height / 2);
      return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" opacity="${opacity}"${transformAttr(obj)}/>`;
    }
    case "line": {
      const s = obj as ShapeObject;
      return `<line x1="${s.x}" y1="${s.y}" x2="${s.x + s.width}" y2="${s.y + s.height}" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" stroke-linecap="round" opacity="${opacity}"${transformAttr(obj)}/>`;
    }
    case "arrow": {
      const s = obj as ShapeObject;
      const x1 = s.x;
      const y1 = s.y;
      const x2 = s.x + s.width;
      const y2 = s.y + s.height;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = 8 + s.strokeWidth * 2;
      const ax1 = x2 - headLen * Math.cos(angle - Math.PI / 7);
      const ay1 = y2 - headLen * Math.sin(angle - Math.PI / 7);
      const ax2 = x2 - headLen * Math.cos(angle + Math.PI / 7);
      const ay2 = y2 - headLen * Math.sin(angle + Math.PI / 7);
      return [
        `<g opacity="${opacity}"${transformAttr(obj)}>`,
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" stroke-linecap="round"/>`,
        `<polygon points="${x2},${y2} ${ax1},${ay1} ${ax2},${ay2}" fill="${s.stroke}"/>`,
        `</g>`,
      ].join("");
    }
    case "text": {
      const t = obj as TextObject;
      const lines = t.text.split("\n");
      const lh = t.fontSize * 1.2;
      const tspans = lines
        .map(
          (l, i) =>
            `<tspan x="${t.x}" dy="${i === 0 ? 0 : lh}">${escapeXml(l)}</tspan>`
        )
        .join("");
      return `<text x="${t.x}" y="${t.y + t.fontSize}" font-family="Inter, system-ui, sans-serif" font-size="${t.fontSize}" fill="${t.stroke}" opacity="${opacity}"${transformAttr(obj)}>${tspans}</text>`;
    }
    case "sticky": {
      const s = obj as StickyObject;
      const x = Math.min(s.x, s.x + s.width);
      const y = Math.min(s.y, s.y + s.height);
      const w = Math.max(40, Math.abs(s.width));
      const h = Math.max(40, Math.abs(s.height));
      const fillCol = s.fill && s.fill !== "transparent" ? s.fill : "#fef08a";
      const padding = 12;
      const lineHeight = s.fontSize * 1.3;
      const lines = s.text.split("\n");
      const tspans = lines
        .map((l, i) => `<tspan x="${x + padding}" dy="${i === 0 ? 0 : lineHeight}">${escapeXml(l)}</tspan>`)
        .join("");
      return [
        `<g opacity="${opacity}"${transformAttr(obj)}>`,
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" ry="8" fill="${fillCol}"/>`,
        `<text x="${x + padding}" y="${y + padding + s.fontSize}" font-family="Inter, system-ui, sans-serif" font-size="${s.fontSize}" fill="#1f2937">${tspans}</text>`,
        `</g>`,
      ].join("");
    }
    default:
      return "";
  }
}

export { downloadDataUrl };
