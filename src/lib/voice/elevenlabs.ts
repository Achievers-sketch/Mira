import "server-only";

export function isVoiceConfigured() {
  return Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_AGENT_ID);
}

/**
 * Asks ElevenLabs for a short-lived signed URL so the browser can start a call with our agent
 * without ever seeing the API key. Returns null on any failure.
 */
export async function getSignedUrl(): Promise<string | null> {
  if (!isVoiceConfigured()) return null;
  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(process.env.ELEVENLABS_AGENT_ID!)}`,
      { headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, signal: AbortSignal.timeout(10000), cache: "no-store" },
    );
    if (!res.ok) {
      console.error(`[mira] elevenlabs signed url failed: status=${res.status}`);
      return null;
    }
    const body = (await res.json()) as { signed_url?: unknown };
    return typeof body.signed_url === "string" && body.signed_url.startsWith("wss://") ? body.signed_url : null;
  } catch (e) {
    console.error(`[mira] elevenlabs signed url failed: ${e instanceof Error ? e.name : "error"}`);
    return null;
  }
}
