# FreeFlow — real-time collaborative whiteboard

A modern, multiplayer infinite whiteboard. Sketch, diagram, and brainstorm
together in real time. Inspired by Excalidraw, FigJam, and Miro, with a clean
floating-toolbar UI and a smooth multiplayer experience.

- **Frontend** — React + TypeScript + Tailwind CSS + HTML5 Canvas + Zustand
- **Backend** — Node.js + Express + Socket.IO (TypeScript)
- **Realtime** — Socket.IO with room-scoped event broadcasting
- **Persistence** — Pluggable. Defaults to in-memory + JSON-file autosave; the
  `Store` interface is designed to be swapped for MongoDB/Postgres.

---

## Features

- **Authentication** — Guest mode (default). Google sign-in is wired in the UI
  as a stub for production use.
- **Real-time multiplayer** — Live drawing, presence indicators, colored
  cursors, live remote selection outlines, **click an avatar to follow that
  user's viewport** (Esc / any manual pan or zoom stops following).
- **Voice & video calls** — One-click P2P mesh built on WebRTC + Socket.IO
  signaling, with mute / camera / hangup controls and live mic-state badges
  on each tile. Configure `VITE_STUN_URL` (and optionally `VITE_TURN_URL` /
  username / credential) for cross-network calls.
- **Whiteboard tools** — Pencil, highlighter, rectangle, ellipse, line, arrow,
  text, sticky note, eraser.
- **Canvas** — Infinite, smooth zoom around cursor, pan with space/middle/alt.
- **Shape manipulation** — Select, multi-select with marquee, drag-move,
  8-handle resize, free rotate (Shift to snap to 15°), duplicate (⌘D),
  delete (⌫).
- **History** — Per-gesture undo/redo (⌘Z / ⌘⇧Z), capped at 200 steps.
- **Autosave** — Debounced server-side persistence per room.
- **Export** — PNG (raster), SVG (vector), PDF, JSON snapshot.
- **Performance** — Viewport culling, throttled cursor + draw broadcasts,
  trailing-edge debounced disk persistence, code-split jspdf.
- **Security defaults** — Helmet, strict CORS allowlist, request rate limiting,
  per-event Zod validation, last-writer-wins reconciliation, no secrets in
  client code.

---

## Quickstart

```bash
# 1. Install (uses npm workspaces)
npm install

# 2. Configure environment
cp .env.example .env
# Edit values if needed; defaults work for local dev.

# 3. Run client + server in parallel
npm run dev
```

Then open http://localhost:5173, click **Start a new board**, and copy the
share link from the top bar to invite collaborators.

> Open the same room URL in a second browser/tab to test real-time sync.

### Available scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Run server (watch) and client (Vite dev) in parallel |
| `npm run dev:server` | Server only (`tsx watch`) |
| `npm run dev:client` | Client only (Vite) |
| `npm run build` | Production build of both packages |
| `npm run start:server` | Run the compiled server |
| `npm run lint` | Lint the client (TS + React rules) |

---

## Project layout

```
freeflow/
├── client/                      Vite + React + TS frontend
│   ├── src/
│   │   ├── components/          UI (Toolbar, TopBar, Whiteboard, …)
│   │   ├── hooks/               useCanvasInteractions, useTextEditor, …
│   │   ├── lib/                 render, geometry, export, socket, auth, …
│   │   ├── pages/               HomePage, RoomPage, NotFoundPage
│   │   ├── store/boardStore.ts  Zustand store + history
│   │   └── types/board.ts       Shared types (mirror of server/src/types)
│   └── …
├── server/                      Express + Socket.IO backend
│   ├── src/
│   │   ├── index.ts             HTTP routes + Socket.IO event handlers
│   │   ├── store.ts             In-memory room store + JSON autosave
│   │   ├── validation.ts        Zod schemas for every inbound event
│   │   ├── types.ts             Domain types and limits
│   │   └── utils.ts             Helpers (color hashing, error messages)
│   └── scripts/smoke.mjs        End-to-end Socket.IO smoke test
└── …
```

---

## Realtime event protocol

All events are scoped to a room. The server validates payloads with Zod and
silently drops malformed events.

