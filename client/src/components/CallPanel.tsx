import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Mic,
  MicOff,
  PhoneOff,
  Video,
  VideoOff,
  X,
  Minimize2,
} from "lucide-react";
import clsx from "clsx";
import type { CallParticipant, UseWebRTCApi } from "../hooks/useWebRTC";
import { useBoardStore } from "../store/boardStore";
import Tooltip from "./Tooltip";

interface Props {
  webrtc: UseWebRTCApi;
}

/**
 * Floating call window with a 1-up local preview, a strip of remote tiles,
 * and the standard mute / camera / hangup controls. The window is draggable
 * so it never covers the part of the canvas the user is editing.
 */
export default function CallPanel({ webrtc }: Props) {
  const me = useBoardStore((s) => s.me);
  const myColor = me?.color ?? "#0f172a";
  const myName = me?.name ?? "You";

  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: Math.max(16, window.innerWidth - 360),
    y: 80,
  }));
  const [collapsed, setCollapsed] = useState(false);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);

  const onDragStart = (ev: React.PointerEvent) => {
    if ((ev.target as HTMLElement).closest("[data-no-drag]")) return;
    dragRef.current = { dx: ev.clientX - pos.x, dy: ev.clientY - pos.y };
    (ev.target as HTMLElement).setPointerCapture?.(ev.pointerId);
  };
  const onDragMove = (ev: React.PointerEvent) => {
    if (!dragRef.current) return;
    const w = collapsed ? 200 : 320;
    const h = collapsed ? 56 : 380;
    const nx = Math.min(
      window.innerWidth - w - 4,
      Math.max(4, ev.clientX - dragRef.current.dx)
    );
    const ny = Math.min(
      window.innerHeight - h - 4,
      Math.max(4, ev.clientY - dragRef.current.dy)
    );
    setPos({ x: nx, y: ny });
  };
  const onDragEnd = () => {
    dragRef.current = null;
  };

  if (!webrtc.active && !webrtc.starting) return null;

  const remotes = Object.values(webrtc.participants);

  return (
    <div
      role="dialog"
      aria-label="Voice and video call"
      className={clsx(
        "fixed z-30 panel select-none overflow-hidden",
        "animate-slide-up"
      )}
      style={{
        left: pos.x,
        top: pos.y,
        width: collapsed ? 200 : 320,
      }}
      onPointerDown={onDragStart}
      onPointerMove={onDragMove}
      onPointerUp={onDragEnd}
      onPointerCancel={onDragEnd}
    >
      <div className="flex items-center justify-between border-b border-ink-200/60 px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-ink-700">
          <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
          Live{remotes.length > 0 ? ` · ${remotes.length + 1} people` : " · Only you"}
        </div>
        <div className="flex items-center gap-1" data-no-drag>
          <Tooltip label={collapsed ? "Expand" : "Minimize"} side="bottom">
            <button
              type="button"
              className="grid h-7 w-7 place-items-center rounded-md text-ink-500 hover:bg-ink-100"
              aria-label={collapsed ? "Expand call window" : "Minimize call window"}
              onClick={() => setCollapsed((c) => !c)}
            >
              {collapsed ? <Video size={14} /> : <Minimize2 size={14} />}
            </button>
          </Tooltip>
          <Tooltip label="End call" side="bottom">
            <button
              type="button"
              className="grid h-7 w-7 place-items-center rounded-md text-ink-500 hover:bg-red-50 hover:text-red-600"
              aria-label="End call"
              onClick={webrtc.stop}
            >
              <X size={14} />
            </button>
          </Tooltip>
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="space-y-2 p-3" data-no-drag>
            <VideoTile
              stream={webrtc.localStream}
              name={`${myName} (you)`}
              color={myColor}
              muted
              mirror
              cameraEnabled={webrtc.cameraEnabled}
              micEnabled={webrtc.micEnabled}
              connectionState="connected"
              isLocal
            />

            {remotes.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {remotes.map((p) => (
                  <VideoTile key={p.userId} {...remoteProps(p)} />
                ))}
              </div>
            )}

            {webrtc.error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-[11px] text-red-700"
              >
                {webrtc.error}
              </div>
            )}
          </div>

          <div
            className="flex items-center justify-center gap-1.5 border-t border-ink-200/60 bg-white/60 px-3 py-2"
            data-no-drag
          >
            <Tooltip label={webrtc.micEnabled ? "Mute" : "Unmute"} side="top">
              <button
                type="button"
                className={clsx(
                  "grid h-9 w-9 place-items-center rounded-full transition-all",
                  webrtc.micEnabled
                    ? "bg-ink-100 text-ink-800 hover:bg-ink-200"
                    : "bg-red-500 text-white hover:bg-red-600"
                )}
                aria-pressed={!webrtc.micEnabled}
                aria-label={webrtc.micEnabled ? "Mute microphone" : "Unmute microphone"}
                onClick={webrtc.toggleMic}
              >
                {webrtc.micEnabled ? <Mic size={16} /> : <MicOff size={16} />}
              </button>
            </Tooltip>
            <Tooltip label={webrtc.cameraEnabled ? "Stop video" : "Start video"} side="top">
              <button
                type="button"
                className={clsx(
                  "grid h-9 w-9 place-items-center rounded-full transition-all",
                  webrtc.cameraEnabled
                    ? "bg-ink-100 text-ink-800 hover:bg-ink-200"
                    : "bg-red-500 text-white hover:bg-red-600"
                )}
                aria-pressed={!webrtc.cameraEnabled}
                aria-label={webrtc.cameraEnabled ? "Turn camera off" : "Turn camera on"}
                onClick={webrtc.toggleCamera}
              >
                {webrtc.cameraEnabled ? <Video size={16} /> : <VideoOff size={16} />}
              </button>
            </Tooltip>
            <Tooltip label="End call" side="top">
              <button
                type="button"
                className="ml-2 grid h-9 w-9 place-items-center rounded-full bg-red-600 text-white shadow-soft transition-all hover:bg-red-700"
                aria-label="End call"
                onClick={webrtc.stop}
              >
                <PhoneOff size={16} />
              </button>
            </Tooltip>
          </div>
        </>
      )}
    </div>
  );
}

