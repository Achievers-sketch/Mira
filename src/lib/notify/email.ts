import "server-only";

export interface EmailResult {
  ok: boolean;
  reason?: "not_configured" | "rejected" | "network";
}

/** Sends a plain-text email through Resend. Skipped (not_configured) when no API key is set. Never throws. */
export async function sendEmail(args: { to: string; subject: string; text: string }): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, reason: "not_configured" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.ALERT_EMAIL_FROM ?? "Mira <onboarding@resend.dev>",
        to: [args.to],
        subject: args.subject,
        text: args.text,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error(`[mira] email failed: status=${res.status}`);
      return { ok: false, reason: "rejected" };
    }
    return { ok: true };
  } catch (e) {
    console.error(`[mira] email failed: ${e instanceof Error ? e.name : "error"}`);
    return { ok: false, reason: "network" };
  }
}
