import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Sparkles, Users, Pencil, Loader2, Video, Layers, Share2, Zap } from "lucide-react";
import { loadIdentity, saveIdentity, type Identity } from "../lib/auth";
import { getServerHttpUrl } from "../lib/socket";
import { colorFromSeed } from "../lib/colors";

export default function HomePage() {
  const navigate = useNavigate();
  const [identity, setIdentity] = useState<Identity>(() => loadIdentity());
  const [name, setName] = useState(identity.name);
  const [joinId, setJoinId] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.body.classList.remove("collab-board-active");
  }, []);

  const accent = useMemo(() => colorFromSeed(identity.localId), [identity.localId]);

  const persistName = (nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed) return identity;
    const updated = saveIdentity({
      name: trimmed,
      avatar: trimmed
        .split(" ")
        .map((p) => p[0])
        .join("")
        .slice(0, 2)
        .toUpperCase(),
    });
    setIdentity(updated);
    return updated;
  };

  const onCreate = async () => {
    setError(null);
    persistName(name);
    setIsCreating(true);
    try {
      const res = await fetch(getServerHttpUrl("/api/rooms"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("create-failed");
      const data = (await res.json()) as { roomId: string };
      navigate(`/r/${encodeURIComponent(data.roomId)}`);
    } catch {
      setError("Couldn't create a room. Please try again.");
    } finally {
      setIsCreating(false);
    }
  };

  const onJoin = async () => {
    setError(null);
    const id = joinId.trim();
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
      setError("Room codes must be 4–64 letters, numbers, or dashes.");
      return;
    }
    persistName(name);
    setIsJoining(true);
    try {
      const res = await fetch(
        getServerHttpUrl(`/api/rooms/${encodeURIComponent(id)}/exists`)
      );
      if (!res.ok) throw new Error("lookup-failed");
      const data = (await res.json()) as { exists: boolean };
      if (!data.exists) {
        setError("That room doesn't exist yet — try creating one.");
        return;
      }
      navigate(`/r/${encodeURIComponent(id)}`);
    } catch {
      setError("Couldn't reach the server. Please try again.");
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden">
      {/* Decorative gradient backdrop */}
      <div
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(900px 500px at 12% 0%, rgba(99,102,241,0.18), transparent 60%), radial-gradient(700px 500px at 88% 0%, rgba(34,211,238,0.18), transparent 60%), linear-gradient(180deg, #f8fafc, #eef2ff 100%)",
        }}
      />

      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-soft">
            <Pencil size={18} />
          </div>
          <div className="text-lg font-bold tracking-tight bg-gradient-to-r from-indigo-500 to-purple-600 bg-clip-text text-transparent">FreeFlow</div>
        </div>
        <div className="hidden items-center gap-2 text-sm text-ink-600 sm:flex">
          <Sparkles size={16} className="text-indigo-500" />
          Live, multiplayer, infinite canvas
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 pb-20 pt-6">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-16">
          <section className="animate-slide-up">
            <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
              A whiteboard your whole team
              <br />
              <span className="bg-gradient-to-r from-indigo-600 to-cyan-500 bg-clip-text text-transparent">
                can think on, together.
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-base text-ink-600 sm:text-lg">
              Sketch, diagram, and brainstorm in real time. Instant rooms, no
              install, infinite canvas. Share a link and you're collaborating.
            </p>

            <ul className="mt-8 grid gap-3 text-sm text-ink-700 sm:grid-cols-2">
              <li className="flex items-center gap-2">
                <Users size={16} className="text-indigo-500" /> Live cursors & presence
              </li>
              <li className="flex items-center gap-2">
                <Pencil size={16} className="text-indigo-500" /> Pencil, shapes, sticky notes
              </li>
              <li className="flex items-center gap-2">
                <Video size={16} className="text-indigo-500" /> Built-in video calling
              </li>
              <li className="flex items-center gap-2">
                <Share2 size={16} className="text-indigo-500" /> Share via room link
              </li>
              <li className="flex items-center gap-2">
                <Sparkles size={16} className="text-indigo-500" /> Undo, autosave, export
              </li>
              <li className="flex items-center gap-2">
                <Layers size={16} className="text-indigo-500" /> Infinite zoomable canvas
              </li>
            </ul>
          </section>

          <section className="panel animate-fade-in p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <div
                className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white"
                style={{ backgroundColor: accent }}
              >
                <span className="text-lg font-semibold">
                  {(identity.name[0] ?? "?").toUpperCase()}
                </span>
              </div>
              <div className="flex-1">
                <label className="text-xs font-medium uppercase tracking-wide text-ink-500">
                  Display name
                </label>
                <input
                  className="input mt-1"
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => persistName(name)}
                  placeholder="Your name"
                  aria-label="Your display name"
                />
              </div>
            </div>

            <div className="my-6 h-px bg-ink-200" />

            <div className="space-y-3">
              <button
                type="button"
                className="btn-primary w-full justify-center"
                onClick={onCreate}
                disabled={isCreating || !name.trim()}
              >
                {isCreating ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Sparkles size={16} />
                )}
                Start a new board
              </button>

              <div className="relative my-2">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-ink-200" />
                </div>
                <div className="relative flex justify-center">
                  <span className="bg-white px-2 text-xs uppercase tracking-wide text-ink-400">
                    or join an existing
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  className="input"
                  placeholder="Paste a room code…"
                  value={joinId}
                  onChange={(e) => setJoinId(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onJoin();
                  }}
                  aria-label="Room code"
                  maxLength={64}
                />
                <button
                  type="button"
                  className="btn-secondary justify-center sm:w-32"
                  onClick={onJoin}
                  disabled={isJoining || !joinId.trim() || !name.trim()}
                >
                  {isJoining ? <Loader2 size={16} className="animate-spin" /> : "Join"}
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {error}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Feature highlights section */}
        <section className="mt-24 animate-fade-in">
          <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">
            Everything you need to collaborate
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-center text-ink-500">
            FreeFlow combines a powerful whiteboard with real-time communication so your team stays in sync.
          </p>

          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <FeatureCard
              icon={<Video size={24} className="text-indigo-500" />}
              title="Video & Voice Calls"
              description="Jump on a call without leaving the board. See your teammates face-to-face while you sketch ideas together."
            />
            <FeatureCard
              icon={<Users size={24} className="text-indigo-500" />}
              title="Real-time Presence"
              description="See who's online, follow their cursors, and watch edits appear live. Collaboration feels instant."
            />
            <FeatureCard
              icon={<Pencil size={24} className="text-indigo-500" />}
              title="Rich Drawing Tools"
              description="Freehand pencil, rectangles, ellipses, arrows, text, and sticky notes — everything you need to express ideas."
            />
            <FeatureCard
              icon={<Layers size={24} className="text-indigo-500" />}
              title="Infinite Canvas"
              description="Zoom in for detail, zoom out for the big picture. No edges, no limits — just endless space to think."
            />
            <FeatureCard
              icon={<Share2 size={24} className="text-indigo-500" />}
              title="One-click Sharing"
              description="Copy a room link and send it. No accounts required — anyone with the link can join instantly."
            />
            <FeatureCard
              icon={<Zap size={24} className="text-indigo-500" />}
              title="Lightning Fast"
              description="Optimized rendering, minimal latency, and smart syncing keep everything buttery smooth."
            />
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl px-6 pb-10 text-center text-xs text-ink-400">
        Built with React, Tailwind, Zustand, and Socket.IO.
      </footer>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="panel p-6 transition-shadow hover:shadow-md">
      <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-ink-800">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-500">{description}</p>
    </div>
  );
}