function remoteProps(p: CallParticipant) {
  return {
    stream: p.stream,
    name: p.name,
    color: p.color,
    muted: false,
    mirror: false,
    cameraEnabled: p.cameraEnabled,
    micEnabled: p.micEnabled,
    connectionState: p.connectionState,
    isLocal: false as const,
  };
}

interface VideoTileProps {
  stream: MediaStream | null;
  name: string;
  color: string;
  muted: boolean;
  mirror: boolean;
  cameraEnabled: boolean;
  micEnabled: boolean;
  connectionState: RTCPeerConnectionState;
  isLocal: boolean;
}

function VideoTile({
  stream,
  name,
  color,
  muted,
  mirror,
  cameraEnabled,
  micEnabled,
  connectionState,
  isLocal,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const initials = useMemo(
    () =>
      name
        .replace(/\s*\(you\)\s*$/i, "")
        .split(" ")
        .map((p) => p[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() || "?",
    [name]
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      // Autoplay can be flaky on Safari without an explicit play() after srcObject changes.
      el.play().catch(() => {
        /* User may need to interact first; the call panel itself counts. */
      });
    }
  }, [stream]);

  const showVideo = stream && cameraEnabled;
  const connecting = !isLocal && connectionState !== "connected";

  return (
    <div
      className="relative aspect-video w-full overflow-hidden rounded-lg bg-ink-900 shadow-soft"
      style={{ borderTop: `3px solid ${color}` }}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        className={clsx(
          "h-full w-full object-cover",
          showVideo ? "opacity-100" : "opacity-0",
          mirror && "scale-x-[-1]"
        )}
      />
      {!showVideo && (
        <div
          className="absolute inset-0 grid place-items-center text-white"
          style={{ backgroundColor: color }}
        >
          <span className="text-2xl font-semibold tracking-wide">{initials}</span>
        </div>
      )}

      <div className="absolute inset-x-1 bottom-1 flex items-center justify-between text-[10px] text-white">
        <span className="max-w-[70%] truncate rounded bg-black/50 px-1.5 py-0.5 font-medium">
          {name}
        </span>
        <span className="flex items-center gap-1">
          {!micEnabled && (
            <span className="grid h-5 w-5 place-items-center rounded bg-red-500/80">
              <MicOff size={11} />
            </span>
          )}
        </span>
      </div>

      {connecting && (
        <div className="absolute inset-0 grid place-items-center bg-black/40 text-[10px] text-white">
          Connecting…
        </div>
      )}
    </div>
  );
}
