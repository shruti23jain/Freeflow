import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSocket } from "../lib/socket";
import { useBoardStore } from "../store/boardStore";

/**
 * Real-time voice + video mesh.
 *
 * Architecture
 * ------------
 * Each call participant maintains an `RTCPeerConnection` to every other
 * participant (a small mesh — fine up to ~6–8 users). Signaling rides over
 * Socket.IO using `voice-signal` events with `kind: "offer" | "answer" | "ice"`.
 *
 * Negotiation follows the standard "perfect negotiation" pattern:
 * the user with the lexicographically smaller userId is "polite" and yields
 * to the impolite peer if both try to offer simultaneously. This is robust
 * against double-tapping the call button or quick join/leave races.
 *
 * Configuration
 * -------------
 * STUN / TURN servers are read from `VITE_STUN_URL` and `VITE_TURN_URL` /
 * `VITE_TURN_USERNAME` / `VITE_TURN_CREDENTIAL`. With no env vars set the hook
 * falls back to no ICE servers (works on the same LAN). For internet-spanning
 * calls the operator should provide their own STUN/TURN endpoints — we never
 * embed third-party URLs in the source per the workspace policy.
 */

export interface CallParticipant {
  userId: string;
  name: string;
  color: string;
  avatar: string;
  stream: MediaStream | null;
  micEnabled: boolean;
  cameraEnabled: boolean;
  connectionState: RTCPeerConnectionState;
}

export interface UseWebRTCApi {
  active: boolean;
  starting: boolean;
  error: string | null;
  localStream: MediaStream | null;
  micEnabled: boolean;
  cameraEnabled: boolean;
  participants: Record<string, CallParticipant>;
  callersCount: number;
  start: () => Promise<void>;
  stop: () => void;
  toggleMic: () => void;
  toggleCamera: () => void;
}

interface CallPeerInfo {
  userId: string;
  micEnabled: boolean;
  cameraEnabled: boolean;
}

interface VoiceSignal {
  from: string;
  kind: "offer" | "answer" | "ice" | "mic" | "camera";
  data: string | null;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  /** Set during the perfect-negotiation handshake to detect glare. */
  makingOffer: boolean;
  /** True for the lexicographically smaller userId — yields on collision. */
  polite: boolean;
}

function getIceServers(): RTCIceServer[] {
  const env = import.meta.env as Record<string, string | undefined>;
  const stun = env.VITE_STUN_URL?.trim();
  const turn = env.VITE_TURN_URL?.trim();
  const turnUser = env.VITE_TURN_USERNAME?.trim();
  const turnPass = env.VITE_TURN_CREDENTIAL?.trim();
  const servers: RTCIceServer[] = [];
  if (stun) servers.push({ urls: stun });
  if (turn && turnUser && turnPass) {
    servers.push({ urls: turn, username: turnUser, credential: turnPass });
  }
  return servers;
}