| Event | Direction | Payload | Notes |
| --- | --- | --- | --- |
| `join-room` | C → S (with ack) | `{ roomId, name, color?, avatar? }` | Returns `{ ok, user, snapshot, presence }` |
| `leave-room` | C → S | — | |
| `user-joined` | S → C | `PresenceUser` | Broadcast to others |
| `user-left` | S → C | `{ userId }` | |
| `cursor-move` | C ↔ S | `{ cursor: Point \| null }` | Throttled to ~30 Hz |
| `selection-change` | C ↔ S | `{ ids: string[] }` | |
| `draw-start` | C → S → others | `BoardObject` | New shape begins |
| `draw-update` | C → S → others | `BoardObject` | Throttled mid-draw |
| `draw-end` | C → S → others | `BoardObject` | Final commit |
| `object-update` | C → S → others | `BoardObject` | Move/resize/rotate |
| `object-delete` | C → S → others | `{ ids: string[] }` (in) / `{ id }` (out) | |
| `comment-add` | C → S → all | `{ objectId, text }` (in) / `CommentThread` (out) | |
| `comment-list` | C → S (ack) | `{ id }` | Lists comments on an object |
| `voice-signal` | C ↔ S (relay) | `{ to, kind, data }` | WebRTC SDP / ICE relay (validated) |
| `call-join` | C → S (ack) | — / `{ ok, peers }` | Opt into the room's voice/video mesh |
| `call-leave` | C → S → others | — | Leave the call |
| `call-media-state` | C ↔ S | `{ micEnabled?, cameraEnabled? }` | Live mute / camera-off broadcast |

Conflict resolution: each `BoardObject` carries a monotonic `version` and
`updatedAt`. The server applies last-writer-wins, breaking ties on `updatedAt`.

---

## Storage model

Default is in-memory + JSON file autosave under `server/.data/<roomId>.json`.
The `.data` directory is gitignored. To switch to a database, implement the
same surface as `server/src/store.ts:Store`:

- `getOrCreateRoom`
- `hasRoom`
- `snapshot`
- `upsertObject` (with version/updatedAt last-writer-wins)
- `deleteObject`
- `addComment` / `listComments`

Schemas mirror the spec:

- **Users** — `id`, `name`, `color`, `avatar` (guest only by default; extend
  for OAuth).
- **Rooms** — `roomId`, timestamps. Participants are derived live from the
  socket adapter.
- **BoardObjects** — `id`, `type`, position, color, strokeWidth, `createdBy`,
  `createdAt`, `updatedAt`, `version`.

---

## Security & limits

- **CORS** — explicit allowlist via `CORS_ORIGIN` (comma-separated).
- **Helmet** — sane defaults for headers.
- **Rate limiting** — `/api/*` capped at 60 req/min/IP.
- **Validation** — every event payload runs through Zod with bounded sizes
  (`server/src/validation.ts` and `LIMITS` in `server/src/types.ts`).
- **Identity spoof guard** — server overwrites `createdBy` on inbound objects
  to the authenticated socket user.
- **Path traversal guard** — disk persistence only accepts `[a-zA-Z0-9_-]`
  room IDs and writes via temp-file rename.
- **No `eval`, no shell exec, no string-concatenated queries.** No secrets are
  embedded in the client.
- **Logging** — server logs are minimal and redact PII.
- **Errors** — client-facing responses return generic messages without stack
  traces or internal identifiers.

Configure via `.env`:

```
PORT=4000
CORS_ORIGIN=http://localhost:5173
SESSION_SECRET=change_me_in_production    # reserved for future signed sessions
VITE_SERVER_URL=http://localhost:4000
```

---

## Smoke test

After building, run the end-to-end Socket.IO smoke test:

```bash
npm run build
PORT=4001 node server/dist/index.js &
node server/scripts/smoke.mjs http://localhost:4001
```

It opens two clients, joins a room, broadcasts a draw, and asserts the second
client receives it.

---

## Deployment

The application has two long-running surfaces: a static client, and a
Socket.IO server that needs persistent WebSocket connections.

### Vercel (client)

The `client/` package is a standard Vite SPA and deploys cleanly to Vercel:

1. Import the repo in Vercel and set the root to `client`.
2. Set the build command to `npm install && npm run build` and the output
   directory to `dist`.
3. Add `VITE_SERVER_URL=https://your-realtime-server.example.com` as an env
   variable.

### Realtime server

Vercel Serverless functions are not a great fit for long-lived WebSocket
connections. Deploy the `server/` package to a platform that supports them:

- **Render**, **Fly.io**, **Railway**, or any container/VM host.
- Set `PORT`, `CORS_ORIGIN` (your Vercel domain), and any DB envs.
- Build: `npm install && npm --workspace server run build`
- Start: `node server/dist/index.js`

For a single-host MVP you can also reverse-proxy `server` behind nginx and
serve `client/dist` statically from the same origin — in that case set
`VITE_SERVER_URL` to an empty string at build time so the client uses the
current origin.

---

## Roadmap / known gaps

- Google OAuth is stubbed; the guest path is fully functional.
- WebRTC voice channel uses the server as a peer-signal relay
  (`voice-signal` events). The default UI does not yet expose a voice button —
  wire `useWebRTC` to a peer-list per room to ship it.
- Comments backend is implemented (`comment-add`, `comment-list`); the UI
  surface is intentionally minimal.

These are clearly demarcated and easy to add without touching the realtime
core.
