import "dotenv/config";
import http from "node:http";
import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { nanoid } from "nanoid";
import { store } from "./store";
import { colorFromSeed, genericErrorMessage } from "./utils";
import { LIMITS, type CommentThread, type PresenceUser } from "./types";
import {
  boardObjectSchema,
  callMediaStateSchema,
  commentSchema,
  createRoomSchema,
  cursorMoveSchema,
  joinRoomSchema,
  objectIdSchema,
  objectIdsSchema,
  selectionSchema,
  voiceSignalSchema,
} from "./validation";

const PORT = Number(process.env.PORT) || 4000;
const RAW_ORIGINS = process.env.CORS_ORIGIN ?? "http://localhost:5173";
const ALLOWED_ORIGINS = RAW_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean);
const NODE_ENV = process.env.NODE_ENV ?? "development";

const app = express();
app.set("trust proxy", 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);
app.disable("x-powered-by");

app.use(
  cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true);
      if (ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
      return cb(new Error("Not allowed by CORS"));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: "1mb" }));

const apiLimiter = rateLimit({
  windowMs: 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api", apiLimiter);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, env: NODE_ENV });
});

app.post("/api/rooms", (req, res) => {
  const parsed = createRoomSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid request." });
  }
  const roomId = nanoid(12);
  store.getOrCreateRoom(roomId);
  res.status(201).json({ roomId });
});

app.get("/api/rooms/:roomId/exists", (req, res) => {
  const id = req.params.roomId;
  if (!/^[a-zA-Z0-9_-]+$/.test(id) || id.length < 4 || id.length > 64) {
    return res.status(400).json({ error: "Invalid request." });
  }
  res.json({ exists: store.hasRoom(id) });
});

app.get("/api/rooms/:roomId/snapshot", (req, res) => {
  const id = req.params.roomId;
  if (!/^[a-zA-Z0-9_-]+$/.test(id) || id.length < 4 || id.length > 64) {
    return res.status(400).json({ error: "Invalid request." });
  }
  res.json(store.snapshot(id));
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  // eslint-disable-next-line no-console
  console.error("[server] unhandled error", { name: err.name });
  res.status(500).json({ error: genericErrorMessage() });
});

const httpServer = http.createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: ALLOWED_ORIGINS,
    credentials: true,
  },
  maxHttpBufferSize: 2 * 1024 * 1024,
  pingTimeout: 30_000,
});

interface SocketData {
  roomId: string | null;
  user: PresenceUser | null;
  inCall: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
}

io.use((socket, next) => {
  // Initialize per-connection state.
  (socket.data as SocketData).roomId = null;
  (socket.data as SocketData).user = null;
  (socket.data as SocketData).inCall = false;
  (socket.data as SocketData).micEnabled = true;
  (socket.data as SocketData).cameraEnabled = true;
  next();
});

function presenceSnapshot(roomId: string): PresenceUser[] {
  const sockets = io.sockets.adapter.rooms.get(roomId);
  if (!sockets) return [];
  const users: PresenceUser[] = [];
  for (const sid of sockets) {
    const s = io.sockets.sockets.get(sid);
    if (s && (s.data as SocketData).user) {
      users.push((s.data as SocketData).user as PresenceUser);
    }
  }
  return users;
}

