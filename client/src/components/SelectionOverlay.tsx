import { useMemo } from "react";
import { useBoardStore } from "../store/boardStore";
import { unionBounds } from "../lib/geometry";
import {
  HANDLE_OFFSETS,
  ROTATION_HANDLE_DISTANCE,
  type HandleId,
} from "../hooks/selectionHandles";
import type { BoardObject } from "../types/board";

const VISUAL_HANDLE_SIZE = 10;

/**
 * Renders the selection bounding box, resize handles, rotation handle, and
 * remote selections as colored outlines.
 */
export default function SelectionOverlay() {
  const objects = useBoardStore((s) => s.objects);
  const selection = useBoardStore((s) => s.selection);
  const presence = useBoardStore((s) => s.presence);
  const me = useBoardStore((s) => s.me);
  const panX = useBoardStore((s) => s.panX);
  const panY = useBoardStore((s) => s.panY);
  const zoom = useBoardStore((s) => s.zoom);

  const selObjs = useMemo(
    () => selection.map((id) => objects[id]).filter((o): o is BoardObject => Boolean(o)),
    [selection, objects]
  );
  const bounds = useMemo(() => unionBounds(selObjs), [selObjs]);

  const remoteSelections = useMemo(() => {
    const result: { user: (typeof presence)[string]; bounds: { minX: number; minY: number; maxX: number; maxY: number } }[] = [];
    for (const u of Object.values(presence)) {
      if (u.id === me?.id) continue;
      if (!u.selection || !u.selection.length) continue;
      const list = u.selection.map((id) => objects[id]).filter((o): o is BoardObject => Boolean(o));
      const b = unionBounds(list);
      if (b) result.push({ user: u, bounds: b });
    }
    return result;
  }, [presence, objects, me?.id]);

  const toScreen = (x: number, y: number) => ({
    x: x * zoom + panX,
    y: y * zoom + panY,
  });

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {remoteSelections.map(({ user, bounds: b }) => {
        const a = toScreen(b.minX, b.minY);
        const c = toScreen(b.maxX, b.maxY);
        return (
          <div
            key={user.id}
            className="absolute rounded-md"
            style={{
              left: a.x,
              top: a.y,
              width: c.x - a.x,
              height: c.y - a.y,
              border: `1.5px dashed ${user.color}`,
              boxShadow: `0 0 0 1px ${user.color}33 inset`,
            }}
          >
            <span
              className="absolute -top-5 left-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
              style={{ backgroundColor: user.color }}
            >
              {user.name}
            </span>
          </div>
        );
      })}

      {bounds && (
        <>
          <div
            className="absolute rounded-md"
            style={{
              left: toScreen(bounds.minX, bounds.minY).x - 1,
              top: toScreen(bounds.minX, bounds.minY).y - 1,
              width:
                toScreen(bounds.maxX, bounds.maxY).x -
                toScreen(bounds.minX, bounds.minY).x +
                2,
              height:
                toScreen(bounds.maxX, bounds.maxY).y -
                toScreen(bounds.minX, bounds.minY).y +
                2,
              border: "1.5px solid #4f46e5",
              boxShadow: "0 0 0 2px rgba(99,102,241,0.15)",
            }}
          />
          {(Object.keys(HANDLE_OFFSETS) as HandleId[]).map((id) => {
            const off = HANDLE_OFFSETS[id];
            const wx = bounds.minX + (bounds.maxX - bounds.minX) * off.fx;
            const wy = bounds.minY + (bounds.maxY - bounds.minY) * off.fy;
            const sp = toScreen(wx, wy);
            const isRotate = id === "rotate";
            const top = isRotate ? sp.y - ROTATION_HANDLE_DISTANCE : sp.y;
            return (
              <div
                key={id}
                className="absolute rounded-full border-2 border-indigo-600 bg-white"
                style={{
                  left: sp.x - VISUAL_HANDLE_SIZE / 2,
                  top: top - VISUAL_HANDLE_SIZE / 2,
                  width: VISUAL_HANDLE_SIZE,
                  height: VISUAL_HANDLE_SIZE,
                  boxShadow: "0 1px 4px rgba(15,23,42,0.18)",
                  cursor: cursorForHandle(id),
                }}
              />
            );
          })}
          {/* Rotation arm */}
          <div
            className="absolute"
            style={{
              left: toScreen((bounds.minX + bounds.maxX) / 2, bounds.minY).x - 0.5,
              top: toScreen(0, bounds.minY).y - ROTATION_HANDLE_DISTANCE,
              width: 1,
              height: ROTATION_HANDLE_DISTANCE,
              backgroundColor: "rgba(99,102,241,0.6)",
            }}
          />
        </>
      )}
    </div>
  );
}

function cursorForHandle(id: HandleId): string {
  switch (id) {
    case "nw":
    case "se":
      return "nwse-resize";
    case "ne":
    case "sw":
      return "nesw-resize";
    case "n":
    case "s":
      return "ns-resize";
    case "e":
    case "w":
      return "ew-resize";
    case "rotate":
      return "grab";
  }
}
