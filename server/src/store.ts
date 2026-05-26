import fs from "node:fs";
import path from "node:path";
import { BoardObject, BoardSnapshot, CommentThread, LIMITS } from "./types";

/**
 * In-memory room store with optional disk autosave. We deliberately avoid
 * standing up a database for the local dev/demo path so the app boots clean
 * out of the box. Swap `Store` for a Mongo/Postgres-backed implementation in
 * production by satisfying the same interface.
 */

interface RoomState {
  roomId: string;
  objects: Map<string, BoardObject>;
  comments: Map<string, CommentThread>;
  history: Array<{ kind: "upsert" | "delete"; before?: BoardObject; after?: BoardObject; id: string }>;
  updatedAt: number;
}

const DATA_DIR = path.resolve(process.cwd(), ".data");
const SAVE_DEBOUNCE_MS = 1500;
/** Rooms inactive for 7 days are garbage-collected. */
const ROOM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** GC sweep runs every hour. */
const GC_INTERVAL_MS = 60 * 60 * 1000;

function ensureDataDir(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    // Persistence is best-effort. Failures here should not crash the server.
  }
}

function safeRoomPath(roomId: string): string | null {
  // Defense-in-depth: refuse anything that would escape DATA_DIR.
  if (!/^[a-zA-Z0-9_-]+$/.test(roomId)) return null;
  return path.join(DATA_DIR, `${roomId}.json`);
}

export class Store {
  private rooms = new Map<string, RoomState>();
  private saveTimers = new Map<string, NodeJS.Timeout>();
  private gcHandle: NodeJS.Timeout | null = null;

  constructor() {
    ensureDataDir();
    this.startGC();
  }

  /** Periodically evict rooms that haven't been updated within ROOM_TTL_MS. */
  private startGC(): void {
    this.gcHandle = setInterval(() => this.gc(), GC_INTERVAL_MS);
    // Allow the process to exit even if the timer is still pending.
    if (this.gcHandle.unref) this.gcHandle.unref();
  }

  private gc(): void {
    const now = Date.now();
    const stale: string[] = [];

    // Check in-memory rooms
    for (const [roomId, room] of this.rooms) {
      if (now - room.updatedAt > ROOM_TTL_MS) {
        stale.push(roomId);
      }
    }

    // Also scan disk for orphaned files not loaded into memory
    try {
      const files = fs.readdirSync(DATA_DIR);
      for (const file of files) {
        if (!file.endsWith(".json")) continue;
        const roomId = file.slice(0, -5);
        if (stale.includes(roomId) || this.rooms.has(roomId)) continue;
        const filePath = safeRoomPath(roomId);
        if (!filePath) continue;
        try {
          const stat = fs.statSync(filePath);
          if (now - stat.mtimeMs > ROOM_TTL_MS) {
            stale.push(roomId);
          }
        } catch { /* ignore */ }
      }
    } catch { /* ignore */ }

    for (const roomId of stale) {
      this.evictRoom(roomId);
    }

    if (stale.length > 0) {
      // eslint-disable-next-line no-console
      console.log(`[gc] evicted ${stale.length} stale room(s): ${stale.join(", ")}`);
    }
  }

  private evictRoom(roomId: string): void {
    // Clear save timer if pending
    const timer = this.saveTimers.get(roomId);
    if (timer) clearTimeout(timer);
    this.saveTimers.delete(roomId);

    // Remove from memory
    this.rooms.delete(roomId);

    // Remove from disk
    const filePath = safeRoomPath(roomId);
    if (filePath) {
      try { fs.unlinkSync(filePath); } catch { /* ignore */ }
    }
  }

  getOrCreateRoom(roomId: string): RoomState {
    let room = this.rooms.get(roomId);
    if (room) return room;

    room = this.loadRoomFromDisk(roomId) ?? {
      roomId,
      objects: new Map(),
      comments: new Map(),
      history: [],
      updatedAt: Date.now(),
    };
    this.rooms.set(roomId, room);
    return room;
  }

