import { nanoid } from "nanoid";

const STORAGE_KEY = "freeflow.identity.v1";

export interface Identity {
  /** Stable client-generated ID — used to seed cursor color and identify me. */
  localId: string;
  name: string;
  avatar: string;
  /** Auth provider: 'guest' for now; 'google' is wired but disabled by default. */
  provider: "guest" | "google";
}

const ADJECTIVES = [
  "Curious",
  "Brave",
  "Quiet",
  "Lucky",
  "Quick",
  "Calm",
  "Witty",
  "Bright",
  "Bold",
  "Gentle",
];
const ANIMALS = ["Otter", "Fox", "Falcon", "Tiger", "Whale", "Lynx", "Heron", "Sparrow", "Bear", "Hare"];

function randomGuestName(): string {
  const a = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const b = ANIMALS[Math.floor(Math.random() * ANIMALS.length)];
  return `${a} ${b}`;
}

function safeStorageGet(): Identity | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Identity>;
    if (
      typeof parsed.localId !== "string" ||
      typeof parsed.name !== "string" ||
      typeof parsed.avatar !== "string"
    ) {
      return null;
    }
    return {
      localId: parsed.localId,
      name: parsed.name.slice(0, 60),
      avatar: parsed.avatar.slice(0, 4),
      provider: parsed.provider === "google" ? "google" : "guest",
    };
  } catch {
    return null;
  }
}

function safeStorageSet(value: Identity): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // ignore quota / private mode errors
  }
}

export function loadIdentity(): Identity {
  const existing = safeStorageGet();
  if (existing) return existing;
  const name = randomGuestName();
  const created: Identity = {
    localId: nanoid(10),
    name,
    avatar: name
      .split(" ")
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase(),
    provider: "guest",
  };
  safeStorageSet(created);
  return created;
}

export function saveIdentity(next: Partial<Identity>): Identity {
  const current = loadIdentity();
  const merged: Identity = {
    ...current,
    ...next,
    name: (next.name ?? current.name).trim().slice(0, 60) || current.name,
    avatar: ((next.avatar ?? current.avatar) || current.name[0] || "?")
      .trim()
      .slice(0, 4)
      .toUpperCase(),
  };
  safeStorageSet(merged);
  return merged;
}
