import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveEntitlements, type Entitlements } from "./index";

/** Loads what a user may do. Works with the user's own client (RLS) or the admin client. */
export async function loadEntitlements(db: SupabaseClient, userId: string): Promise<Entitlements> {
  const [sub, freePlan] = await Promise.all([
    db.from("subscriptions").select("plan_id,status").eq("user_id", userId).eq("status", "active").maybeSingle(),
    db
      .from("plans")
      .select("id,active,monthly_ai_message_limit,monthly_human_sessions")
      .eq("id", "free")
      .maybeSingle(),
  ]);
  const planRow = sub.data
    ? (
        await db
          .from("plans")
          .select("id,active,monthly_ai_message_limit,monthly_human_sessions")
          .eq("id", sub.data.plan_id)
          .maybeSingle()
      ).data
    : null;
  return resolveEntitlements(sub.data ?? null, planRow ?? null, freePlan.data ?? null);
}
