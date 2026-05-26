import { useCallback, useEffect, useMemo, useRef } from "react";
import { nanoid } from "nanoid";
import { createObject, useBoardStore } from "../store/boardStore";
import { getSocket } from "../lib/socket";
import { hitTest, intersects, objectBounds, unionBounds } from "../lib/geometry";
import { throttle } from "../lib/timing";
import type {
  BoardObject,
  PathObject,
  Point,
  StickyObject,
  TextObject,
} from "../types/board";
import {
  HANDLE_HIT_RADIUS,
  ROTATION_HANDLE_DISTANCE,
  type HandleId,
} from "./selectionHandles";

type GestureMode =
  | { kind: "idle" }
  | { kind: "pan"; lastClient: Point }
  | { kind: "drag"; startWorld: Point; originals: Record<string, BoardObject> }
  | {
      kind: "resize";
      handle: HandleId;
      startWorld: Point;
      originals: Record<string, BoardObject>;
      pivot: Point;
      initialBounds: { minX: number; minY: number; maxX: number; maxY: number };
    }
  | {
      kind: "rotate";
      startWorld: Point;
      originals: Record<string, BoardObject>;
      center: Point;
      initialAngle: number;
    }
  | { kind: "draw-path"; objectId: string; basePoint: Point }
  | { kind: "draw-shape"; objectId: string; startWorld: Point }
  | { kind: "marquee"; startWorld: Point; currentWorld: Point }
  | { kind: "erase" };

interface InteractionsApi {
  onPointerDown: (ev: PointerEvent) => void;
  onPointerMove: (ev: PointerEvent) => void;
  onPointerUp: (ev: PointerEvent) => void;
  onWheel: (ev: WheelEvent) => void;
  /** Programmatic helpers exposed to keyboard handlers etc. */
  duplicateSelection: () => void;
  deleteSelection: () => void;
  /** Local marquee rect in world coords for SelectionOverlay to draw. */
  marqueeRef: React.MutableRefObject<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  } | null>;
}

const DRAW_EMIT_INTERVAL_MS = 30;

