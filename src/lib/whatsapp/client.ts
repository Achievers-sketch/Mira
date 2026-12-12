import "server-only";

export function isWhatsAppConfigured() {
  return Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

export interface SendResult {
  ok: boolean;
  /** "not_configured" means demo mode: nothing was sent. */
  reason?: "not_configured" | "rejected" | "network";
}

async function post(body: Record<string, unknown>): Promise<SendResult> {
  if (!isWhatsAppConfigured()) return { ok: false, reason: "not_configured" };
  const version = process.env.WHATSAPP_API_VERSION ?? "v21.0";
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      console.error(`[mira] whatsapp send rejected: status=${res.status}`);
      return { ok: false, reason: "rejected" };
    }
    return { ok: true };
  } catch (e) {
    console.error(`[mira] whatsapp send failed: ${e instanceof Error ? e.name : "error"}`);
    return { ok: false, reason: "network" };
  }
}

/** Free-form text. Only deliverable inside the 24-hour window after the person last messaged us. */
export function sendText(to: string, text: string): Promise<SendResult> {
  return post({ to, type: "text", text: { body: text, preview_url: false } });
}

/** Approved template message: the only way to start a conversation outside the 24-hour window. */
export function sendTemplate(to: string, name: string, language: string, params: string[]): Promise<SendResult> {
  return post({
    to,
    type: "template",
    template: {
      name,
      language: { code: language },
      components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }],
    },
  });
}
