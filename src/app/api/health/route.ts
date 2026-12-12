import { connection } from "next/server";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";

/**
 * Health check and keep-alive. A daily cron (vercel.json) calls it, which keeps Supabase's free tier
 * from pausing the project for inactivity. Returns only ok/not-ok: no data, no configuration detail.
 */
export async function GET() {
  await connection();
  if (!isAdminClientConfigured()) {
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const { error } = await createAdminClient().from("plans").select("id").limit(1);
    if (error) throw new Error("db");
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("[mira] health check failed: database unreachable");
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
