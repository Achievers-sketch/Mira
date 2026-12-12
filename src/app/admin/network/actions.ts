"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseContactLines, normalizeNumber } from "@/lib/network/contacts";

export interface AdminState {
  ok?: boolean;
  message?: string;
}

/** Bulk-adds supporters. The administrator confirms each person agreed to be contacted by Mira on WhatsApp. */
export async function importContacts(_prev: AdminState, fd: FormData): Promise<AdminState> {
  const admin = await requireRole("admin");
  if (fd.get("confirm") !== "on") {
    return { message: "Please confirm these people have agreed to be contacted and have been verified." };
  }
  const { valid, errors } = parseContactLines(String(fd.get("lines") ?? ""));
  if (valid.length === 0) {
    return { message: errors.length ? `Nothing imported. Line ${errors[0].line}: ${errors[0].message}` : "Paste at least one line." };
  }
  const now = new Date().toISOString();
  const { error } = await createAdminClient()
    .from("support_contacts")
    .upsert(
      valid.map((c) => ({
        kind: c.kind,
        display_name: c.displayName,
        whatsapp_e164: c.whatsapp,
        languages: c.languages,
        active: true,
        contact_consent_at: now,
        verified_by: admin.id,
        verified_at: now,
      })),
      { onConflict: "whatsapp_e164", ignoreDuplicates: true },
    );
  if (error) return { message: "The import failed. Nothing was saved." };
  revalidatePath("/admin/network");
  return {
    ok: true,
    message: `Imported ${valid.length} supporter${valid.length === 1 ? "" : "s"}${errors.length ? `. Skipped ${errors.length} line(s), starting with line ${errors[0].line}: ${errors[0].message}` : "."}`,
  };
}

export async function setContactActive(fd: FormData) {
  await requireRole("admin");
  const id = z.string().uuid().safeParse(fd.get("id"));
  if (!id.success) return;
  await createAdminClient().from("support_contacts").update({ active: fd.get("active") === "yes" }).eq("id", id.data);
  revalidatePath("/admin/network");
}

const orgSchema = z.object({
  id: z.string().uuid(),
  city: z.string().trim().max(80),
  description: z.string().trim().max(500),
  referralEmail: z.union([z.literal(""), z.string().trim().toLowerCase().email().max(254)]),
  referralWhatsapp: z.string().trim().max(30),
  status: z.enum(["coming_soon", "active"]),
});

/** Updates a partner organisation. Going "active" needs a referral contact and records who verified it. */
export async function updateOrganization(_prev: AdminState, fd: FormData): Promise<AdminState> {
  const admin = await requireRole("admin");
  const parsed = orgSchema.safeParse({
    id: fd.get("id"),
    city: fd.get("city") ?? "",
    description: fd.get("description") ?? "",
    referralEmail: fd.get("referralEmail") ?? "",
    referralWhatsapp: fd.get("referralWhatsapp") ?? "",
    status: fd.get("status"),
  });
  if (!parsed.success) return { message: "Please check the details (a valid email, and a status)." };
  const d = parsed.data;
  const wa = d.referralWhatsapp ? normalizeNumber(d.referralWhatsapp) : null;
  if (d.referralWhatsapp && !wa) return { message: "That WhatsApp number isn't valid." };
  if (d.status === "active" && !d.referralEmail && !wa) {
    return { message: "Add a referral email or WhatsApp number before opening referrals." };
  }
  const { error } = await createAdminClient()
    .from("organizations")
    .update({
      city: d.city || null,
      description: d.description || null,
      referral_email: d.referralEmail || null,
      referral_whatsapp_e164: wa,
      status: d.status,
      ...(d.status === "active" ? { verified_by: admin.id, verified_at: new Date().toISOString() } : {}),
    })
    .eq("id", d.id);
  if (error) return { message: "We couldn't save that." };
  revalidatePath("/admin/network");
  revalidatePath("/professionals");
  return { ok: true, message: "Saved." };
}
