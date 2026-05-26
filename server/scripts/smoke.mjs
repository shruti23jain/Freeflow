// Quick end-to-end smoke check. Opens two clients, joins a room, fires a draw,
// and asserts the second client receives it.
//
// Usage: node server/scripts/smoke.mjs http://localhost:4003
import { io } from "socket.io-client";

const url = process.argv[2] ?? "http://localhost:4000";

async function main() {
  // Pre-create a room via REST.
  const createRes = await fetch(`${url}/api/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const { roomId } = await createRes.json();
  console.log("created room:", roomId);

  const a = io(url, { transports: ["websocket"] });
  const b = io(url, { transports: ["websocket"] });

  await new Promise((res) => a.once("connect", res));
  await new Promise((res) => b.once("connect", res));

  const joinA = await new Promise((resolve) =>
    a.emit("join-room", { roomId, name: "Alice" }, resolve)
  );
  const joinB = await new Promise((resolve) =>
    b.emit("join-room", { roomId, name: "Bob" }, resolve)
  );
  if (!joinA?.ok || !joinB?.ok) throw new Error("join failed");
  console.log("both joined as", joinA.user.id, joinB.user.id);

  const received = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout waiting for draw-end")), 1500);
    b.once("draw-end", (obj) => {
      clearTimeout(t);
      resolve(obj);
    });
  });

  const obj = {
    id: "obj-1",
    type: "rectangle",
    x: 10,
    y: 20,
    width: 100,
    height: 60,
    rotation: 0,
    stroke: "#0f172a",
    fill: "transparent",
    strokeWidth: 2,
    opacity: 1,
    createdBy: joinA.user.id,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    version: 1,
  };
  a.emit("draw-end", obj);
  const got = await received;
  if (got?.id !== "obj-1" || got?.width !== 100) {
    throw new Error("payload mismatch: " + JSON.stringify(got));
  }
  console.log("OK Bob received Alice's draw-end:", got.id);

  // Verify presence broadcast worked.
  if (!Array.isArray(joinB.presence) || joinB.presence.length === 0) {
    throw new Error("expected presence list to contain Alice");
  }

  a.disconnect();
  b.disconnect();
  console.log("ALL CHECKS PASSED");
  process.exit(0);
}

main().catch((err) => {
  console.error("SMOKE FAILED:", err);
  process.exit(1);
});
