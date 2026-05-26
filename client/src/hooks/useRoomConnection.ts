import { useEffect, useRef, useState } from "react";
import { getSocket } from "../lib/socket";
import { useBoardStore } from "../store/boardStore";
import type { BoardObject, BoardSnapshot, PresenceUser } from "../types/board";
import type { Identity } from "../lib/auth";
import { colorFromSeed } from "../lib/colors";

export type ConnectionStatus = "idle" | "connecting" | "ready" | "error";

interface JoinResponse {
  ok: boolean;
  user?: PresenceUser;
  snapshot?: BoardSnapshot;
  presence?: PresenceUser[];
  error?: string;
}

/**
 * Connects to the realtime server, joins the given room, hydrates the store,
 * and wires up event listeners. Cleans up on unmount.
 */
export function useRoomConnection(roomId: string | null, identity: Identity) {
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const setRoom = useBoardStore((s) => s.setRoom);
  const loadSnapshot = useBoardStore((s) => s.loadSnapshot);
  const setPresence = useBoardStore((s) => s.setPresence);
  const upsertPresence = useBoardStore((s) => s.upsertPresence);
  const removePresence = useBoardStore((s) => s.removePresence);
  const setRemoteCursor = useBoardStore((s) => s.setRemoteCursor);
  const setRemoteSelection = useBoardStore((s) => s.setRemoteSelection);
  const applyRemoteUpsert = useBoardStore((s) => s.applyRemoteUpsert);
  const applyRemoteDelete = useBoardStore((s) => s.applyRemoteDelete);
  const resetBoard = useBoardStore((s) => s.resetBoard);

  const joinedRef = useRef(false);

  useEffect(() => {
    if (!roomId) return;
    setStatus("connecting");
    setError(null);
    resetBoard();

    const socket = getSocket();
    let cancelled = false;

    const onConnect = () => {
      if (cancelled) return;
      socket.emit(
        "join-room",
        {
          roomId,
          name: identity.name,
          color: colorFromSeed(identity.localId),
          avatar: identity.avatar,
        },
        (resp: JoinResponse) => {
          if (cancelled) return;
          if (!resp?.ok || !resp.user || !resp.snapshot) {
            setStatus("error");
            setError(resp?.error ?? "Couldn't join the room.");
            return;
          }
          joinedRef.current = true;
          setRoom(roomId, resp.user);
          loadSnapshot(resp.snapshot);
          setPresence(resp.presence ?? []);
          setStatus("ready");
        }
      );
    };

    const onConnectError = () => {
      if (cancelled) return;
      setStatus("error");
      setError("Couldn't connect to the server.");
    };

    socket.on("connect", onConnect);
    socket.on("connect_error", onConnectError);

    socket.on("user-joined", (u: PresenceUser) => upsertPresence(u));
    socket.on("user-left", (p: { userId: string }) => removePresence(p.userId));
    socket.on(
      "cursor-move",
      (p: { userId: string; cursor: PresenceUser["cursor"] }) =>
        setRemoteCursor(p.userId, p.cursor)
    );
    socket.on(
      "selection-change",
      (p: { userId: string; ids: string[] }) =>
        setRemoteSelection(p.userId, p.ids)
    );
    const onUpsert = (obj: BoardObject) => applyRemoteUpsert(obj);
    socket.on("draw-start", onUpsert);
    socket.on("draw-update", onUpsert);
    socket.on("draw-end", onUpsert);
    socket.on("object-update", onUpsert);
    socket.on("object-delete", (p: { id: string }) => applyRemoteDelete(p.id));

    if (socket.connected) {
      onConnect();
    } else {
      socket.connect();
    }

    return () => {
      cancelled = true;
      socket.off("connect", onConnect);
      socket.off("connect_error", onConnectError);
      socket.off("user-joined");
      socket.off("user-left");
      socket.off("cursor-move");
      socket.off("selection-change");
      socket.off("draw-start", onUpsert);
      socket.off("draw-update", onUpsert);
      socket.off("draw-end", onUpsert);
      socket.off("object-update", onUpsert);
      socket.off("object-delete");
      if (joinedRef.current && socket.connected) {
        socket.emit("leave-room");
      }
      joinedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, identity.localId]);

  return { status, error };
}
