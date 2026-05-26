import { useRef, useState } from "react";
import {
  ArrowRight,
  Circle,
  Eraser,
  Highlighter,
  Minus,
  MousePointer2,
  Pencil,
  Square,
  StickyNote,
  Type,
} from "lucide-react";
import clsx from "clsx";
import { useBoardStore } from "../store/boardStore";
import { FILL_PALETTE, PALETTE } from "../lib/colors";
import type { BoardObject, ToolType } from "../types/board";
import Tooltip from "./Tooltip";
import { applySelectionStyle } from "../lib/applySelectionStyle";

interface ToolDef {
  tool: ToolType;
  label: string;
  icon: typeof Pencil;
  shortcut: string;
}

const TOOLS: ToolDef[] = [
  { tool: "select", label: "Select", icon: MousePointer2, shortcut: "V" },
  { tool: "pencil", label: "Draw", icon: Pencil, shortcut: "P" },
  { tool: "highlighter", label: "Highlighter", icon: Highlighter, shortcut: "H" },
  { tool: "rectangle", label: "Rectangle", icon: Square, shortcut: "R" },
  { tool: "ellipse", label: "Circle", icon: Circle, shortcut: "O" },
  { tool: "line", label: "Line", icon: Minus, shortcut: "L" },
  { tool: "arrow", label: "Arrow", icon: ArrowRight, shortcut: "A" },
  { tool: "text", label: "Text", icon: Type, shortcut: "T" },
  { tool: "sticky", label: "Sticky note", icon: StickyNote, shortcut: "S" },
  { tool: "eraser", label: "Eraser", icon: Eraser, shortcut: "E" },
];

