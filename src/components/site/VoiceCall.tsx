"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/Alert";
import { CrisisContactList } from "@/components/site/CrisisContacts";
import { detectCrisis } from "@/lib/chat/safety";
import type { CrisisContact } from "@/lib/chat/queries";

type Phase = "idle" | "connecting" | "live";
interface Line { who: "you" | "mira"; text: string }

export function VoiceCall({ crisisContacts }: { crisisContacts: CrisisContact[] }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [mode, setMode] = useState<"speaking" | "listening">("listening");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [crisis, setCrisis] = useState(false);
  const convRef = useRef<{ endSession(): Promise<void> } | null>(null);

  useEffect(() => () => void convRef.current?.endSession().catch(() => {}), []);

  async function start() {
    setError(null);
    setPhase("connecting");
    try {
      const res = await fetch("/api/voice/session", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error?.message ?? "Voice calls aren't available right now.");

      // Ask for the microphone first so a denial gives a clear message.
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        throw new Error("Microphone access is blocked. Allow it in your browser settings, or chat by text instead.");
      }

      const { Conversation } = await import("@elevenlabs/client");
      convRef.current = await Conversation.startSession({
        signedUrl: body.signedUrl,
        connectionType: "websocket",
        onConnect: () => setPhase("live"),
        onDisconnect: () => {
          convRef.current = null;
          setPhase("idle");
        },
        onModeChange: ({ mode }) => setMode(mode),
        onError: () => setError("The call had a problem and ended. You can start again or chat by text."),
        onMessage: ({ message, source }) => {
          setLines((l) => [...l.slice(-30), { who: source === "user" ? "you" : "mira", text: message }]);
          // Same safety layer as text chat: crisis wording on the caller's side shows help immediately.
          if (source === "user" && detectCrisis(message)) setCrisis(true);
        },
      });
    } catch (e) {
      convRef.current = null;
      setPhase("idle");
      setError(e instanceof Error ? e.message : "Couldn't start the call.");
    }
  }

  async function end() {
    await convRef.current?.endSession().catch(() => {});
    convRef.current = null;
    setPhase("idle");
  }

  return (
    <section aria-labelledby="voice-h" className="mt-6 rounded-2xl border border-border bg-surface p-4">
      <h2 id="voice-h" className="text-xl font-bold">Talk to Mira by voice</h2>
      <p className="mt-1 text-sm text-muted">
        Mira is an AI voice, not a therapist or an emergency service. Your browser will ask to use the microphone.
        Voice is processed by our voice provider (ElevenLabs).
      </p>
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
      {crisis && (
        <div className="mt-3">
          <Alert tone="warning" title="If you may be in danger, please get help now">
            <p className="mb-2">Contact your local emergency services, or reach out to someone you trust right now.</p>
            <CrisisContactList contacts={crisisContacts} />
          </Alert>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {phase === "idle" && <Button onClick={start}>Start voice call</Button>}
        {phase === "connecting" && <Button disabled>Connecting…</Button>}
        {phase === "live" && (
          <>
            <Button variant="secondary" onClick={end}>End call</Button>
            <span role="status" className="text-sm text-muted">{mode === "speaking" ? "Mira is speaking…" : "Listening…"}</span>
          </>
        )}
      </div>
      {lines.length > 0 && (
        <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto text-sm" aria-label="Call transcript">
          {lines.map((l, i) => (
            <li key={i}><strong>{l.who === "you" ? "You" : "Mira"}:</strong> {l.text}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
