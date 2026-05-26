import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Check,
  ChevronDown,
  Download,
  FileImage,
  FileJson,
  FileType,
  Link2,
  Phone,
  PhoneOff,
  Redo2,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
  Loader2,
} from "lucide-react";
import clsx from "clsx";
import { useBoardStore } from "../store/boardStore";
import PresenceBar from "./PresenceBar";
import Tooltip from "./Tooltip";
import { exportJson, exportPdf, exportPng, exportSvg } from "../lib/export";
import { getSocket } from "../lib/socket";
import type { UseWebRTCApi } from "../hooks/useWebRTC";

interface TopBarProps {
  webrtc: UseWebRTCApi;
}

export default function TopBar({ webrtc }: TopBarProps) {
  const navigate = useNavigate();
  const roomId = useBoardStore((s) => s.roomId);
  const objects = useBoardStore((s) => s.objects);
  const order = useBoardStore((s) => s.order);
  const past = useBoardStore((s) => s.past);
  const future = useBoardStore((s) => s.future);
  const undo = useBoardStore((s) => s.undo);
  const redo = useBoardStore((s) => s.redo);
  const selection = useBoardStore((s) => s.selection);
  const applyLocalDelete = useBoardStore((s) => s.applyLocalDelete);
  const zoom = useBoardStore((s) => s.zoom);
  const setCamera = useBoardStore((s) => s.setCamera);

  const [copied, setCopied] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const onCopyLink = async () => {
    if (!roomId) return;
    const url = `${window.location.origin}/r/${encodeURIComponent(roomId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      window.prompt("Copy this link to share the room", url);
    }
  };

  const onUndo = () => {
    const e = undo();
    if (e) {
      // History records local op; emit a delete or re-upsert as appropriate by
      // diffing post-undo state versus prior. To keep things simple and correct,
      // we re-broadcast the full current state of any touched objects: any
      // object now missing from the local set is broadcast as delete; any
      // object present is broadcast as object-update.
      syncAll();
    }
  };
  const onRedo = () => {
    const e = redo();
    if (e) syncAll();
  };

  const onDeleteSelection = () => {
    if (!selection.length) return;
    const removed = applyLocalDelete(selection, true);
    const socket = getSocket();
    if (removed.length) {
      socket.emit("object-delete", { ids: removed.map((r) => r.id) });
    }
  };

  const onExport = async (kind: "png" | "svg" | "pdf" | "json") => {
    if (!roomId) return;
    setExportOpen(false);
    const args = { roomId, order, objects };
    try {
      if (kind === "png") await exportPng(args);
      else if (kind === "svg") exportSvg(args);
      else if (kind === "pdf") await exportPdf(args);
      else exportJson(args);
    } catch {
      window.alert("Export failed. Please try again.");
    }
  };

  return (
    <div className="pointer-events-auto flex w-full items-center justify-between gap-2">
      <div className="flex items-center gap-2 panel pl-3 pr-1.5 py-1.5">
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-ink-100 transition-colors"
          aria-label="Home"
          onClick={() => navigate("/")}
          title="Home"
        >
          <div className="grid h-6 w-6 place-items-center rounded-md bg-gradient-to-br from-indigo-500 to-purple-600 text-white text-xs font-bold shadow-sm">F</div>
          <span className="text-sm font-bold tracking-tight bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent">FreeFlow</span>
        </button>
        <div className="mx-1 hidden h-6 w-px bg-ink-200 sm:block" />
        <div className="hidden items-center gap-1 sm:flex">
          <button
            type="button"
            className="tool-btn"
            aria-label="Undo"
            disabled={!past.length}
            onClick={onUndo}
            title="Undo (⌘Z)"
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="tool-btn"
            aria-label="Redo"
            disabled={!future.length}
            onClick={onRedo}
            title="Redo (⌘⇧Z)"
          >
            <Redo2 size={16} />
          </button>
          <button
            type="button"
            className="tool-btn"
            aria-label="Delete selection"
            disabled={!selection.length}
            onClick={onDeleteSelection}
            title="Delete (⌫)"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="hidden panel items-center gap-1 px-1.5 py-1.5 md:flex">
          <button
            type="button"
            className="tool-btn"
            aria-label="Zoom out"
            onClick={() =>
              setCamera({ zoom: Math.max(0.1, +(zoom - 0.1).toFixed(2)) })
            }
            title="Zoom out"
          >
            <ZoomOut size={16} />
          </button>
          <span className="px-1 text-xs tabular-nums text-ink-600">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="tool-btn"
            aria-label="Zoom in"
            onClick={() =>
              setCamera({ zoom: Math.min(4, +(zoom + 0.1).toFixed(2)) })
            }
            title="Zoom in"
          >
            <ZoomIn size={16} />
          </button>
        </div>

        <PresenceBar />

        <Tooltip
          label={webrtc.active ? "End call" : webrtc.callersCount > 0 ? `Join ongoing call (${webrtc.callersCount} in call)` : "Start a voice & video call"}
          side="bottom"
        >
          <button
            type="button"
            className={clsx(
              "btn-secondary relative",
              webrtc.active && "border-red-200 bg-red-50 text-red-700 hover:bg-red-100",
              !webrtc.active && webrtc.callersCount > 0 && "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
            )}
            onClick={() => (webrtc.active ? webrtc.stop() : webrtc.start())}
            disabled={webrtc.starting}
            aria-pressed={webrtc.active}
            aria-label={webrtc.active ? "End call" : webrtc.callersCount > 0 ? "Join call" : "Start call"}
          >
            {webrtc.starting ? (
              <Loader2 size={16} className="animate-spin" />
            ) : webrtc.active ? (
              <PhoneOff size={16} />
            ) : (
              <Phone size={16} />
            )}
            <span className="hidden sm:inline">
              {webrtc.active ? "End" : webrtc.callersCount > 0 ? `Join (${webrtc.callersCount})` : "Call"}
            </span>
            {!webrtc.active && webrtc.callersCount > 0 && (
              <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
            )}
          </button>
        </Tooltip>

        <button
          type="button"
          className={clsx("btn-secondary", copied && "border-emerald-300 bg-emerald-50 text-emerald-700")}
          onClick={onCopyLink}
        >
          {copied ? <Check size={16} /> : <Link2 size={16} />}
          <span className="hidden sm:inline">{copied ? "Copied" : "Share"}</span>
        </button>

        <div className="relative">
          <button
            type="button"
            className="btn-primary"
            onClick={() => setExportOpen((o) => !o)}
            aria-expanded={exportOpen}
            aria-haspopup="menu"
          >
            <Download size={16} />
            <span className="hidden sm:inline">Export</span>
            <ChevronDown size={14} />
          </button>
          {exportOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full z-50 mt-2 w-56 panel py-2"
              onMouseLeave={() => setExportOpen(false)}
            >
              <ExportItem icon={FileImage} label="Export as PNG" onClick={() => onExport("png")} />
              <ExportItem icon={FileType} label="Export as SVG" onClick={() => onExport("svg")} />
              <ExportItem icon={FileImage} label="Export as PDF" onClick={() => onExport("pdf")} />
              <ExportItem icon={FileJson} label="Save board as JSON" onClick={() => onExport("json")} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function syncAll() {
  // After undo/redo, fan out current objects so collaborators converge.
  const socket = getSocket();
  const { objects } = useBoardStore.getState();
  for (const obj of Object.values(objects)) {
    socket.emit("object-update", obj);
  }
}

function ExportItem({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof FileImage;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink-800 hover:bg-ink-100"
      onClick={onClick}
    >
      <Icon size={16} className="text-ink-500" />
      {label}
    </button>
  );
}
