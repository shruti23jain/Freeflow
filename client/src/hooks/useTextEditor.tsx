import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createObject, useBoardStore } from "../store/boardStore";
import { getSocket } from "../lib/socket";
import { throttle } from "../lib/timing";
import type { BoardObject, StickyObject, TextObject } from "../types/board";

interface EditingState {
  id: string;
  type: "text" | "sticky";
  worldX: number;
  worldY: number;
  width: number;
  height: number;
  fontSize: number;
  text: string;
  fill: string;
  stroke: string;
}

const TEXT_EMIT_INTERVAL_MS = 80;

/**
 * Mounts a floating <textarea> over the canvas while editing text or sticky
 * note content.
 *
 * Sync model:
 *  - Each keystroke updates local React state immediately (responsive UX),
 *    then upserts the latest object into the board store (so the canvas
 *    behind the textarea reflects every character), then emits a throttled
 *    `object-update` so collaborators see the same characters in real time.
 *  - On commit (blur / Enter / Escape), we flush the throttle and push a
 *    single undo entry covering the whole edit session (before → after) so
 *    a single ⌘Z reverts the entire edit, not each keystroke.
 */
export function useTextEditor(
  canvasRef: React.RefObject<HTMLCanvasElement>,
  containerRef: React.RefObject<HTMLDivElement>
): { element: ReactNode; openEditorFor: (obj: BoardObject) => void } {
  const [editing, setEditing] = useState<EditingState | null>(null);
  const panX = useBoardStore((s) => s.panX);
  const panY = useBoardStore((s) => s.panY);
  const zoom = useBoardStore((s) => s.zoom);

  /** Snapshot of the object before the editing session began. */
  const beforeRef = useRef<BoardObject | null>(null);

  const emitTextUpdate = useMemo(
    () =>
      throttle((obj: BoardObject) => {
        const socket = getSocket();
        if (socket.connected) socket.emit("object-update", obj);
      }, TEXT_EMIT_INTERVAL_MS),
    []
  );

  // Cancel any in-flight throttled emit if the component unmounts mid-edit.
  useEffect(() => () => emitTextUpdate.cancel(), [emitTextUpdate]);

  const openEditorFor = useCallback((obj: BoardObject) => {
    if (obj.type !== "text" && obj.type !== "sticky") return;
    const t = obj as TextObject | StickyObject;
    beforeRef.current = { ...(obj as BoardObject) };
    setEditing({
      id: obj.id,
      type: obj.type,
      worldX: Math.min(obj.x, obj.x + obj.width),
      worldY: Math.min(obj.y, obj.y + obj.height),
      width: Math.max(120, Math.abs(obj.width)),
      height: Math.max(40, Math.abs(obj.height)),
      fontSize: t.fontSize,
      text: t.text,
      fill: obj.fill,
      stroke: obj.stroke,
    });
  }, []);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id: string }>).detail;
      if (!detail) return;
      const obj = useBoardStore.getState().objects[detail.id];
      if (obj) openEditorFor(obj);
    };
    window.addEventListener("freeflow:edit-text", handler as EventListener);
    return () =>
      window.removeEventListener(
        "freeflow:edit-text",
        handler as EventListener
      );
  }, [openEditorFor]);

  /** Apply a per-keystroke text change locally + broadcast (throttled). */
  const onTextChange = useCallback(
    (newText: string) => {
      setEditing((prev) => (prev ? { ...prev, text: newText } : prev));
      const current = useBoardStore.getState().objects[editing?.id ?? ""];
      if (!current || (current.type !== "text" && current.type !== "sticky")) {
        return;
      }
      const next = createObject({
        ...(current as BoardObject),
        type: current.type,
        text: newText,
        fontSize: (current as TextObject | StickyObject).fontSize,
        version: current.version + 1,
      });
      useBoardStore.getState().applyLocalUpsert(next, false);
      emitTextUpdate(next);
    },
    [editing?.id, emitTextUpdate]
  );

  const commit = useCallback(
    (deleteIfEmpty: boolean) => {
      if (!editing) return;
      // Make sure the latest keystroke has been broadcast before we finalize.
      emitTextUpdate.flush();

      const before = beforeRef.current;
      beforeRef.current = null;

      const current = useBoardStore.getState().objects[editing.id];
      if (!current) {
        setEditing(null);
        return;
      }

      const trimmed = editing.text;
      if (deleteIfEmpty && !trimmed.trim()) {
        useBoardStore.getState().applyLocalDelete([current.id], false);
        if (before) {
          useBoardStore
            .getState()
            .endGesture({ [current.id]: before }, { [current.id]: null });
        }
        getSocket().emit("object-delete", { ids: [current.id] });
        setEditing(null);
        return;
      }

      // Push one undo step covering the whole session.
      if (before) {
        const after = useBoardStore.getState().objects[current.id] ?? current;
        useBoardStore
          .getState()
          .endGesture({ [current.id]: before }, { [current.id]: after });
        // Re-broadcast the final state so any in-flight throttled update
        // can't be the last thing peers see.
        getSocket().emit("object-update", after);
      }
      setEditing(null);
    },
    [editing, emitTextUpdate]
  );

  if (!editing || !containerRef.current || !canvasRef.current) {
    return { element: null, openEditorFor };
  }

  const screenLeft = editing.worldX * zoom + panX;
  const screenTop = editing.worldY * zoom + panY;
  const screenWidth = editing.width * zoom;
  const screenHeight = editing.height * zoom;
  const fontSize = editing.fontSize * zoom;

  const isSticky = editing.type === "sticky";

  const element = (
    <textarea
      autoFocus
      value={editing.text}
      onChange={(e) => onTextChange(e.target.value)}
      onBlur={() => commit(true)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          commit(true);
          return;
        }
        if (e.key === "Enter" && !e.shiftKey && editing.type === "text") {
          e.preventDefault();
          commit(true);
          return;
        }
      }}
      maxLength={4000}
      className="absolute resize-none rounded-md outline-none ring-2 ring-indigo-300 transition-shadow"
      style={{
        left: screenLeft,
        top: screenTop,
        width: Math.max(80, screenWidth),
        minHeight: Math.max(28, screenHeight),
        padding: isSticky ? `${12 * zoom}px` : 0,
        background: isSticky ? editing.fill : "rgba(255,255,255,0.6)",
        color: isSticky ? "#1f2937" : editing.stroke,
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize,
        lineHeight: 1.3,
        boxShadow: isSticky ? "0 4px 14px rgba(15,23,42,0.18)" : undefined,
      }}
      aria-label={isSticky ? "Sticky note text" : "Text"}
    />
  );

  return { element, openEditorFor };
}
