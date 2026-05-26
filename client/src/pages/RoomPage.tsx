import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { loadIdentity } from "../lib/auth";
import { useRoomConnection } from "../hooks/useRoomConnection";
import Whiteboard from "../components/Whiteboard";

export default function RoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const [identity] = useState(() => loadIdentity());

  useEffect(() => {
    document.body.classList.add("collab-board-active");
    return () => {
      document.body.classList.remove("collab-board-active");
    };
  }, []);

  const valid = !!roomId && /^[a-zA-Z0-9_-]{4,64}$/.test(roomId);

  const { status, error } = useRoomConnection(valid ? roomId : null, identity);

  if (!valid) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="panel max-w-md p-6 text-center">
          <h1 className="text-xl font-semibold">Invalid room link</h1>
          <p className="mt-2 text-sm text-ink-500">
            This link doesn't look right. Please double-check it or start a new
            board.
          </p>
          <button
            className="btn-primary mt-5"
            type="button"
            onClick={() => navigate("/")}
          >
            Back to home
          </button>
        </div>
      </div>
    );
  }

  if (status === "connecting" || status === "idle") {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="panel flex max-w-sm flex-col items-center p-8 text-center">
          <Loader2 className="animate-spin text-ink-500" />
          <p className="mt-3 text-sm text-ink-500">Connecting to your room…</p>
        </div>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="panel max-w-md p-6 text-center">
          <h1 className="text-xl font-semibold">Couldn't join the room</h1>
          <p className="mt-2 text-sm text-ink-500">
            {error ?? "Please check your connection and try again."}
          </p>
          <button
            className="btn-primary mt-5"
            type="button"
            onClick={() => navigate("/")}
          >
            Back to home
          </button>
        </div>
      </div>
    );
  }

  return <Whiteboard />;
}
