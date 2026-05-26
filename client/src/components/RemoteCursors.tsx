import { useMemo } from "react";
import { useBoardStore } from "../store/boardStore";

interface Props {
  containerRef: React.RefObject<HTMLDivElement>;
}

export default function RemoteCursors({ containerRef }: Props) {
  const presence = useBoardStore((s) => s.presence);
  const me = useBoardStore((s) => s.me);
  const panX = useBoardStore((s) => s.panX);
  const panY = useBoardStore((s) => s.panY);
  const zoom = useBoardStore((s) => s.zoom);

  const others = useMemo(
    () => Object.values(presence).filter((u) => u.id !== me?.id && u.cursor),
    [presence, me?.id]
  );

  if (!containerRef.current) return null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {others.map((u) => {
        if (!u.cursor) return null;
        const screenX = u.cursor.x * zoom + panX;
        const screenY = u.cursor.y * zoom + panY;
        return (
          <div
            key={u.id}
            className="absolute"
            style={{
              transform: `translate3d(${screenX}px, ${screenY}px, 0)`,
              transition: "transform 60ms linear",
              willChange: "transform",
            }}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 22 22"
              fill="none"
              style={{ color: u.color }}
            >
              <path
                d="M3 2 L19 10 L11 12 L9 19 Z"
                fill="currentColor"
                stroke="white"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            </svg>
            <div
              className="ml-3 -mt-1 inline-flex max-w-[160px] truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium text-white shadow"
              style={{ backgroundColor: u.color }}
            >
              {u.name}
            </div>
          </div>
        );
      })}
    </div>
  );
}
