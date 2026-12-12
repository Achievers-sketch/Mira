"use client";

import { useActionState } from "react";
import { startWhatsAppLink, unlinkWhatsApp, type WhatsAppLinkState } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Alert } from "@/components/ui/Alert";

export function WhatsAppCard({
  entitled,
  configured,
  linked,
}: {
  entitled: boolean;
  configured: boolean;
  linked: { last4: string | null; optedOut: boolean } | null;
}) {
  const [state, action, pending] = useActionState<WhatsAppLinkState, FormData>(
    () => startWhatsAppLink(),
    {},
  );

  return (
    <Card className="mt-4">
      <h2 className="text-xl font-bold">Chat with Mira on WhatsApp</h2>

      {!entitled ? (
        <p className="mt-2 text-muted">Part of Mira Plus, which is coming soon.</p>
      ) : !configured ? (
        <p className="mt-2 text-muted">WhatsApp isn&apos;t switched on for this site yet.</p>
      ) : linked ? (
        <>
          <p className="mt-2 text-muted">
            Connected to the number ending in <strong>{linked.last4 ?? "••••"}</strong>.
            {linked.optedOut ? " Messages are turned off. Send START on WhatsApp to turn them back on." : ""}
          </p>
          <p className="mt-1 text-sm text-muted">Send STOP on WhatsApp any time to turn messages off.</p>
          <form action={unlinkWhatsApp} className="mt-3">
            <Button type="submit" variant="secondary">Disconnect WhatsApp</Button>
          </form>
        </>
      ) : (
        <>
          <p className="mt-2 text-muted">
            Talk to Mira from WhatsApp. You&apos;ll send a one-time code from your own number so we know it&apos;s yours.
            Messages are handled by Mira&apos;s AI, which is not a therapist or an emergency service.
          </p>
          {state.message && <div className="mt-3"><Alert tone="warning">{state.message}</Alert></div>}
          {state.code ? (
            <div className="mt-3 space-y-2" role="status">
              <p>
                Tap the button to open WhatsApp with your code filled in, then press send. It expires in{" "}
                {state.expiresInMinutes} minutes.
              </p>
              <a
                href={state.waLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-full bg-brand px-6 font-semibold text-on-brand"
              >
                Open WhatsApp
              </a>
              <p className="text-sm text-muted">Or send this message yourself: <code>LINK {state.code}</code></p>
            </div>
          ) : (
            <form action={action} className="mt-3">
              <Button type="submit" disabled={pending}>{pending ? "Preparing…" : "Connect WhatsApp"}</Button>
            </form>
          )}
        </>
      )}
    </Card>
  );
}