export function useCanvasInteractions(
  canvasRef: React.RefObject<HTMLCanvasElement>
): InteractionsApi {
  const modeRef = useRef<GestureMode>({ kind: "idle" });
  const spaceRef = useRef(false);
  const beforeSnapshotRef = useRef<Record<string, BoardObject | null>>({});
  const marqueeRef = useRef<{ minX: number; minY: number; maxX: number; maxY: number } | null>(
    null
  );

  // Track Space-to-pan.
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceRef.current = true;
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceRef.current = false;
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, []);

  /** Throttled draw-update emitter. */
  const emitDrawUpdate = useMemo(
    () =>
      throttle((obj: BoardObject) => {
        const socket = getSocket();
        if (socket.connected) socket.emit("draw-update", obj);
      }, DRAW_EMIT_INTERVAL_MS),
    []
  );

  const screenToWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const { panX, panY, zoom } = useBoardStore.getState();
      return { x: (sx - panX) / zoom, y: (sy - panY) / zoom };
    },
    [canvasRef]
  );

  const screenPoint = useCallback(
    (clientX: number, clientY: number): Point => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    },
    [canvasRef]
  );

  const captureBefore = useCallback(
    (ids: string[]) => {
      const objs = useBoardStore.getState().objects;
      const snap: Record<string, BoardObject | null> = {};
      for (const id of ids) snap[id] = objs[id] ? { ...(objs[id] as BoardObject) } : null;
      beforeSnapshotRef.current = snap;
    },
    []
  );

  const finalizeGesture = useCallback(() => {
    const before = beforeSnapshotRef.current;
    if (!Object.keys(before).length) return;
    const objs = useBoardStore.getState().objects;
    const after: Record<string, BoardObject | null> = {};
    for (const id of Object.keys(before)) {
      after[id] = objs[id] ? { ...(objs[id] as BoardObject) } : null;
    }
    useBoardStore.getState().endGesture(before, after);
    beforeSnapshotRef.current = {};

    const socket = getSocket();
    for (const id of Object.keys(after)) {
      const next = after[id];
      if (!next) {
        socket.emit("object-delete", { ids: [id] });
      } else {
        socket.emit("object-update", next);
      }
    }
  }, []);

  /** Hit-test handles in screen space. */
  const hitTestHandle = useCallback(
    (clientX: number, clientY: number): HandleId | null => {
      const { selection, objects, panX, panY, zoom } = useBoardStore.getState();
      if (!selection.length) return null;
      const selObjs = selection.map((id) => objects[id]).filter((o): o is BoardObject => Boolean(o));
      const b = unionBounds(selObjs);
      if (!b) return null;
      const sp = screenPoint(clientX, clientY);

      const cornersWorld: Array<{ id: HandleId; p: Point }> = [
        { id: "nw", p: { x: b.minX, y: b.minY } },
        { id: "n", p: { x: (b.minX + b.maxX) / 2, y: b.minY } },
        { id: "ne", p: { x: b.maxX, y: b.minY } },
        { id: "w", p: { x: b.minX, y: (b.minY + b.maxY) / 2 } },
        { id: "e", p: { x: b.maxX, y: (b.minY + b.maxY) / 2 } },
        { id: "sw", p: { x: b.minX, y: b.maxY } },
        { id: "s", p: { x: (b.minX + b.maxX) / 2, y: b.maxY } },
        { id: "se", p: { x: b.maxX, y: b.maxY } },
      ];
      for (const c of cornersWorld) {
        const sx = c.p.x * zoom + panX;
        const sy = c.p.y * zoom + panY;
        if (Math.hypot(sx - sp.x, sy - sp.y) <= HANDLE_HIT_RADIUS) return c.id;
      }
      // Rotation handle
      const cx = (b.minX + b.maxX) / 2;
      const cy = b.minY;
      const sx = cx * zoom + panX;
      const sy = cy * zoom + panY - ROTATION_HANDLE_DISTANCE;
      if (Math.hypot(sx - sp.x, sy - sp.y) <= HANDLE_HIT_RADIUS) return "rotate";
      return null;
    },
    [screenPoint]
  );

  const eraseAt = useCallback((world: Point) => {
    const { order, objects } = useBoardStore.getState();
    const removeIds: string[] = [];
    for (let i = order.length - 1; i >= 0; i--) {
      const obj = objects[order[i]];
      if (!obj) continue;
      if (hitTest(obj, world)) {
        removeIds.push(obj.id);
        break; // Only erase top-most per move tick.
      }
    }
    if (removeIds.length) {
      const removed = useBoardStore.getState().applyLocalDelete(removeIds, true);
      const socket = getSocket();
      if (removed.length)
        socket.emit("object-delete", { ids: removed.map((r) => r.id) });
    }
  }, []);

  const findTopHit = useCallback((world: Point): BoardObject | null => {
    const { order, objects } = useBoardStore.getState();
    for (let i = order.length - 1; i >= 0; i--) {
      const obj = objects[order[i]];
      if (!obj) continue;
      if (hitTest(obj, world)) return obj;
    }
    return null;
  }, []);

  const startDraw = useCallback(
    (world: Point): void => {
      const { toolState, me } = useBoardStore.getState();
      if (!me) return;
      const tool = toolState.tool;
      if (tool === "pencil" || tool === "highlighter") {
        const obj = createObject({
          type: tool,
          createdBy: me.id,
          stroke: tool === "highlighter" ? toolState.stroke : toolState.stroke,
          fill: "transparent",
          strokeWidth: tool === "highlighter" ? Math.max(8, toolState.strokeWidth * 4) : toolState.strokeWidth,
          opacity: tool === "highlighter" ? toolState.highlighterOpacity : 1,
          x: world.x,
          y: world.y,
          width: 0,
          height: 0,
          points: [{ x: 0, y: 0 }],
        }) as PathObject;
        useBoardStore.getState().applyLocalUpsert(obj, true);
        getSocket().emit("draw-start", obj);
        modeRef.current = { kind: "draw-path", objectId: obj.id, basePoint: world };
        return;
      }
      if (
        tool === "rectangle" ||
        tool === "ellipse" ||
        tool === "line" ||
        tool === "arrow"
      ) {
        const obj = createObject({
          type: tool,
          createdBy: me.id,
          stroke: toolState.stroke,
          fill: toolState.fill,
          strokeWidth: toolState.strokeWidth,
          opacity: 1,
          x: world.x,
          y: world.y,
          width: 0,
          height: 0,
        });
        useBoardStore.getState().applyLocalUpsert(obj, true);
        getSocket().emit("draw-start", obj);
        modeRef.current = { kind: "draw-shape", objectId: obj.id, startWorld: world };
        return;
      }
      if (tool === "text") {
        const obj = createObject({
          type: "text",
          createdBy: me.id,
          stroke: toolState.stroke,
          fill: "transparent",
          strokeWidth: 0,
          opacity: 1,
          x: world.x,
          y: world.y,
          width: 240,
          height: toolState.fontSize * 1.4,
          fontSize: toolState.fontSize,
          text: "",
        }) as TextObject;
        useBoardStore.getState().applyLocalUpsert(obj, true);
        getSocket().emit("draw-end", obj);
        useBoardStore.getState().setSelection([obj.id]);
        useBoardStore.getState().setTool({ tool: "select" });
        // Open inline editor via custom event so the parent component can react.
        window.dispatchEvent(
          new CustomEvent("freeflow:edit-text", { detail: { id: obj.id } })
        );
        modeRef.current = { kind: "idle" };
        return;
      }
      if (tool === "sticky") {
        const obj = createObject({
          type: "sticky",
          createdBy: me.id,
          stroke: "#1f2937",
          fill: "#fef08a",
          strokeWidth: 0,
          opacity: 1,
          x: world.x,
          y: world.y,
          width: 180,
          height: 180,
          fontSize: 16,
          text: "",
        }) as StickyObject;
        useBoardStore.getState().applyLocalUpsert(obj, true);
        getSocket().emit("draw-end", obj);
        useBoardStore.getState().setSelection([obj.id]);
        useBoardStore.getState().setTool({ tool: "select" });
        window.dispatchEvent(
          new CustomEvent("freeflow:edit-text", { detail: { id: obj.id } })
        );
        modeRef.current = { kind: "idle" };
        return;
      }
    },
    []
  );

  const onPointerDown = useCallback(
    (ev: PointerEvent) => {
      ev.preventDefault();
      const isMiddleMouse = ev.button === 1;
      const isLeft = ev.button === 0;
      const space = spaceRef.current;
      const tool = useBoardStore.getState().toolState.tool;
      const world = screenToWorld(ev.clientX, ev.clientY);

      // Pan via space, middle-click, or alt+drag.
      if (isMiddleMouse || (isLeft && (space || ev.altKey))) {
        modeRef.current = {
          kind: "pan",
          lastClient: { x: ev.clientX, y: ev.clientY },
        };
        return;
      }
      if (!isLeft) return;

      if (tool === "select") {
        // Resize / rotate handle?
        const handle = hitTestHandle(ev.clientX, ev.clientY);
        if (handle && handle !== "rotate") {
          const sel = useBoardStore.getState().selection;
          const objs = useBoardStore.getState().objects;
          const selObjs = sel
            .map((id) => objs[id])
            .filter((o): o is BoardObject => Boolean(o));
          const b = unionBounds(selObjs);
          if (!b) return;
          captureBefore(sel);
          const originals: Record<string, BoardObject> = {};
          for (const o of selObjs) originals[o.id] = { ...o };
          // Pivot is the opposite corner.
          const pivot = pivotForHandle(handle, b);
          modeRef.current = {
            kind: "resize",
            handle,
            startWorld: world,
            originals,
            pivot,
            initialBounds: b,
          };
          return;
        }
        if (handle === "rotate") {
          const sel = useBoardStore.getState().selection;
          const objs = useBoardStore.getState().objects;
          const selObjs = sel
            .map((id) => objs[id])
            .filter((o): o is BoardObject => Boolean(o));
          const b = unionBounds(selObjs);
          if (!b) return;
          captureBefore(sel);
          const originals: Record<string, BoardObject> = {};
          for (const o of selObjs) originals[o.id] = { ...o };
          const center = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
          modeRef.current = {
            kind: "rotate",
            startWorld: world,
            originals,
            center,
            initialAngle: Math.atan2(world.y - center.y, world.x - center.x),
          };
          return;
        }

        // Click on object?
        const hit = findTopHit(world);
        if (hit) {
          let nextSelection = useBoardStore.getState().selection;
          if (ev.shiftKey) {
            nextSelection = nextSelection.includes(hit.id)
              ? nextSelection.filter((id) => id !== hit.id)
              : [...nextSelection, hit.id];
          } else if (!nextSelection.includes(hit.id)) {
            nextSelection = [hit.id];
          }
          useBoardStore.getState().setSelection(nextSelection);
          captureBefore(nextSelection);
          const objs = useBoardStore.getState().objects;
          const originals: Record<string, BoardObject> = {};
          for (const id of nextSelection) {
            const o = objs[id];
            if (o) originals[id] = { ...o };
          }
          modeRef.current = { kind: "drag", startWorld: world, originals };
          return;
        }
        // Empty area — start marquee.
        useBoardStore.getState().setSelection([]);
        modeRef.current = {
          kind: "marquee",
          startWorld: world,
          currentWorld: world,
        };
        marqueeRef.current = { minX: world.x, minY: world.y, maxX: world.x, maxY: world.y };
        return;
      }

      if (tool === "eraser") {
        modeRef.current = { kind: "erase" };
        eraseAt(world);
        return;
      }

      startDraw(world);
    },
    [captureBefore, eraseAt, findTopHit, hitTestHandle, screenToWorld, startDraw]
  );

  const onPointerMove = useCallback(
    (ev: PointerEvent) => {
      const mode = modeRef.current;
      if (mode.kind === "idle") return;
      const world = screenToWorld(ev.clientX, ev.clientY);

      if (mode.kind === "pan") {
        const dx = ev.clientX - mode.lastClient.x;
        const dy = ev.clientY - mode.lastClient.y;
        const { panX, panY } = useBoardStore.getState();
        useBoardStore.getState().setCamera({ panX: panX + dx, panY: panY + dy });
        mode.lastClient = { x: ev.clientX, y: ev.clientY };
        return;
      }

      if (mode.kind === "draw-path") {
        const obj = useBoardStore.getState().objects[mode.objectId] as PathObject | undefined;
        if (!obj) return;
        const lastPoint = obj.points[obj.points.length - 1];
        const localX = world.x - obj.x;
        const localY = world.y - obj.y;
        if (
          lastPoint &&
          Math.hypot(localX - lastPoint.x, localY - lastPoint.y) < 0.5
        ) {
          return;
        }
        const next: PathObject = {
          ...obj,
          points: [...obj.points, { x: localX, y: localY }],
          version: obj.version + 1,
          updatedAt: Date.now(),
        };
        useBoardStore.getState().applyLocalUpsert(next, false);
        emitDrawUpdate(next);
        return;
      }

      if (mode.kind === "draw-shape") {
        const obj = useBoardStore.getState().objects[mode.objectId];
        if (!obj) return;
        const startW = mode.startWorld;
        let newWidth = world.x - startW.x;
        let newHeight = world.y - startW.y;
        if (ev.shiftKey && (obj.type === "rectangle" || obj.type === "ellipse")) {
          const m = Math.max(Math.abs(newWidth), Math.abs(newHeight));
          newWidth = Math.sign(newWidth || 1) * m;
          newHeight = Math.sign(newHeight || 1) * m;
        }
        const next: BoardObject = {
          ...obj,
          width: newWidth,
          height: newHeight,
          version: obj.version + 1,
          updatedAt: Date.now(),
        };
        useBoardStore.getState().applyLocalUpsert(next, false);
        emitDrawUpdate(next);
        return;
      }

      if (mode.kind === "drag") {
        const dx = world.x - mode.startWorld.x;
        const dy = world.y - mode.startWorld.y;
        for (const id of Object.keys(mode.originals)) {
          const orig = mode.originals[id];
          const next: BoardObject = {
            ...orig,
            x: orig.x + dx,
            y: orig.y + dy,
            version: orig.version + 1,
            updatedAt: Date.now(),
          };
          useBoardStore.getState().applyLocalUpsert(next, false);
          emitDrawUpdate(next);
        }
        return;
      }

      if (mode.kind === "resize") {
        const b = mode.initialBounds;
        const w0 = b.maxX - b.minX || 1;
        const h0 = b.maxY - b.minY || 1;
        const handle = mode.handle;
        const fixed = mode.pivot;
        let newMinX = b.minX;
        let newMinY = b.minY;
        let newMaxX = b.maxX;
        let newMaxY = b.maxY;
        if (handle.includes("e")) newMaxX = world.x;
        if (handle.includes("w")) newMinX = world.x;
        if (handle.includes("s")) newMaxY = world.y;
        if (handle.includes("n")) newMinY = world.y;
        // Prevent collapsed bounds.
        if (newMaxX - newMinX < 1) newMaxX = newMinX + 1;
        if (newMaxY - newMinY < 1) newMaxY = newMinY + 1;
        const sx = (newMaxX - newMinX) / w0;
        const sy = (newMaxY - newMinY) / h0;
        for (const id of Object.keys(mode.originals)) {
          const orig = mode.originals[id];
          const next = scaleObjectAround(orig, fixed, sx, sy);
          useBoardStore.getState().applyLocalUpsert(next, false);
          emitDrawUpdate(next);
        }
        return;
      }

      if (mode.kind === "rotate") {
        const angle = Math.atan2(world.y - mode.center.y, world.x - mode.center.x);
        let delta = angle - mode.initialAngle;
        if (ev.shiftKey) {
          // 15° snap.
          const step = Math.PI / 12;
          delta = Math.round(delta / step) * step;
        }
        for (const id of Object.keys(mode.originals)) {
          const orig = mode.originals[id];
          const next: BoardObject = {
            ...orig,
            rotation: orig.rotation + delta,
            version: orig.version + 1,
            updatedAt: Date.now(),
          };
          useBoardStore.getState().applyLocalUpsert(next, false);
          emitDrawUpdate(next);
        }
        return;
      }

      if (mode.kind === "marquee") {
        mode.currentWorld = world;
        marqueeRef.current = {
          minX: Math.min(mode.startWorld.x, world.x),
          minY: Math.min(mode.startWorld.y, world.y),
          maxX: Math.max(mode.startWorld.x, world.x),
          maxY: Math.max(mode.startWorld.y, world.y),
        };
        // Update selection live.
        const m = marqueeRef.current;
        const { order, objects } = useBoardStore.getState();
        const matching: string[] = [];
        for (const id of order) {
          const obj = objects[id];
          if (!obj) continue;
          if (intersects(objectBounds(obj), m)) matching.push(id);
        }
        useBoardStore.getState().setSelection(matching);
        return;
      }

      if (mode.kind === "erase") {
        eraseAt(world);
        return;
      }
    },
    [emitDrawUpdate, eraseAt, screenToWorld]
  );

  const onPointerUp = useCallback(
    (_ev: PointerEvent) => {
      const mode = modeRef.current;

      if (mode.kind === "draw-path" || mode.kind === "draw-shape") {
        emitDrawUpdate.flush();
        const obj = useBoardStore.getState().objects[mode.kind === "draw-path" ? mode.objectId : mode.objectId];
        if (obj) {
          // Drop zero-area shapes (accidental clicks).
          if (mode.kind === "draw-shape" && Math.abs(obj.width) < 1 && Math.abs(obj.height) < 1) {
            useBoardStore.getState().applyLocalDelete([obj.id], false);
            getSocket().emit("object-delete", { ids: [obj.id] });
          } else {
            getSocket().emit("draw-end", obj);
          }
        }
      } else if (mode.kind === "drag" || mode.kind === "resize" || mode.kind === "rotate") {
        emitDrawUpdate.flush();
        finalizeGesture();
      }

      modeRef.current = { kind: "idle" };
      marqueeRef.current = null;
    },
    [emitDrawUpdate, finalizeGesture]
  );

  const onWheel = useCallback(
    (ev: WheelEvent) => {
      ev.preventDefault();
      const { panX, panY, zoom } = useBoardStore.getState();
      if (ev.ctrlKey || ev.metaKey) {
        // Zoom around cursor.
        const sp = screenPoint(ev.clientX, ev.clientY);
        const factor = Math.exp(-ev.deltaY * 0.0015);
        const newZoom = Math.max(0.1, Math.min(4, zoom * factor));
        const wx = (sp.x - panX) / zoom;
        const wy = (sp.y - panY) / zoom;
        const newPanX = sp.x - wx * newZoom;
        const newPanY = sp.y - wy * newZoom;
        useBoardStore.getState().setCamera({
          zoom: newZoom,
          panX: newPanX,
          panY: newPanY,
        });
      } else {
        useBoardStore.getState().setCamera({
          panX: panX - ev.deltaX,
          panY: panY - ev.deltaY,
        });
      }
    },
    [screenPoint]
  );

  const duplicateSelection = useCallback(() => {
    const { selection, objects, me } = useBoardStore.getState();
    if (!selection.length || !me) return;
    const offset = 20;
    const newIds: string[] = [];
    const socket = getSocket();
    for (const id of selection) {
      const obj = objects[id];
      if (!obj) continue;
      const clone: BoardObject = {
        ...obj,
        id: nanoid(12),
        x: obj.x + offset,
        y: obj.y + offset,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        version: 1,
        createdBy: me.id,
      } as BoardObject;
      useBoardStore.getState().applyLocalUpsert(clone, true);
      socket.emit("object-update", clone);
      newIds.push(clone.id);
    }
    useBoardStore.getState().setSelection(newIds);
  }, []);

  const deleteSelection = useCallback(() => {
    const { selection } = useBoardStore.getState();
    if (!selection.length) return;
    const removed = useBoardStore.getState().applyLocalDelete(selection, true);
    if (removed.length) {
      getSocket().emit("object-delete", { ids: removed.map((r) => r.id) });
    }
  }, []);

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onWheel,
    duplicateSelection,
    deleteSelection,
    marqueeRef,
  };
}

