import { useEffect, useMemo, useRef } from "react";
import { useBoardStore } from "../store/boardStore";
import { getSocket } from "../lib/socket";
import { renderBoard, type RenderOptions } from "../lib/render";
import { useCanvasInteractions } from "../hooks/useCanvasInteractions";
import { useTextEditor } from "../hooks/useTextEditor";
import TopBar from "./TopBar";
import Toolbar from "./Toolbar";
import RemoteCursors from "./RemoteCursors";
import SelectionOverlay from "./SelectionOverlay";
import CallPanel from "./CallPanel";
import { useWebRTC } from "../hooks/useWebRTC";
import { hitTest } from "../lib/geometry";
import { throttle } from "../lib/timing";
import type { Point } from "../types/board";

/**
 * Top-level whiteboard. Owns the <canvas>, drives the render loop, and routes
 * pointer events to the interaction hook.
 */
export default function Whiteboard() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const objects = useBoardStore((s) => s.objects);
  const order = useBoardStore((s) => s.order);
  const panX = useBoardStore((s) => s.panX);
  const panY = useBoardStore((s) => s.panY);
  const zoom = useBoardStore((s) => s.zoom);
  const selection = useBoardStore((s) => s.selection);
  const presence = useBoardStore((s) => s.presence);
  const me = useBoardStore((s) => s.me);
  const followingUserId = useBoardStore((s) => s.followingUserId);
  const followedCursor = useBoardStore((s) =>
    followingUserId ? s.presence[followingUserId]?.cursor ?? null : null
  );

  // Imperative refs to the latest values for the render loop.
  const stateRef = useRef({ objects, order, panX, panY, zoom });
  stateRef.current = { objects, order, panX, panY, zoom };

  const interactions = useCanvasInteractions(canvasRef);
  const textEditor = useTextEditor(canvasRef, containerRef);
  const webrtc = useWebRTC();

  /** Throttled cursor emit. ~30Hz keeps motion smooth without flooding. */
  const emitCursor = useMemo(
    () =>
      throttle((p: Point | null) => {
        const socket = getSocket();
        if (socket.connected) socket.emit("cursor-move", { cursor: p });
      }, 30),
    []
  );

  // Render loop.
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let raf = 0;
    let mounted = true;

    const render = () => {
      if (!mounted) return;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      const opts: RenderOptions = {
        width: w,
        height: h,
        dpr,
        viewport: {
          panX: stateRef.current.panX,
          panY: stateRef.current.panY,
          zoom: stateRef.current.zoom,
        },
      };
      renderBoard(ctx, opts, stateRef.current.order, stateRef.current.objects);

      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);

    const onResize = () => {
      // Resize handled inside render loop; just nudge a frame.
    };
    window.addEventListener("resize", onResize);

    return () => {
      mounted = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  // Track and broadcast local pointer position in world space.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onMove = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      const wx = (sx - stateRef.current.panX) / stateRef.current.zoom;
      const wy = (sy - stateRef.current.panY) / stateRef.current.zoom;
      emitCursor({ x: wx, y: wy });
    };
    const onLeave = () => emitCursor(null);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onLeave);
    return () => {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      emitCursor.cancel();
    };
  }, [emitCursor]);

  // Selection broadcasts.
  useEffect(() => {
    const socket = getSocket();
    if (socket.connected) socket.emit("selection-change", { ids: selection });
  }, [selection]);

  // "Follow user" — keep the followed user's cursor centered in view. The
  // pan target updates on every cursor frame from the peer; the rAF loop
  // smoothly lerps toward it.
  useEffect(() => {
    if (!followingUserId || !followedCursor) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let raf = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const rect = canvas.getBoundingClientRect();
      const { zoom: z, panX: px, panY: py } = useBoardStore.getState();
      const targetPanX = rect.width / 2 - followedCursor.x * z;
      const targetPanY = rect.height / 2 - followedCursor.y * z;
      const nextX = px + (targetPanX - px) * 0.18;
      const nextY = py + (targetPanY - py) * 0.18;
      if (Math.abs(nextX - px) > 0.05 || Math.abs(nextY - py) > 0.05) {
        useBoardStore.getState().setCamera({ panX: nextX, panY: nextY });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [followingUserId, followedCursor]);

  // Cancel "follow" on any manual canvas interaction or Esc.
  useEffect(() => {
    if (!followingUserId) return;
    const canvas = canvasRef.current;
    const cancel = () => useBoardStore.getState().setFollowingUser(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("keydown", onKey);
    canvas?.addEventListener("pointerdown", cancel);
    canvas?.addEventListener("wheel", cancel, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      canvas?.removeEventListener("pointerdown", cancel);
      canvas?.removeEventListener("wheel", cancel);
    };
  }, [followingUserId]);

  // Keyboard shortcuts: tools + edit ops.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) {
        return;
      }
      const meta = e.metaKey || e.ctrlKey;
      if (meta && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          useBoardStore.getState().redo();
        } else {
          useBoardStore.getState().undo();
        }
        // After undo/redo, sync state to peers.
        const socket = getSocket();
        const { objects: allObjects } = useBoardStore.getState();
        for (const o of Object.values(allObjects)) socket.emit("object-update", o);
        return;
      }
      if (meta && e.key.toLowerCase() === "y") {
        e.preventDefault();
        useBoardStore.getState().redo();
        return;
      }
      if (meta && e.key.toLowerCase() === "d") {
        e.preventDefault();
        interactions.duplicateSelection();
        return;
      }
      if (meta && e.key.toLowerCase() === "a") {
        e.preventDefault();
        const all = useBoardStore.getState().order;
        useBoardStore.getState().setSelection(all);
        return;
      }
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        interactions.deleteSelection();
        return;
      }
      if (e.key === "Escape") {
        useBoardStore.getState().setSelection([]);
        return;
      }
      const map: Record<string, string> = {
        v: "select",
        p: "pencil",
        h: "highlighter",
        r: "rectangle",
        o: "ellipse",
        l: "line",
        a: "arrow",
        t: "text",
        s: "sticky",
        e: "eraser",
      };
      const tool = map[e.key.toLowerCase()];
      if (tool) {
        useBoardStore.getState().setTool({ tool: tool as never });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [interactions]);

  const cursorClass = useCursor();

  // Hover hint: when in select mode, show pointer over hit objects, otherwise crosshair.
  const onPointerMoveCanvas = (e: React.PointerEvent<HTMLCanvasElement>) => {
    interactions.onPointerMove(e.nativeEvent);
  };
  const onPointerDownCanvas = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return; // right click reserved
    canvasRef.current?.setPointerCapture(e.pointerId);
    interactions.onPointerDown(e.nativeEvent);
  };
  const onPointerUpCanvas = (e: React.PointerEvent<HTMLCanvasElement>) => {
    interactions.onPointerUp(e.nativeEvent);
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    interactions.onWheel(e.nativeEvent);
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { panX: px, panY: py, zoom: zm, order: ord, objects: objs } = useBoardStore.getState();
    const wx = (sx - px) / zm;
    const wy = (sy - py) / zm;

    for (let i = ord.length - 1; i >= 0; i--) {
      const obj = objs[ord[i]];
      if (!obj) continue;
      if (obj.type === "text" || obj.type === "sticky") {
        if (hitTest(obj, { x: wx, y: wy })) {
          textEditor.openEditorFor(obj);
          return;
        }
      }
    }
  };

  const presenceCount = Math.max(1, Object.keys(presence).length);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-ink-50 select-none">
      <div ref={containerRef} className="absolute inset-0">
        <canvas
          ref={canvasRef}
          className={cursorClass}
          onPointerDown={onPointerDownCanvas}
          onPointerMove={onPointerMoveCanvas}
          onPointerUp={onPointerUpCanvas}
          onPointerCancel={onPointerUpCanvas}
          onWheel={onWheel}
          onDoubleClick={onDoubleClick}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Whiteboard canvas"
          role="application"
        />
        <RemoteCursors containerRef={containerRef} />
        <SelectionOverlay />
        {textEditor.element}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-3">
        <div className="pointer-events-auto w-full max-w-6xl">
          <TopBar webrtc={webrtc} />
        </div>
      </div>

      <CallPanel webrtc={webrtc} />

      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center">
        <Toolbar />
      </div>

      <div className="pointer-events-none absolute bottom-4 left-4 z-20 hidden flex-col gap-1 text-[11px] text-ink-500 md:flex">
        <span className="rounded-md bg-white/80 px-2 py-0.5 shadow-soft">
          {presenceCount} online · Hold <kbd className="font-mono">Space</kbd> to pan · Scroll to zoom
        </span>
        {followingUserId && presence[followingUserId] && (
          <button
            type="button"
            className="pointer-events-auto inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium text-white shadow-soft transition-all hover:opacity-90"
            style={{ backgroundColor: presence[followingUserId].color }}
            onClick={() => useBoardStore.getState().setFollowingUser(null)}
            aria-label={`Stop following ${presence[followingUserId].name}`}
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white/90" />
            Following {presence[followingUserId].name} · Esc to stop
          </button>
        )}
      </div>
    </div>
  );
}

function useCursor(): string {
  const tool = useBoardStore((s) => s.toolState.tool);
  switch (tool) {
    case "select":
      return "cursor-default";
    case "pencil":
    case "highlighter":
      return "cursor-crosshair";
    case "eraser":
      return "cursor-cell";
    case "text":
    case "sticky":
      return "cursor-text";
    default:
      return "cursor-crosshair";
  }
}