export default function Toolbar() {
  const toolState = useBoardStore((s) => s.toolState);
  const setTool = useBoardStore((s) => s.setTool);
  const selection = useBoardStore((s) => s.selection);
  const [openSwatch, setOpenSwatch] = useState<"stroke" | "fill" | null>(null);

  /**
   * Slider gesture state. We capture the "before" snapshot once on
   * pointerdown so that a continuous drag emits live updates but pushes a
   * single undo entry on release.
   */
  const sliderBeforeRef = useRef<Record<string, BoardObject | null> | null>(null);

  const onPickStroke = (c: string) => {
    setTool({ stroke: c });
    if (selection.length) {
      applySelectionStyle({ stroke: c }, { record: true });
    }
    setOpenSwatch(null);
  };

  const onPickFill = (c: string) => {
    setTool({ fill: c });
    if (selection.length) {
      applySelectionStyle({ fill: c }, { record: true });
    }
    setOpenSwatch(null);
  };

  const onStrokeWidthDown = () => {
    if (!selection.length) return;
    const objs = useBoardStore.getState().objects;
    const snap: Record<string, BoardObject | null> = {};
    for (const id of selection) snap[id] = objs[id] ? { ...objs[id] } : null;
    sliderBeforeRef.current = snap;
  };

  const onStrokeWidthChange = (v: number) => {
    setTool({ strokeWidth: v });
    if (!selection.length) return;
    applySelectionStyle(
      { strokeWidth: v },
      { record: false, beforeOverride: sliderBeforeRef.current ?? undefined }
    );
  };

  const onStrokeWidthCommit = () => {
    if (!selection.length || !sliderBeforeRef.current) return;
    const before = sliderBeforeRef.current;
    sliderBeforeRef.current = null;
    const objs = useBoardStore.getState().objects;
    const after: Record<string, BoardObject | null> = {};
    for (const id of Object.keys(before)) after[id] = objs[id] ?? null;
    useBoardStore.getState().endGesture(before, after);
  };

  return (
    <div className="pointer-events-auto flex items-center gap-1 panel px-2 py-1.5">
      {TOOLS.map((t) => (
        <Tooltip key={t.tool} label={t.label} shortcut={t.shortcut} side="top">
          <button
            type="button"
            className="tool-btn"
            data-active={toolState.tool === t.tool}
            aria-label={`${t.label} (${t.shortcut})`}
            onClick={() => setTool({ tool: t.tool })}
          >
            <t.icon size={18} />
          </button>
        </Tooltip>
      ))}

      <div className="mx-2 h-6 w-px bg-ink-200" />

      <div className="relative">
        <Tooltip label="Stroke color" side="top">
          <button
            type="button"
            className="tool-btn relative"
            aria-label="Stroke color"
            onClick={() => setOpenSwatch((o) => (o === "stroke" ? null : "stroke"))}
          >
            <span
              className="block h-5 w-5 rounded-full ring-2 ring-white"
              style={{ backgroundColor: toolState.stroke }}
            />
          </button>
        </Tooltip>
        {openSwatch === "stroke" && (
          <SwatchPopover
            title="Stroke"
            colors={PALETTE}
            value={toolState.stroke}
            onPick={onPickStroke}
            onClose={() => setOpenSwatch(null)}
          />
        )}
      </div>

      <div className="relative">
        <Tooltip label="Fill color" side="top">
          <button
            type="button"
            className="tool-btn relative"
            aria-label="Fill color"
            onClick={() => setOpenSwatch((o) => (o === "fill" ? null : "fill"))}
          >
            <span
              className={clsx(
                "block h-5 w-5 rounded-full border border-ink-300",
                toolState.fill === "transparent" && "bg-white"
              )}
              style={{
                backgroundColor:
                  toolState.fill === "transparent" ? "white" : toolState.fill,
                backgroundImage:
                  toolState.fill === "transparent"
                    ? "linear-gradient(45deg,#e2e8f0 25%,transparent 25%,transparent 75%,#e2e8f0 75%),linear-gradient(45deg,#e2e8f0 25%,transparent 25%,transparent 75%,#e2e8f0 75%)"
                    : undefined,
                backgroundSize: "8px 8px",
                backgroundPosition: "0 0,4px 4px",
              }}
            />
          </button>
        </Tooltip>
        {openSwatch === "fill" && (
          <SwatchPopover
            title="Fill"
            colors={FILL_PALETTE}
            value={toolState.fill}
            onPick={onPickFill}
            onClose={() => setOpenSwatch(null)}
          />
        )}
      </div>

      <div className="mx-2 h-6 w-px bg-ink-200" />

      <label className="flex items-center gap-2 px-2 text-xs text-ink-600">
        <span className="hidden sm:inline">Size</span>
        <input
          type="range"
          min={1}
          max={24}
          value={toolState.strokeWidth}
          onPointerDown={onStrokeWidthDown}
          onChange={(e) => onStrokeWidthChange(Number(e.target.value))}
          onPointerUp={onStrokeWidthCommit}
          onPointerCancel={onStrokeWidthCommit}
          className="h-1 w-24 accent-ink-900"
          aria-label="Stroke width"
        />
      </label>
    </div>
  );
}

interface SwatchProps {
  title: string;
  colors: string[];
  value: string;
  onPick: (c: string) => void;
  onClose: () => void;
}

function SwatchPopover({ title, colors, value, onPick, onClose }: SwatchProps) {
  return (
    <div
      className="absolute left-1/2 bottom-full z-50 mb-2 w-56 -translate-x-1/2 panel p-3"
      onMouseLeave={onClose}
      role="dialog"
      aria-label={title}
    >
      <div className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-500">
        {title}
      </div>
      <div className="grid grid-cols-5 gap-2">
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            className={clsx(
              "h-7 w-7 rounded-lg ring-1 ring-ink-200 transition-transform hover:scale-110",
              value === c && "ring-2 ring-ink-900"
            )}
            style={{
              backgroundColor: c === "transparent" ? "white" : c,
              backgroundImage:
                c === "transparent"
                  ? "linear-gradient(45deg,#e2e8f0 25%,transparent 25%,transparent 75%,#e2e8f0 75%),linear-gradient(45deg,#e2e8f0 25%,transparent 25%,transparent 75%,#e2e8f0 75%)"
                  : undefined,
              backgroundSize: "8px 8px",
              backgroundPosition: "0 0,4px 4px",
            }}
            aria-label={c}
            onClick={() => onPick(c)}
          />
        ))}
      </div>
    </div>
  );
}
