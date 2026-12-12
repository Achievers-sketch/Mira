import { getCurrentUser } from "@/lib/auth/dal";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import { getSignedUrl, isVoiceConfigured } from "@/lib/voice/elevenlabs";

function json(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return Response.json({ error: { code, message }, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return json(403, "forbidden", "Cross-origin requests are not allowed.");
  }
  const user = await getCurrentUser();
  if (!user) return json(401, "unauthenticated", "Please sign in to talk to Mira.");
  if (!user.entitlements.voiceCall) return json(403, "not_entitled", "Voice calls are part of Mira Plus, which isn't open yet.");
  if (!isVoiceConfigured() || !isAdminClientConfigured()) {
    return json(503, "not_configured", "Voice calls aren't switched on for this site yet.");
  }

  // Counts the call before it starts; the database enforces at most 5 per person per day.
  const { error } = await createAdminClient().from("voice_sessions").insert({ user_id: user.id });
  if (error) {
    return error.message.includes("daily_limit")
      ? json(429, "limit_reached", "You've reached today's limit of voice calls. Please try again tomorrow, or chat by text.")
      : json(500, "storage_error", "Something went wrong. Please try again.");
  }

  const signedUrl = await getSignedUrl();
  if (!signedUrl) return json(502, "provider_error", "Voice calls aren't available right now. You can chat by text instead.");
  return Response.json({ signedUrl }, { headers: { "Cache-Control": "no-store" } });
}
