/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SERVER_URL?: string;
  /** Optional STUN URL for WebRTC NAT traversal (e.g. stun:stun.example.org:3478). */
  readonly VITE_STUN_URL?: string;
  /** Optional TURN URL for relayed WebRTC media (e.g. turn:turn.example.org:3478). */
  readonly VITE_TURN_URL?: string;
  readonly VITE_TURN_USERNAME?: string;
  readonly VITE_TURN_CREDENTIAL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
