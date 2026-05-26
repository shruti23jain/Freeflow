import { create } from "zustand";
import { nanoid } from "nanoid";
import type {
  BoardObject,
  BoardSnapshot,
  PathObject,
  PresenceUser,
  ToolType,
} from "../types/board";

const MAX_HISTORY = 200;

export interface ToolState {
  tool: ToolType;
  stroke: string;
  fill: string;
  strokeWidth: number;
  fontSize: number;
  highlighterOpacity: number;
}

interface HistoryEntry {
  /** Inverse-transform pair for one user action. */
  apply: () => void;
  revert: () => void;
}

interface BoardState {
  roomId: string | null;
  me: PresenceUser | null;
  /** All known board objects, keyed by id. */
  objects: Record<string, BoardObject>;
  /** Z-order, smallest = back. */
  order: string[];
  /** Other users currently in the room, keyed by user id. */
  presence: Record<string, PresenceUser>;

  // Selection
  selection: string[];

  // Camera
  panX: number;
  panY: number;
  zoom: number;

  /** When set, the camera follows this user's cursor. Cleared on manual pan/zoom. */
  followingUserId: string | null;

  // Tools
  toolState: ToolState;

  // History
  past: HistoryEntry[];
  future: HistoryEntry[];

  // Setters
  setRoom: (roomId: string, me: PresenceUser) => void;
  loadSnapshot: (snap: BoardSnapshot) => void;
  setPresence: (users: PresenceUser[]) => void;
  upsertPresence: (user: PresenceUser) => void;
  removePresence: (userId: string) => void;
  setRemoteCursor: (userId: string, cursor: PresenceUser["cursor"]) => void;
  setRemoteSelection: (userId: string, ids: string[]) => void;

  setTool: (patch: Partial<ToolState>) => void;
  setSelection: (ids: string[]) => void;
  setCamera: (patch: { panX?: number; panY?: number; zoom?: number }) => void;
  setFollowingUser: (userId: string | null) => void;

  /**
   * Apply a local upsert. If `record` is true, the change is added to the
   * undo stack. Returns the persisted object.
   */
  applyLocalUpsert: (obj: BoardObject, record: boolean) => BoardObject;
  applyRemoteUpsert: (obj: BoardObject) => void;

  applyLocalDelete: (ids: string[], record: boolean) => BoardObject[];
  applyRemoteDelete: (id: string) => void;

  /**
   * Begin/end a multi-step user gesture (e.g. drag). Calls between begin/end
   * are coalesced into a single undo step.
   */
  beginGesture: () => void;
  endGesture: (
    snapshotBefore: Record<string, BoardObject | null>,
    snapshotAfter: Record<string, BoardObject | null>
  ) => void;

  pushHistory: (entry: HistoryEntry) => void;
  undo: () => HistoryEntry | null;
  redo: () => HistoryEntry | null;

  resetBoard: () => void;
}

