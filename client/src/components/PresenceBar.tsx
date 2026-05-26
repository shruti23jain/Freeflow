import { useMemo } from "react";
import clsx from "clsx";
import { useBoardStore } from "../store/boardStore";
import Tooltip from "./Tooltip";

const MAX_VISIBLE = 5;

export default function PresenceBar() {
  const me = useBoardStore((s) => s.me);
  const presence = useBoardStore((s) => s.presence);
  const followingUserId = useBoardStore((s) => s.followingUserId);
  const setFollowingUser = useBoardStore((s) => s.setFollowingUser);

  const others = useMemo(
    () => Object.values(presence).filter((u) => u.id !== me?.id),
    [presence, me?.id]
  );

  const visible = others.slice(0, MAX_VISIBLE);
  const overflow = others.length - visible.length;

  const onAvatarClick = (userId: string) => {
    setFollowingUser(followingUserId === userId ? null : userId);
  };

  return (
    <div className="flex items-center -space-x-2">
      {me && (
        <Tooltip label={`${me.name} (you)`} side="bottom">
          <span
            className="grid h-9 w-9 cursor-default place-items-center rounded-full border-2 border-white text-xs font-semibold text-white shadow-soft"
            style={{ backgroundColor: me.color }}
            aria-label={`${me.name} (you)`}
          >
            {me.avatar}
          </span>
        </Tooltip>
      )}
      {visible.map((u) => {
        const followed = followingUserId === u.id;
        return (
          <Tooltip
            key={u.id}
            label={followed ? `Following ${u.name} — click to stop` : `Follow ${u.name}`}
            side="bottom"
          >
            <button
              type="button"
              className={clsx(
                "grid h-9 w-9 place-items-center rounded-full border-2 text-xs font-semibold text-white shadow-soft transition-all hover:scale-110",
                followed ? "border-indigo-500 ring-2 ring-indigo-400" : "border-white"
              )}
              style={{ backgroundColor: u.color }}
              onClick={() => onAvatarClick(u.id)}
              aria-label={
                followed ? `Stop following ${u.name}` : `Follow ${u.name}`
              }
              aria-pressed={followed}
            >
              {u.avatar}
            </button>
          </Tooltip>
        );
      })}
      {overflow > 0 && (
        <div
          className="grid h-9 w-9 place-items-center rounded-full border-2 border-white bg-ink-200 text-xs font-semibold text-ink-700 shadow-soft"
          aria-label={`${overflow} more collaborators`}
        >
          +{overflow}
        </div>
      )}
    </div>
  );
}
