export interface InboundMessage {
  id: string;
  /** Sender's WhatsApp id: digits only, country code first (no "+"). */
  from: string;
  type: string;
  text: string;
}

/** Extracts inbound messages from Meta's webhook payload. Ignores statuses and unknown shapes. */
export function parseInbound(payload: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  const entries = (payload as { entry?: unknown })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const messages = (change as { value?: { messages?: unknown } })?.value?.messages;
      if (!Array.isArray(messages)) continue;
      for (const m of messages) {
        const msg = m as { id?: unknown; from?: unknown; type?: unknown; text?: { body?: unknown } };
        if (typeof msg.id !== "string" || typeof msg.from !== "string" || !/^[0-9]{8,15}$/.test(msg.from)) continue;
        const type = typeof msg.type === "string" ? msg.type : "unknown";
        const text = type === "text" && typeof msg.text?.body === "string" ? msg.text.body : "";
        out.push({ id: msg.id, from: msg.from, type, text });
      }
    }
  }
  return out;
}

export type Command =
  | { kind: "link"; code: string }
  | { kind: "stop" | "start" | "new" | "help" }
  | { kind: "chat" };

export function parseCommand(text: string): Command {
  const t = text.trim();
  const link = /^link\s+([A-Za-z0-9]{8})$/i.exec(t);
  if (link) return { kind: "link", code: link[1].toUpperCase() };
  const word = t.toLowerCase().replace(/[^a-z]/g, "");
  if (["stop", "unsubscribe", "cancel", "optout"].includes(word)) return { kind: "stop" };
  if (["start", "subscribe", "optin"].includes(word)) return { kind: "start" };
  if (word === "new" || word === "newchat") return { kind: "new" };
  if (word === "help" || word === "menu") return { kind: "help" };
  return { kind: "chat" };
}

/** WhatsApp text messages are capped at 4096 characters; split on paragraph/space boundaries. */
export function splitForWhatsApp(text: string, max = 3500): string[] {
  const clean = text.trim();
  if (clean.length <= max) return clean ? [clean] : [];
  const parts: string[] = [];
  let rest = clean;
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n\n", max);
    if (cut < max / 2) cut = rest.lastIndexOf(" ", max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}
