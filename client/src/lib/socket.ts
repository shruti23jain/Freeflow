import { io, type Socket } from "socket.io-client";

const SERVER_URL = (import.meta.env.VITE_SERVER_URL as string | undefined) ?? "";

let cachedSocket: Socket | null = null;

/**
 * Lazy singleton socket. We connect manually so we can defer until after
 * authentication / room selection.
 */
export function getSocket(): Socket {
  if (cachedSocket) return cachedSocket;
  cachedSocket = io(SERVER_URL || undefined, {
    autoConnect: false,
    transports: ["websocket"],
    withCredentials: true,
    reconnectionAttempts: 8,
    reconnectionDelay: 600,
    reconnectionDelayMax: 4000,
  });
  return cachedSocket;
}

export function getServerHttpUrl(path: string): string {
  const base = SERVER_URL || window.location.origin;
  return `${base.replace(/\/$/, "")}${path}`;
}
