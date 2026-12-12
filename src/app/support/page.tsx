import type { Metadata } from "next";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { ComingSoon } from "@/components/site/ComingSoon";
import { RequestForm } from "@/components/site/RequestForm";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Spinner } from "@/components/ui/Spinner";
import { requestContact } from "@/app/network/actions";

export const metadata: Metadata = { title: "Explore Support" };

export default function Page() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-3xl px-4 py-16"><Spinner label="Loading" /></div>}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const user = await getCurrentUser();
  if (!user?.entitlements.supportContacts) {
    return (
      <ComingSoon
        title="Explore Support"
        intro="Connect with verified peer supporters and mentors, who can reach out to you on WhatsApp. Part of Mira Plus."
        planNote="Plus is coming soon. People are listed only after a Mira administrator has verified them and they have agreed to be contacted."
      />
    );
  }

  const supabase = await createClient();
  const { data: contacts } = await supabase
    .from("support_contacts")
    .select("id,kind,display_name,languages,bio")
    .order("display_name"); // RLS: only verified, active, consenting supporters; no phone numbers

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-4xl font-extrabold">Explore Support</h1>
      <p className="mt-3 text-lg text-muted">
        Peer supporters and mentors are real people, not clinicians. Ask one to reach out to you on WhatsApp.
        Only your first name and your optional note are shared, and only if you agree.
      </p>
      <ul className="mt-8 space-y-4">
        {(contacts ?? []).length === 0 && <li className="text-muted">No supporters are listed yet. Please check back soon.</li>}
        {(contacts ?? []).map((c) => (
          <li key={c.id}>
            <Card>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold">{c.display_name}</h2>
                <Badge tone="neutral">{c.kind === "mentor" ? "Mentor" : "Peer supporter"}</Badge>
              </div>
              {c.languages?.length > 0 && <p className="mt-1 text-sm text-muted">Speaks {c.languages.join(", ")}</p>}
              {c.bio && <p className="mt-2">{c.bio}</p>}
              <details className="mt-3">
                <summary className="cursor-pointer font-semibold underline">Ask {c.display_name} to reach out</summary>
                <RequestForm
                  id={c.id}
                  action={requestContact}
                  label="Send request"
                  maxNote={300}
                  consentText={`I agree to share my first name and this note with ${c.display_name} so they can contact me on WhatsApp.`}
                />
              </details>
            </Card>
          </li>
        ))}
      </ul>
      <p className="mt-8 text-sm text-muted">Peer supporters are not emergency services. If you may be in danger, contact your local emergency services now.</p>
    </div>
  );
}
