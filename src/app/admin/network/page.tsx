import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import { ImportContactsForm, OrganizationForm } from "@/components/site/AdminForms";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/Alert";
import { Spinner } from "@/components/ui/Spinner";
import { setContactActive } from "./actions";

export const metadata: Metadata = { title: "Network admin", robots: { index: false } };

export default function Page() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-extrabold">Supporters and partners</h1>
      <Suspense fallback={<div className="mt-6"><Spinner label="Loading" /></div>}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  await requireRole("admin");
  if (!isAdminClientConfigured()) {
    return <Alert tone="warning" title="Not configured">The service-role key is missing on this deployment.</Alert>;
  }
  const db = createAdminClient();
  const [contacts, orgs, queuedC, queuedR] = await Promise.all([
    db.from("support_contacts").select("id,kind,display_name,whatsapp_e164,active").order("created_at", { ascending: false }).limit(200),
    db.from("organizations").select("id,name,city,description,status,referral_email,referral_whatsapp_e164").order("name"),
    db.from("contact_requests").select("id", { count: "exact", head: true }).neq("status", "sent").neq("status", "closed"),
    db.from("referrals").select("id", { count: "exact", head: true }).neq("status", "sent").neq("status", "closed"),
  ]);

  return (
    <div className="mt-6 space-y-8">
      <Alert tone="info" title="Needs follow-up">
        {queuedC.count ?? 0} supporter request(s) and {queuedR.count ?? 0} referral(s) haven&apos;t been delivered automatically.
      </Alert>

      <section aria-labelledby="orgs">
        <h2 id="orgs" className="text-2xl font-bold">Partner organisations (Tier 3)</h2>
        {(orgs.data ?? []).map((o) => (
          <Card key={o.id} className="mt-3">
            <h3 className="text-xl font-bold">{o.name}</h3>
            <OrganizationForm org={o} />
          </Card>
        ))}
      </section>

      <section aria-labelledby="contacts">
        <h2 id="contacts" className="text-2xl font-bold">Supporter contacts (Tier 2)</h2>
        <Card className="mt-3"><ImportContactsForm /></Card>
        <ul className="mt-4 space-y-2">
          {(contacts.data ?? []).map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3">
              <span>
                <strong>{c.display_name}</strong> · {c.kind} · ••••{c.whatsapp_e164.slice(-4)} · {c.active ? "listed" : "hidden"}
              </span>
              <form action={setContactActive}>
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="active" value={c.active ? "no" : "yes"} />
                <Button type="submit" variant="secondary" className="min-h-9 px-4 py-1 text-sm">{c.active ? "Hide" : "List"}</Button>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
