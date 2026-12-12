"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import { hashLinkCode, newLinkCode } from "@/lib/whatsapp/signature";

/** Turns the user's research consent on or off. RLS limits this to their own profile row. */
export async function setResearchConsent(formData: FormData) {
  const user = await requireUser();
  const supabase = await createClient();
  await supabase
    .from("profiles")
    .update({ research_consent: formData.get("consent") === "yes" })
    .eq("id", user.id);
  revalidatePath("/dashboard");
}

export interface WhatsAppLinkState {
  message?: string;
  code?: string;
  waLink?: string;
  expiresInMinutes?: number;
}

const LINK_TTL_MINUTES = 15;

/** Creates a one-time code. The person proves they own the number by sending it from WhatsApp. */
export async function startWhatsAppLink(): Promise<WhatsAppLinkState> {
  const user = await requireUser();
  if (!user.entitlements.whatsappChat) return { message: "WhatsApp chat is part of Mira Plus, which isn't open yet." };

  const secret = process.env.WHATSAPP_APP_SECRET;
  const business = (process.env.WHATSAPP_BUSINESS_NUMBER ?? "").replace(/\D/g, "");
  if (!secret || !business || !isAdminClientConfigured()) {
    return { message: "WhatsApp isn't switched on for this site yet." };
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("whatsapp_links")
    .select("status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (existing?.status === "verified") return { message: "Your WhatsApp is already connected." };

  const code = newLinkCode((n) => crypto.getRandomValues(new Uint8Array(n)));
  const { error } = await admin.from("whatsapp_links").upsert(
    {
      user_id: user.id,
      status: "pending",
      code_hash: hashLinkCode(code, secret),
      code_expires_at: new Date(Date.now() + LINK_TTL_MINUTES * 60_000).toISOString(),
    },
    { onConflict: "user_id" },
  );
  if (error) return { message: "We couldn't start the connection. Please try again." };

  return {
    code,
    expiresInMinutes: LINK_TTL_MINUTES,
    waLink: `https://wa.me/${business}?text=${encodeURIComponent(`LINK ${code}`)}`,
  };
}

/** Disconnects WhatsApp. RLS limits this to the user's own row. */
export async function unlinkWhatsApp() {
  await requireUser();
  const supabase = await createClient();
  await supabase.from("whatsapp_links").delete().neq("user_id", "00000000-0000-0000-0000-000000000000") /* RLS restricts to own row */;
  revalidatePath("/dashboard");
}
