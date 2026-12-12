"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/dal";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import { notifyAdminInbox } from "@/lib/notify/signup";
import { sendEmail } from "@/lib/notify/email";
import { sendTemplate } from "@/lib/whatsapp/client";

export interface RequestState {
  ok?: boolean;
  message?: string;
}

const consentNote = z.object({
  id: z.string().uuid(),
  note: z.string().trim().max(500).optional(),
  consent: z.literal("on", { message: "Please confirm you agree to share this." }),
});

function firstName(display: string, email: string | null) {
  return (display.trim().split(/\s+/)[0] || email?.split("@")[0] || "A Mira user").slice(0, 40);
}

/** Tier 2: ask a verified peer supporter or mentor to reach out on WhatsApp. */
export async function requestContact(_prev: RequestState, fd: FormData): Promise<RequestState> {
  const user = await requireUser();
  if (!user.entitlements.supportContacts) return { message: "This is part of Mira Plus, which isn't open yet." };
  if (!isAdminClientConfigured()) return { message: "This isn't switched on for this site yet." };

  const parsed = consentNote.safeParse({ id: fd.get("id"), note: fd.get("note") ?? "", consent: fd.get("consent") });
  if (!parsed.success) return { message: parsed.error.issues[0]?.message ?? "Please check the form." };
  const note = (parsed.data.note ?? "").slice(0, 300);

  const db = createAdminClient();
  const { data: contact } = await db
    .from("support_contacts")
    .select("id,display_name,whatsapp_e164")
    .eq("id", parsed.data.id)
    .eq("active", true)
    .not("verified_at", "is", null)
    .not("contact_consent_at", "is", null)
    .maybeSingle();
  if (!contact) return { message: "That supporter isn't available right now." };

  const { data: row, error } = await db
    .from("contact_requests")
    .insert({ user_id: user.id, contact_id: contact.id, note: note || null, shared_consent: true })
    .select("id")
    .single();
  if (error || !row) {
    return {
      message: error?.message.includes("daily_limit")
        ? "You've sent 5 requests today. Please try again tomorrow."
        : "We couldn't send your request. Please try again.",
    };
  }

  // Shared with the supporter, with the user's consent: first name and the optional note only.
  const template = process.env.WHATSAPP_TEMPLATE_CONTACT_REQUEST;
  let status: "sent" | "queued" | "failed" = "queued";
  if (template) {
    const r = await sendTemplate(contact.whatsapp_e164, template, process.env.WHATSAPP_TEMPLATE_LANG ?? "en", [
      firstName(user.displayName, user.email),
      note || "(no note)",
    ]);
    status = r.ok ? "sent" : r.reason === "not_configured" ? "queued" : "failed";
  }
  await db.from("contact_requests").update({ status }).eq("id", row.id);
  if (status !== "sent") {
    await notifyAdminInbox("Mira: a supporter request needs follow-up", `Request ${row.id} is "${status}". Open the admin tools to follow up. No personal details are included here.`);
  }
  revalidatePath("/support");
  return {
    ok: true,
    message:
      status === "sent"
        ? "Your request was sent. They'll reach out to you on WhatsApp if they can."
        : "Your request was received. We'll pass it on and follow up with you.",
  };
}

/** Tier 3: ask a partner organisation (such as FUTA Hospital) to contact you. */
export async function requestReferral(_prev: RequestState, fd: FormData): Promise<RequestState> {
  const user = await requireUser();
  if (!user.entitlements.partnerOrganizations) return { message: "This is part of Mira Pro, which isn't open yet." };
  if (!isAdminClientConfigured()) return { message: "This isn't switched on for this site yet." };

  const parsed = consentNote.safeParse({ id: fd.get("id"), note: fd.get("note") ?? "", consent: fd.get("consent") });
  if (!parsed.success) return { message: parsed.error.issues[0]?.message ?? "Please check the form." };
  const note = (parsed.data.note ?? "").slice(0, 500);

  const db = createAdminClient();
  const { data: org } = await db
    .from("organizations")
    .select("id,name,referral_email")
    .eq("id", parsed.data.id)
    .eq("active", true)
    .eq("status", "active")
    .maybeSingle();
  if (!org) return { message: "This organisation isn't accepting referrals yet." };

  const { data: row, error } = await db
    .from("referrals")
    .insert({ user_id: user.id, organization_id: org.id, note: note || null, shared_consent: true })
    .select("id")
    .single();
  if (error || !row) {
    return {
      message: error?.message.includes("daily_limit")
        ? "You've sent 3 referrals today. Please try again tomorrow."
        : "We couldn't send your referral. Please try again.",
    };
  }

  // Shared with the organisation, with the user's consent: name, email and the optional note.
  let status: "sent" | "queued" | "failed" = "queued";
  if (org.referral_email) {
    const r = await sendEmail({
      to: org.referral_email,
      subject: `New referral from Mira (${row.id.slice(0, 8)})`,
      text: `A person has asked ${org.name} to contact them through Mira, and agreed to share these details.\n\nName: ${user.displayName || "(not given)"}\nEmail: ${user.email ?? "(none)"}\nNote: ${note || "(none)"}\n\nMira is an AI wellbeing service and is not an emergency service.`,
    });
    status = r.ok ? "sent" : r.reason === "not_configured" ? "queued" : "failed";
  }
  await db.from("referrals").update({ status }).eq("id", row.id);
  if (status !== "sent") {
    await notifyAdminInbox("Mira: a partner referral needs follow-up", `Referral ${row.id} to ${org.name} is "${status}". Open the admin tools to follow up. No personal details are included here.`);
  }
  revalidatePath("/professionals");
  return {
    ok: true,
    message: `Your details were passed to ${org.name}${status === "sent" ? "." : ". We'll confirm once they've received them."}`,
  };
}
