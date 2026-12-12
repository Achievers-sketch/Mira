import type { Entitlements } from "@/lib/entitlements";
import { ERROR_SENTINEL, handleChat, type ChatStore, type ModelClient } from "@/lib/chat/service";
import { parseCommand, type InboundMessage } from "./parse";

export interface LinkRecord {
  userId: string;
  status: "pending" | "verified";
  optedOut: boolean;
  conversationId: string | null;
}

export interface WhatsAppStore {
  /** Returns true the first time a message id is seen (webhook retries return false). */
  claimEvent(messageId: string): Promise<boolean>;
  findByWaId(waId: string): Promise<LinkRecord | null>;
  /** Verifies a pending link by code hash and binds the sender's number to it. */
  completeLink(codeHash: string, waId: string): Promise<"ok" | "invalid" | "taken">;
  setOptedOut(userId: string, optedOut: boolean): Promise<void>;
  setConversation(userId: string, conversationId: string | null): Promise<void>;
  entitlements(userId: string): Promise<Entitlements>;
  crisisLines(): Promise<{ label: string; phone: string }[]>;
}

export interface HandlerDeps {
  store: WhatsAppStore;
  chatStore: ChatStore;
  model: ModelClient;
  send: (to: string, text: string) => Promise<unknown>;
  hash: (code: string) => string;
  siteUrl: string;
}

const HELP =
  "Mira on WhatsApp.\n\nJust write to me like you would in the app.\n• NEW starts a fresh conversation\n• STOP turns off messages from Mira\n• START turns them back on\n\nMira is an AI, not a therapist or an emergency service. If you may be in danger, contact your local emergency services now.";

export async function crisisBlock(store: WhatsAppStore): Promise<string> {
  const lines = await store.crisisLines().catch(() => []);
  const verified = lines.map((l) => `• ${l.label}: ${l.phone}`).join("\n");
  return (
    "\n\nIf you may be in danger, please contact your local emergency services now, or reach out to someone you trust." +
    (verified ? `\n${verified}` : "")
  );
}

/** Handles one inbound message end to end. Never throws: failures become a safe reply or silence. */
export async function handleInbound(deps: HandlerDeps, msg: InboundMessage): Promise<void> {
  const { store, send } = deps;
  const reply = (text: string) => send(msg.from, text);

  if (!(await store.claimEvent(msg.id))) return; // duplicate delivery

  if (msg.type !== "text") {
    await reply("I can only read text messages for now. Please type what you'd like to say.");
    return;
  }

  const cmd = parseCommand(msg.text);

  if (cmd.kind === "link") {
    const result = await store.completeLink(deps.hash(cmd.code), msg.from);
    if (result === "ok") {
      await reply(
        "You're connected. You can now chat with Mira here.\n\nReply STOP at any time to turn messages off. Mira is an AI, not a therapist or an emergency service.",
      );
    } else if (result === "taken") {
      await reply("That WhatsApp number is already connected to another Mira account.");
    } else {
      await reply(`That code didn't work or has expired. Open your dashboard at ${deps.siteUrl}/dashboard to get a new one.`);
    }
    return;
  }

  const link = await store.findByWaId(msg.from);
  if (!link || link.status !== "verified") {
    await reply(`This number isn't connected to a Mira account yet. Sign in at ${deps.siteUrl}/dashboard and choose "Connect WhatsApp".`);
    return;
  }

  if (cmd.kind === "stop") {
    await store.setOptedOut(link.userId, true);
    await reply("You've been unsubscribed. I won't message you here. Reply START whenever you want to talk again.");
    return;
  }
  if (cmd.kind === "start") {
    await store.setOptedOut(link.userId, false);
    await reply("Welcome back. I'm here whenever you want to talk.");
    return;
  }
  if (link.optedOut) return; // honour opt-out: say nothing until they send START

  if (cmd.kind === "help") {
    await reply(HELP);
    return;
  }
  if (cmd.kind === "new") {
    await store.setConversation(link.userId, null);
    await reply("Starting fresh. What's on your mind?");
    return;
  }

  const entitlements = await store.entitlements(link.userId);
  if (!entitlements.whatsappChat) {
    await reply(`Chatting on WhatsApp is part of Mira Plus, which isn't open yet. You can keep talking to Mira at ${deps.siteUrl}/talk.`);
    return;
  }

  const result = await handleChat(
    { store: deps.chatStore, model: deps.model },
    { id: link.userId, entitlements },
    { conversationId: link.conversationId ?? undefined, message: msg.text },
  );

  if (result.kind === "error") {
    if (result.code === "not_found") await store.setConversation(link.userId, null);
    await reply(result.message);
    return;
  }

  let text = "";
  for await (const chunk of result.stream) text += chunk;
  const failed = text.includes(ERROR_SENTINEL.trim());
  text = text.replace(ERROR_SENTINEL, "").replace(ERROR_SENTINEL.trim(), "").trim();

  if (result.conversationId !== link.conversationId) {
    await store.setConversation(link.userId, result.conversationId);
  }

  if (!text) {
    await reply("Mira couldn't reply just now. Your message wasn't counted. Please try again in a moment.");
    return;
  }
  if (failed) text += "\n\n(My reply was cut short. You can send your message again.)";
  if (result.safety === "crisis") text += await crisisBlock(store);
  await reply(text);
}