io.on("connection", (socket: Socket) => {
  const data = socket.data as SocketData;

  socket.on("join-room", (payload: unknown, ack?: (resp: unknown) => void) => {
    const parsed = joinRoomSchema.safeParse(payload);
    if (!parsed.success) {
      ack?.({ ok: false, error: "Invalid request." });
      return;
    }
    const { roomId, name } = parsed.data;

    const room = store.getOrCreateRoom(roomId);
    const participants = io.sockets.adapter.rooms.get(roomId)?.size ?? 0;
    if (participants >= LIMITS.MAX_ROOM_PARTICIPANTS) {
      ack?.({ ok: false, error: "Room is full." });
      return;
    }

    const userId = nanoid(10);
    const user: PresenceUser = {
      id: userId,
      name: name.trim().slice(0, LIMITS.MAX_NAME),
      color: parsed.data.color ?? colorFromSeed(userId),
      avatar: parsed.data.avatar ?? (name.trim().slice(0, 1).toUpperCase() || "?"),
      cursor: null,
      selection: [],
    };

    data.roomId = roomId;
    data.user = user;
    socket.join(roomId);

    socket.to(roomId).emit("user-joined", user);
    ack?.({
      ok: true,
      user,
      snapshot: {
        roomId,
        objects: Object.fromEntries(room.objects),
        updatedAt: room.updatedAt,
      },
      presence: presenceSnapshot(roomId),
    });
  });

  socket.on("leave-room", () => {
    cleanupSocket();
  });

  socket.on("cursor-move", (payload: unknown) => {
    if (!data.roomId || !data.user) return;
    const parsed = cursorMoveSchema.safeParse(payload);
    if (!parsed.success) return;
    data.user.cursor = parsed.data.cursor ?? null;
    socket.to(data.roomId).emit("cursor-move", {
      userId: data.user.id,
      cursor: data.user.cursor,
    });
  });

  socket.on("selection-change", (payload: unknown) => {
    if (!data.roomId || !data.user) return;
    const parsed = selectionSchema.safeParse(payload);
    if (!parsed.success) return;
    data.user.selection = parsed.data.ids;
    socket.to(data.roomId).emit("selection-change", {
      userId: data.user.id,
      ids: parsed.data.ids,
    });
  });

  // Drawing lifecycle: draw-start announces a new object, draw-update streams
  // intermediate state during a drag, draw-end persists the final shape.
  const handleObjectUpsert = (
    payload: unknown,
    eventName: "draw-start" | "draw-update" | "draw-end" | "object-update"
  ) => {
    if (!data.roomId || !data.user) return;
    const parsed = boardObjectSchema.safeParse(payload);
    if (!parsed.success) return;
    if (parsed.data.createdBy !== data.user.id) {
      // Spoof guard: clients can only mutate objects they identify themselves on.
      // Allow it but rewrite to the authenticated user id to prevent impersonation.
      parsed.data.createdBy = data.user.id;
    }
    const persisted = store.upsertObject(data.roomId, parsed.data);
    if (!persisted) return;
    socket.to(data.roomId).emit(eventName, persisted);
  };

  socket.on("draw-start", (p: unknown) => handleObjectUpsert(p, "draw-start"));
  socket.on("draw-update", (p: unknown) => handleObjectUpsert(p, "draw-update"));
  socket.on("draw-end", (p: unknown) => handleObjectUpsert(p, "draw-end"));
  socket.on("object-update", (p: unknown) => handleObjectUpsert(p, "object-update"));

  socket.on("object-delete", (payload: unknown) => {
    if (!data.roomId || !data.user) return;
    const parsed = objectIdsSchema.safeParse(payload);
    if (!parsed.success) return;
    for (const id of parsed.data.ids) {
      if (store.deleteObject(data.roomId, id)) {
        socket.to(data.roomId).emit("object-delete", { id });
      }
    }
  });

  socket.on("comment-add", (payload: unknown, ack?: (resp: unknown) => void) => {
    if (!data.roomId || !data.user) {
      ack?.({ ok: false });
      return;
    }
    const parsed = commentSchema.safeParse(payload);
    if (!parsed.success) {
      ack?.({ ok: false, error: "Invalid request." });
      return;
    }
    const comment: CommentThread = {
      id: nanoid(10),
      objectId: parsed.data.objectId,
      authorId: data.user.id,
      authorName: data.user.name,
      text: parsed.data.text,
      createdAt: Date.now(),
    };
    const saved = store.addComment(data.roomId, comment);
    if (!saved) {
      ack?.({ ok: false });
      return;
    }
    io.to(data.roomId).emit("comment-add", saved);
    ack?.({ ok: true, comment: saved });
  });

  socket.on("comment-list", (payload: unknown, ack?: (resp: unknown) => void) => {
    if (!data.roomId) {
      ack?.({ ok: false, comments: [] });
      return;
    }
    const parsed = objectIdSchema.safeParse(payload);
    if (!parsed.success) {
      ack?.({ ok: false, comments: [] });
      return;
    }
    ack?.({ ok: true, comments: store.listComments(data.roomId, parsed.data.id) });
  });

  /**
   * Voice/video signaling (peer-to-peer mesh, no SFU). The server is just a
   * validated relay between two peers in the same room. Payloads are bounded
   * by `voiceSignalSchema`.
   */
  socket.on("voice-signal", (payload: unknown) => {
    if (!data.roomId || !data.user) return;
    const parsed = voiceSignalSchema.safeParse(payload);
    if (!parsed.success) return;
    const { to, kind, data: blob } = parsed.data;
    const targetSocket = findPeerInRoom(data.roomId, to);
    if (!targetSocket) return;
    targetSocket.emit("voice-signal", {
      from: data.user.id,
      kind,
      data: blob ?? null,
    });
  });

  /**
   * `call-join` lets a client opt into the room's voice/video mesh. We reply
   * (via ack) with the list of peers already in the call so the joiner can
   * initiate offers. Other call participants are notified so they can accept.
   */
  socket.on("call-join", (_payload: unknown, ack?: (resp: unknown) => void) => {
    if (!data.roomId || !data.user) {
      ack?.({ ok: false });
      return;
    }
    if (data.inCall) {
      ack?.({ ok: true, peers: callPeers(data.roomId, data.user.id) });
      return;
    }
    data.inCall = true;
    socket.to(data.roomId).emit("call-join", { userId: data.user.id });
    ack?.({ ok: true, peers: callPeers(data.roomId, data.user.id) });
  });

  socket.on("call-leave", () => {
    if (!data.roomId || !data.user || !data.inCall) return;
    data.inCall = false;
    socket.to(data.roomId).emit("call-leave", { userId: data.user.id });
  });

  /**
   * Lightweight presence broadcast for mic/camera state, so peers can
   * grey out a tile when someone mutes without renegotiating SDP.
   */
  socket.on("call-media-state", (payload: unknown) => {
    if (!data.roomId || !data.user || !data.inCall) return;
    const parsed = callMediaStateSchema.safeParse(payload);
    if (!parsed.success) return;
    if (parsed.data.micEnabled !== undefined) data.micEnabled = parsed.data.micEnabled;
    if (parsed.data.cameraEnabled !== undefined)
      data.cameraEnabled = parsed.data.cameraEnabled;
    socket.to(data.roomId).emit("call-media-state", {
      userId: data.user.id,
      micEnabled: data.micEnabled,
      cameraEnabled: data.cameraEnabled,
    });
  });

  socket.on("disconnect", cleanupSocket);

  function cleanupSocket(): void {
    if (data.roomId && data.user) {
      if (data.inCall) {
        socket.to(data.roomId).emit("call-leave", { userId: data.user.id });
      }
      socket.to(data.roomId).emit("user-left", { userId: data.user.id });
      socket.leave(data.roomId);
    }
    data.roomId = null;
    data.user = null;
    data.inCall = false;
  }
});

function findPeerInRoom(roomId: string, userId: string): Socket | undefined {
  const sockets = io.sockets.adapter.rooms.get(roomId);
  if (!sockets) return undefined;
  for (const sid of sockets) {
    const s = io.sockets.sockets.get(sid);
    if (s && (s.data as SocketData).user?.id === userId) return s;
  }
  return undefined;
}

interface CallPeerInfo {
  userId: string;
  micEnabled: boolean;
  cameraEnabled: boolean;
}

function callPeers(roomId: string, excludeUserId: string): CallPeerInfo[] {
  const sockets = io.sockets.adapter.rooms.get(roomId);
  if (!sockets) return [];
  const peers: CallPeerInfo[] = [];
  for (const sid of sockets) {
    const s = io.sockets.sockets.get(sid);
    if (!s) continue;
    const sd = s.data as SocketData;
    if (!sd.inCall || !sd.user || sd.user.id === excludeUserId) continue;
    peers.push({
      userId: sd.user.id,
      micEnabled: sd.micEnabled,
      cameraEnabled: sd.cameraEnabled,
    });
  }
  return peers;
}

httpServer.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`[server] listening on http://localhost:${PORT} (env=${NODE_ENV})`);
});