export const useBoardStore = create<BoardState>((set, get) => ({
  roomId: null,
  me: null,
  objects: {},
  order: [],
  presence: {},
  selection: [],

  panX: 0,
  panY: 0,
  zoom: 1,
  followingUserId: null,

  toolState: {
    tool: "select",
    stroke: "#0f172a",
    fill: "transparent",
    strokeWidth: 2,
    fontSize: 18,
    highlighterOpacity: 0.35,
  },

  past: [],
  future: [],

  setRoom: (roomId, me) => set({ roomId, me }),

  loadSnapshot: (snap) => {
    const order = Object.values(snap.objects)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((o) => o.id);
    set({ objects: { ...snap.objects }, order, past: [], future: [] });
  },

  setPresence: (users) => {
    const map: Record<string, PresenceUser> = {};
    for (const u of users) map[u.id] = u;
    set({ presence: map });
  },

  upsertPresence: (user) =>
    set((s) => ({ presence: { ...s.presence, [user.id]: user } })),

  removePresence: (userId) =>
    set((s) => {
      const next = { ...s.presence };
      delete next[userId];
      return { presence: next };
    }),

  setRemoteCursor: (userId, cursor) =>
    set((s) => {
      const existing = s.presence[userId];
      if (!existing) return {};
      return { presence: { ...s.presence, [userId]: { ...existing, cursor } } };
    }),

  setRemoteSelection: (userId, ids) =>
    set((s) => {
      const existing = s.presence[userId];
      if (!existing) return {};
      return {
        presence: { ...s.presence, [userId]: { ...existing, selection: ids } },
      };
    }),

  setTool: (patch) => set((s) => ({ toolState: { ...s.toolState, ...patch } })),

  setSelection: (ids) => set({ selection: ids }),

  setCamera: (patch) => set(patch),

  setFollowingUser: (userId) => set({ followingUserId: userId }),

  applyLocalUpsert: (obj, record) => {
    const { objects, order, past } = get();
    const before = objects[obj.id] ?? null;
    const nextObjects = { ...objects, [obj.id]: obj };
    const nextOrder = order.includes(obj.id) ? order : [...order, obj.id];

    if (record) {
      const entry: HistoryEntry = {
        apply: () => {
          set((s) => {
            const objs = { ...s.objects, [obj.id]: obj };
            const ord = s.order.includes(obj.id) ? s.order : [...s.order, obj.id];
            return { objects: objs, order: ord };
          });
        },
        revert: () => {
          set((s) => {
            const objs = { ...s.objects };
            const ord = s.order.slice();
            if (before) {
              objs[obj.id] = before;
            } else {
              delete objs[obj.id];
              const idx = ord.indexOf(obj.id);
              if (idx >= 0) ord.splice(idx, 1);
            }
            return { objects: objs, order: ord };
          });
        },
      };
      const trimmed = past.length >= MAX_HISTORY ? past.slice(1) : past;
      set({ objects: nextObjects, order: nextOrder, past: [...trimmed, entry], future: [] });
    } else {
      set({ objects: nextObjects, order: nextOrder });
    }
    return obj;
  },

  applyRemoteUpsert: (obj) =>
    set((s) => {
      const existing = s.objects[obj.id];
      if (existing) {
        if (existing.version > obj.version) return {};
        if (existing.version === obj.version && existing.updatedAt > obj.updatedAt) {
          return {};
        }
      }
      const order = s.order.includes(obj.id) ? s.order : [...s.order, obj.id];
      return { objects: { ...s.objects, [obj.id]: obj }, order };
    }),

  applyLocalDelete: (ids, record) => {
    const { objects, order, past } = get();
    const removed: BoardObject[] = [];
    const nextObjects = { ...objects };
    const nextOrder = order.slice();
    for (const id of ids) {
      const obj = nextObjects[id];
      if (!obj) continue;
      removed.push(obj);
      delete nextObjects[id];
      const idx = nextOrder.indexOf(id);
      if (idx >= 0) nextOrder.splice(idx, 1);
    }
    if (!removed.length) return removed;
    if (record) {
      const entry: HistoryEntry = {
        apply: () => {
          set((s) => {
            const objs = { ...s.objects };
            const ord = s.order.slice();
            for (const r of removed) {
              delete objs[r.id];
              const idx = ord.indexOf(r.id);
              if (idx >= 0) ord.splice(idx, 1);
            }
            return { objects: objs, order: ord };
          });
        },
        revert: () => {
          set((s) => {
            const objs = { ...s.objects };
            const ord = s.order.slice();
            for (const r of removed) {
              objs[r.id] = r;
              if (!ord.includes(r.id)) ord.push(r.id);
            }
            return { objects: objs, order: ord };
          });
        },
      };
      const trimmed = past.length >= MAX_HISTORY ? past.slice(1) : past;
      set({
        objects: nextObjects,
        order: nextOrder,
        selection: [],
        past: [...trimmed, entry],
        future: [],
      });
    } else {
      set({ objects: nextObjects, order: nextOrder, selection: [] });
    }
    return removed;
  },

  applyRemoteDelete: (id) =>
    set((s) => {
      if (!s.objects[id]) return {};
      const objs = { ...s.objects };
      delete objs[id];
      const ord = s.order.slice();
      const idx = ord.indexOf(id);
      if (idx >= 0) ord.splice(idx, 1);
      return { objects: objs, order: ord, selection: s.selection.filter((sid) => sid !== id) };
    }),

  beginGesture: () => {
    /* placeholder for future hooks */
  },

  endGesture: (snapshotBefore, snapshotAfter) => {
    const ids = new Set([...Object.keys(snapshotBefore), ...Object.keys(snapshotAfter)]);
    if (!ids.size) return;
    const entry: HistoryEntry = {
      apply: () => {
        set((s) => {
          const objs = { ...s.objects };
          const ord = s.order.slice();
          for (const id of ids) {
            const after = snapshotAfter[id];
            if (after) {
              objs[id] = after;
              if (!ord.includes(id)) ord.push(id);
            } else {
              delete objs[id];
              const idx = ord.indexOf(id);
              if (idx >= 0) ord.splice(idx, 1);
            }
          }
          return { objects: objs, order: ord };
        });
      },
      revert: () => {
        set((s) => {
          const objs = { ...s.objects };
          const ord = s.order.slice();
          for (const id of ids) {
            const before = snapshotBefore[id];
            if (before) {
              objs[id] = before;
              if (!ord.includes(id)) ord.push(id);
            } else {
              delete objs[id];
              const idx = ord.indexOf(id);
              if (idx >= 0) ord.splice(idx, 1);
            }
          }
          return { objects: objs, order: ord };
        });
      },
    };
    const past = get().past;
    const trimmed = past.length >= MAX_HISTORY ? past.slice(1) : past;
    set({ past: [...trimmed, entry], future: [] });
  },

  pushHistory: (entry) => {
    const past = get().past;
    const trimmed = past.length >= MAX_HISTORY ? past.slice(1) : past;
    set({ past: [...trimmed, entry], future: [] });
  },

  undo: () => {
    const { past, future } = get();
    if (!past.length) return null;
    const entry = past[past.length - 1];
    entry.revert();
    set({ past: past.slice(0, -1), future: [...future, entry] });
    return entry;
  },

  redo: () => {
    const { past, future } = get();
    if (!future.length) return null;
    const entry = future[future.length - 1];
    entry.apply();
    set({ past: [...past, entry], future: future.slice(0, -1) });
    return entry;
  },

  resetBoard: () =>
    set({
      objects: {},
      order: [],
      selection: [],
      past: [],
      future: [],
      panX: 0,
      panY: 0,
      zoom: 1,
      followingUserId: null,
    }),
}));