export function useWebRTC(): UseWebRTCApi {
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [participants, setParticipants] = useState<Record<string, CallParticipant>>({});
  const [callersCount, setCallersCount] = useState(0);

  const peersRef = useRef<Record<string, PeerEntry>>({});
  const localStreamRef = useRef<MediaStream | null>(null);
  const activeRef = useRef(false);

  const me = useBoardStore((s) => s.me);
  const presence = useBoardStore((s) => s.presence);
  const presenceRef = useRef(presence);
  presenceRef.current = presence;

  const iceServers = useMemo(getIceServers, []);

  const upsertParticipant = useCallback(
    (userId: string, patch: Partial<CallParticipant>) => {
      const meta = presenceRef.current[userId];
      setParticipants((prev) => {
        const existing = prev[userId];
        const base: CallParticipant =
          existing ??
          {
            userId,
            name: meta?.name ?? "Guest",
            color: meta?.color ?? "#64748b",
            avatar: meta?.avatar ?? "?",
            stream: null,
            micEnabled: true,
            cameraEnabled: true,
            connectionState: "new",
          };
        return { ...prev, [userId]: { ...base, ...patch } };
      });
    },
    []
  );

  const removeParticipant = useCallback((userId: string) => {
    setParticipants((prev) => {
      if (!prev[userId]) return prev;
      const next = { ...prev };
      delete next[userId];
      return next;
    });
  }, []);

  const closePeer = useCallback(
    (userId: string) => {
      const entry = peersRef.current[userId];
      if (!entry) return;
      try {
        entry.pc.getSenders().forEach((s) => {
          try {
            entry.pc.removeTrack(s);
          } catch {
            /* ignore */
          }
        });
        entry.pc.close();
      } catch {
        /* ignore */
      }
      delete peersRef.current[userId];
      removeParticipant(userId);
    },
    [removeParticipant]
  );

  const createPeer = useCallback(
    (peerId: string, isPolite: boolean): PeerEntry | null => {
      if (!me) return null;
      if (peersRef.current[peerId]) return peersRef.current[peerId];

      const pc = new RTCPeerConnection({ iceServers });
      const entry: PeerEntry = { pc, makingOffer: false, polite: isPolite };
      peersRef.current[peerId] = entry;

      const socket = getSocket();
      const send = (kind: VoiceSignal["kind"], data: unknown) => {
        socket.emit("voice-signal", {
          to: peerId,
          kind,
          data: data === null || data === undefined ? null : JSON.stringify(data),
        });
      };

      // Add our local tracks (if we already have a stream). Tracks added later
      // (e.g. user enables camera mid-call) trigger renegotiation.
      const stream = localStreamRef.current;
      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) send("ice", e.candidate.toJSON());
      };

      pc.ontrack = (e) => {
        const [remoteStream] = e.streams;
        upsertParticipant(peerId, { stream: remoteStream });
      };

      pc.onnegotiationneeded = async () => {
        try {
          entry.makingOffer = true;
          await pc.setLocalDescription();
          send("offer", pc.localDescription);
        } catch {
          /* The peer will retry via onnegotiationneeded later. */
        } finally {
          entry.makingOffer = false;
        }
      };

      pc.onconnectionstatechange = () => {
        upsertParticipant(peerId, { connectionState: pc.connectionState });
        if (
          pc.connectionState === "failed" ||
          pc.connectionState === "closed" ||
          pc.connectionState === "disconnected"
        ) {
          // Best-effort: attempt restart once on transient failure.
          if (pc.connectionState === "failed" && activeRef.current) {
            try {
              pc.restartIce();
            } catch {
              /* ignore */
            }
          }
        }
      };

      // Seed the participant entry so the UI tile renders immediately.
      upsertParticipant(peerId, {});
      return entry;
    },
    [iceServers, me, upsertParticipant]
  );

  const handleSignal = useCallback(
    async (msg: VoiceSignal) => {
      if (!activeRef.current || !me) return;
      const peerId = msg.from;
      if (!peerId || peerId === me.id) return;

      // Lexicographic ordering: the smaller-id peer is "polite".
      const polite = me.id < peerId;
      const entry = createPeer(peerId, polite);
      if (!entry) return;
      const { pc } = entry;

      try {
        if (msg.kind === "offer") {
          if (!msg.data) return;
          const desc = JSON.parse(msg.data) as RTCSessionDescriptionInit;
          const offerCollision =
            entry.makingOffer || pc.signalingState !== "stable";
          if (offerCollision && !entry.polite) {
            // Impolite peer ignores the colliding offer.
            return;
          }
          await pc.setRemoteDescription(desc);
          await pc.setLocalDescription();
          getSocket().emit("voice-signal", {
            to: peerId,
            kind: "answer",
            data: JSON.stringify(pc.localDescription),
          });
        } else if (msg.kind === "answer") {
          if (!msg.data) return;
          const desc = JSON.parse(msg.data) as RTCSessionDescriptionInit;
          if (pc.signalingState === "have-local-offer") {
            await pc.setRemoteDescription(desc);
          }
        } else if (msg.kind === "ice") {
          if (!msg.data) return;
          const cand = JSON.parse(msg.data) as RTCIceCandidateInit;
          try {
            await pc.addIceCandidate(cand);
          } catch {
            // Discardable: candidate may arrive before remote description.
          }
        }
      } catch {
        // Surface a generic error so we don't leak internal RTC errors.
        setError("A peer connection error occurred.");
      }
    },
    [createPeer, me]
  );

  const stop = useCallback(() => {
    activeRef.current = false;
    setActive(false);
    const socket = getSocket();
    if (socket.connected) socket.emit("call-leave");
    for (const id of Object.keys(peersRef.current)) closePeer(id);
    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getTracks()) t.stop();
      localStreamRef.current = null;
      setLocalStream(null);
    }
    setParticipants({});
    setMicEnabled(true);
    setCameraEnabled(true);
  }, [closePeer]);

  const start = useCallback(async () => {
    if (activeRef.current || starting || !me) return;
    setStarting(true);
    setError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("media-unavailable");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640, max: 1280 },
          height: { ideal: 360, max: 720 },
          frameRate: { ideal: 24, max: 30 },
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      activeRef.current = true;
      setActive(true);

      // Tell the server we're in the call; ack returns existing participants.
      const socket = getSocket();
      const ack = await new Promise<{ ok: boolean; peers?: CallPeerInfo[] }>(
        (resolve) => {
          socket.timeout(8000).emit("call-join", null, (
            err: Error | null,
            response: { ok: boolean; peers?: CallPeerInfo[] }
          ) => {
            if (err) resolve({ ok: false });
            else resolve(response);
          });
        }
      );
      if (!ack?.ok) {
        throw new Error("call-join-failed");
      }

      // Create connections to each existing peer and let
      // `onnegotiationneeded` fire (we add tracks immediately in createPeer).
      for (const peer of ack.peers ?? []) {
        const polite = me.id < peer.userId;
        createPeer(peer.userId, polite);
        upsertParticipant(peer.userId, {
          micEnabled: peer.micEnabled,
          cameraEnabled: peer.cameraEnabled,
        });
      }
    } catch {
      setError("We couldn't access your camera or microphone.");
      activeRef.current = false;
      setActive(false);
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getTracks()) t.stop();
        localStreamRef.current = null;
        setLocalStream(null);
      }
      const socket = getSocket();
      if (socket.connected) socket.emit("call-leave");
    } finally {
      setStarting(false);
    }
  }, [createPeer, me, starting, upsertParticipant]);

  // Bind socket listeners exactly once per mount.
  useEffect(() => {
    const socket = getSocket();

    const onSignal = (msg: VoiceSignal) => {
      void handleSignal(msg);
    };
    const onCallJoin = (p: { userId: string }) => {
      // Track callers count for all users (even those not in the call)
      setCallersCount((c) => c + 1);
      // Someone else joined the call — they will initiate the offer (we wait).
      // We still seed a participant entry for the UI.
      if (!activeRef.current) return;
      upsertParticipant(p.userId, {});
    };
    const onCallLeave = (p: { userId: string }) => {
      setCallersCount((c) => Math.max(0, c - 1));
      closePeer(p.userId);
    };
    const onUserLeft = (p: { userId: string }) => {
      setCallersCount((c) => Math.max(0, c - 1));
      closePeer(p.userId);
    };
    const onMediaState = (p: {
      userId: string;
      micEnabled: boolean;
      cameraEnabled: boolean;
    }) => {
      upsertParticipant(p.userId, {
        micEnabled: p.micEnabled,
        cameraEnabled: p.cameraEnabled,
      });
    };

    socket.on("voice-signal", onSignal);
    socket.on("call-join", onCallJoin);
    socket.on("call-leave", onCallLeave);
    socket.on("user-left", onUserLeft);
    socket.on("call-media-state", onMediaState);

    return () => {
      socket.off("voice-signal", onSignal);
      socket.off("call-join", onCallJoin);
      socket.off("call-leave", onCallLeave);
      socket.off("user-left", onUserLeft);
      socket.off("call-media-state", onMediaState);
    };
  }, [closePeer, handleSignal, upsertParticipant]);

  // Tear down on unmount.
  useEffect(() => () => stop(), [stop]);

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micEnabled;
    setMicEnabled(next);
    for (const t of stream.getAudioTracks()) t.enabled = next;
    const socket = getSocket();
    if (socket.connected)
      socket.emit("call-media-state", { micEnabled: next });
  }, [micEnabled]);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !cameraEnabled;
    setCameraEnabled(next);
    for (const t of stream.getVideoTracks()) t.enabled = next;
    const socket = getSocket();
    if (socket.connected)
      socket.emit("call-media-state", { cameraEnabled: next });
  }, [cameraEnabled]);

  return {
    active,
    starting,
    error,
    localStream,
    micEnabled,
    cameraEnabled,
    participants,
    callersCount,
    start,
    stop,
    toggleMic,
    toggleCamera,
  };
}