function pivotForHandle(
  handle: HandleId,
  b: { minX: number; minY: number; maxX: number; maxY: number }
): Point {
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  switch (handle) {
    case "nw":
      return { x: b.maxX, y: b.maxY };
    case "n":
      return { x: cx, y: b.maxY };
    case "ne":
      return { x: b.minX, y: b.maxY };
    case "w":
      return { x: b.maxX, y: cy };
    case "e":
      return { x: b.minX, y: cy };
    case "sw":
      return { x: b.maxX, y: b.minY };
    case "s":
      return { x: cx, y: b.minY };
    case "se":
      return { x: b.minX, y: b.minY };
    default:
      return { x: cx, y: cy };
  }
}

function scaleObjectAround(
  obj: BoardObject,
  pivot: Point,
  sx: number,
  sy: number
): BoardObject {
  const next = { ...obj, version: obj.version + 1, updatedAt: Date.now() } as BoardObject;
  const safeSx = Number.isFinite(sx) && sx !== 0 ? sx : 1;
  const safeSy = Number.isFinite(sy) && sy !== 0 ? sy : 1;
  next.x = pivot.x + (obj.x - pivot.x) * safeSx;
  next.y = pivot.y + (obj.y - pivot.y) * safeSy;
  if (obj.type === "pencil" || obj.type === "highlighter") {
    const path = obj as PathObject;
    (next as PathObject).points = path.points.map((p) => ({
      x: p.x * safeSx,
      y: p.y * safeSy,
    }));
    next.width = obj.width * safeSx;
    next.height = obj.height * safeSy;
  } else {
    next.width = obj.width * safeSx;
    next.height = obj.height * safeSy;
  }
  return next;
}