/**
 * Helper that creates a new board object with sensible defaults & monotonic
 * version. We bump versions per local edit so concurrent merges resolve.
 */
export function createObject(
  partial: Partial<BoardObject> & { type: ToolType; createdBy: string }
): BoardObject {
  const now = Date.now();
  const base = {
    id: partial.id ?? nanoid(12),
    x: partial.x ?? 0,
    y: partial.y ?? 0,
    width: partial.width ?? 0,
    height: partial.height ?? 0,
    rotation: partial.rotation ?? 0,
    stroke: partial.stroke ?? "#0f172a",
    fill: partial.fill ?? "transparent",
    strokeWidth: partial.strokeWidth ?? 2,
    opacity: partial.opacity ?? 1,
    createdBy: partial.createdBy,
    createdAt: partial.createdAt ?? now,
    updatedAt: now,
    version: partial.version ?? 1,
  };
  switch (partial.type) {
    case "pencil":
    case "highlighter":
      return {
        ...base,
        type: partial.type,
        points: (partial as Partial<PathObject>).points ?? [],
      } as PathObject;
    case "text":
      return {
        ...base,
        type: "text",
        text: (partial as { text?: string }).text ?? "",
        fontSize: (partial as { fontSize?: number }).fontSize ?? 18,
      } as BoardObject;
    case "sticky":
      return {
        ...base,
        type: "sticky",
        text: (partial as { text?: string }).text ?? "",
        fontSize: (partial as { fontSize?: number }).fontSize ?? 16,
      } as BoardObject;
    default:
      return { ...base, type: partial.type } as BoardObject;
  }
}
