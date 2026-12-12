import { after, connection } from "next/server";
import { isAiConfigured, createModelClient } from "@/lib/ai/provider";
import { createChatStore } from "@/lib/chat/store";
import { isAdminClientConfigured } from "@/lib/supabase/admin";
import { sendText } from "@/lib/whatsapp/client";
import { handleInbound } from "@/lib/whatsapp/handler";
import { parseInbound, splitForWhatsApp } from "@/lib/whatsapp/parse";
import { hashLinkCode, verifySignature } from "@/lib/whatsapp/signature";
import { createWhatsAppStore } from "@/lib/whatsapp/store";

export const maxDuration = 60;

/** Meta's one-time webhook verification handshake. */
export async function GET(request: Request) {
  await connection();
  const q = new URL(request.url).searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(request: Request) {
  await connection();
  const secret = process.env.WHATSAPP_APP_SECRET;
  const raw = await request.text();

  // Authenticity: only Meta (who knows the app secret) can produce a valid signature.
  if (!secret || !verifySignature(raw, request.headers.get("x-hub-signature-256"), secret)) {
    return new Response("Forbidden", { status: 403 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  const messages = parseInbound(payload);
  if (messages.length === 0) return new Response("ok", { status: 200 }); // delivery receipts etc.

  if (!isAdminClientConfigured() || !isAiConfigured()) {
    console.error("[mira] whatsapp inbound ignored: server not fully configured");
    return new Response("ok", { status: 200 });
  }

  // Answer Meta immediately (it retries slow responses); do the work after the response is sent.
  after(async () => {
    const deps = {
      store: createWhatsAppStore(),
      chatStore: createChatStore(),
      model: createModelClient(),
      hash: (code: string) => hashLinkCode(code, secret),
      siteUrl: process.env.NEXT_PUBLIC_APP_URL ?? "",
      send: async () => {},
    };
    for (const msg of messages) {
      const send = async (to: string, text: string) => {
        for (const part of splitForWhatsApp(text)) await sendText(to, part);
      };
      try {
        await handleInbound({ ...deps, send }, msg);
      } catch (e) {
        console.error(`[mira] whatsapp handler failed: ${e instanceof Error ? e.name : "error"}`);
      }
    }
  });
  return new Response("ok", { status: 200 });
}
