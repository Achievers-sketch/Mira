import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadEntitlements } from "@/lib/entitlements/load";
import type { WhatsAppStore } from "./handler";

export function createWhatsAppStore(): WhatsAppStore {
  const db = createAdminClient();
  return {
    async claimEvent(messageId) {
      const { error } = await db.from("whatsapp_events").insert({ message_id: messageId });
      if (!error) return true;
      if (error.code === "23505") return false; // already processed
      throw new Error("event claim failed");
    },
    async findByWaId(waId) {
      const { data } = await db
        .from("whatsapp_links")
        .select("user_id,status,opted_out_at,opted_in_at,conversation_id")
        .eq("wa_id", waId)
        .maybeSingle();
      if (!data) return null;
      const optedOut = Boolean(data.opted_out_at) && (!data.opted_in_at || data.opted_out_at >= data.opted_in_at);
      return {
        userId: data.user_id,
        status: data.status as "pending" | "verified",
        optedOut,
        conversationId: data.conversation_id,
      };
    },
    async completeLink(codeHash, waId) {
      const { data: row } = await db
        .from("whatsapp_links")
        .select("id,user_id,code_expires_at")
        .eq("code_hash", codeHash)
        .eq("status", "pending")
        .maybeSingle();
      if (!row || !row.code_expires_at || new Date(row.code_expires_at) < new Date()) return "invalid";

      const { data: existing } = await db.from("whatsapp_links").select("user_id").eq("wa_id", waId).maybeSingle();
      if (existing && existing.user_id !== row.user_id) return "taken";

      const now = new Date().toISOString();
      const { error } = await db
        .from("whatsapp_links")
        .update({
          status: "verified",
          wa_id: waId,
          wa_last4: waId.slice(-4),
          code_hash: null,
          code_expires_at: null,
          opted_in_at: now,
          opted_out_at: null,
          verified_at: now,
        })
        .eq("id", row.id);
      if (error) return error.code === "23505" ? "taken" : "invalid";
      return "ok";
    },
    async setOptedOut(userId, optedOut) {
      const now = new Date().toISOString();
      await db
        .from("whatsapp_links")
        .update(optedOut ? { opted_out_at: now } : { opted_in_at: now, opted_out_at: null })
        .eq("user_id", userId);
    },
    async setConversation(userId, conversationId) {
      await db.from("whatsapp_links").update({ conversation_id: conversationId }).eq("user_id", userId);
    },
    entitlements: (userId) => loadEntitlements(db, userId),
    async crisisLines() {
      const { data } = await db
        .from("crisis_contacts")
        .select("label,phone")
        .eq("active", true)
        .not("verified_at", "is", null)
        .order("label");
      return data ?? [];
    },
  };
}
