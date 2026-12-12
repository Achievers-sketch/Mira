import "server-only";
import { SITE } from "@/config/site";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import { sendEmail } from "./email";

/**
 * Tells the Mira support inbox that someone registered. Deliberately contains NO personal data
 * (no name, no email, no chat content), only the time and a running total. Skipped silently when
 * no email provider key is configured. Never throws: signing up must not depend on it.
 */
export async function notifyNewRegistration(): Promise<void> {
  try {
    let total = "unknown";
    if (isAdminClientConfigured()) {
      const { count } = await createAdminClient().from("profiles").select("id", { count: "exact", head: true });
      if (count !== null) total = String(count);
    }
    await sendEmail({
      to: process.env.ALERT_EMAIL_TO ?? SITE.supportEmail,
      subject: "New Mira registration",
      text: `A new person registered on Mira.\nTime (UTC): ${new Date().toISOString()}\nRegistered accounts: ${total}\n\nNo personal details are included in this alert.`,
    });
  } catch (e) {
    console.error(`[mira] signup alert failed: ${e instanceof Error ? e.name : "error"}`);
  }
}

/** Internal alert (no personal data) that something needs a human follow-up. */
export async function notifyAdminInbox(subject: string, text: string): Promise<void> {
  await sendEmail({ to: process.env.ALERT_EMAIL_TO ?? SITE.supportEmail, subject, text });
}