  hasRoom(roomId: string): boolean {
    if (this.rooms.has(roomId)) return true;
    const filePath = safeRoomPath(roomId);
    if (!filePath) return false;
    try {
      return fs.existsSync(filePath);
    } catch {
      return false;
    }
  }

  snapshot(roomId: string): BoardSnapshot {
    const room = this.getOrCreateRoom(roomId);
    return {
      roomId,
      objects: Object.fromEntries(room.objects),
      updatedAt: room.updatedAt,
    };
  }

  upsertObject(roomId: string, obj: BoardObject): BoardObject | null {
    const room = this.getOrCreateRoom(roomId);
    if (room.objects.size >= LIMITS.MAX_OBJECTS_PER_ROOM && !room.objects.has(obj.id)) {
      return null;
    }
    const existing = room.objects.get(obj.id);
    // Last-writer-wins by version, breaks ties on updatedAt.
    if (existing) {
      if (existing.version > obj.version) return existing;
      if (existing.version === obj.version && existing.updatedAt > obj.updatedAt) {
        return existing;
      }
    }
    room.objects.set(obj.id, obj);
    room.history.push({ kind: "upsert", before: existing, after: obj, id: obj.id });
    if (room.history.length > 1000) room.history.shift();
    room.updatedAt = Date.now();
    this.scheduleSave(roomId);
    return obj;
  }

  deleteObject(roomId: string, id: string): boolean {
    const room = this.getOrCreateRoom(roomId);
    const existing = room.objects.get(id);
    if (!existing) return false;
    room.objects.delete(id);
    room.history.push({ kind: "delete", before: existing, id });
    room.updatedAt = Date.now();
    this.scheduleSave(roomId);
    return true;
  }

  addComment(roomId: string, c: CommentThread): CommentThread | null {
    const room = this.getOrCreateRoom(roomId);
    if (!room.objects.has(c.objectId)) return null;
    room.comments.set(c.id, c);
    room.updatedAt = Date.now();
    this.scheduleSave(roomId);
    return c;
  }

  listComments(roomId: string, objectId: string): CommentThread[] {
    const room = this.getOrCreateRoom(roomId);
    return Array.from(room.comments.values())
      .filter((c) => c.objectId === objectId)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  clearRoom(roomId: string): void {
    const room = this.getOrCreateRoom(roomId);
    room.objects.clear();
    room.comments.clear();
    room.history = [];
    room.updatedAt = Date.now();
    this.scheduleSave(roomId);
  }

  private scheduleSave(roomId: string): void {
    const existing = this.saveTimers.get(roomId);
    if (existing) clearTimeout(existing);
    const handle = setTimeout(() => this.saveRoomToDisk(roomId), SAVE_DEBOUNCE_MS);
    this.saveTimers.set(roomId, handle);
  }

  private saveRoomToDisk(roomId: string): void {
    const filePath = safeRoomPath(roomId);
    if (!filePath) return;
    const room = this.rooms.get(roomId);
    if (!room) return;
    const payload = {
      roomId,
      objects: Object.fromEntries(room.objects),
      comments: Object.fromEntries(room.comments),
      updatedAt: room.updatedAt,
    };
    try {
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), { encoding: "utf8" });
      fs.renameSync(tmp, filePath);
    } catch {
      // Swallow: persistence is best-effort.
    }
  }

  private loadRoomFromDisk(roomId: string): RoomState | null {
    const filePath = safeRoomPath(roomId);
    if (!filePath) return null;
    try {
      if (!fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw) as {
        roomId: string;
        objects?: Record<string, BoardObject>;
        comments?: Record<string, CommentThread>;
        updatedAt?: number;
      };
      const objects = new Map<string, BoardObject>(Object.entries(parsed.objects ?? {}));
      const comments = new Map<string, CommentThread>(Object.entries(parsed.comments ?? {}));
      return {
        roomId,
        objects,
        comments,
        history: [],
        updatedAt: parsed.updatedAt ?? Date.now(),
      };
    } catch {
      return null;
    }
  }
}

export const store = new Store();
