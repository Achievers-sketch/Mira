import type { Metadata } from "next";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { ComingSoon } from "@/components/site/ComingSoon";
import { RequestForm } from "@/components/site/RequestForm";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Spinner } from "@/components/ui/Spinner";
import { requestReferral } from "@/app/network/actions";

export const metadata: Metadata = { title: "Find a Professional" };

export default function Page() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-3xl px-4 py-16"><Spinner label="Loading" /></div>}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const user = await getCurrentUser();
  if (!user?.entitlements.partnerOrganizations) {
    return (
      <ComingSoon
        title="Find a Professional"
        intro="Referrals to partner hospitals and counselling organisations, starting with FUTA Hospital, and a directory of verified counsellors and psychologists."
        planNote="This is part of Mira Pro, which is coming soon. No providers are listed yet."
      />
    );
  }

  const supabase = await createClient();
  const { data: orgs } = await supabase
    .from("organizations")
    .select("id,name,kind,city,description,status")
    .order("name");

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-4xl font-extrabold">Find a Professional</h1>
      <p className="mt-3 text-lg text-muted">
        Partner organisations that offer professional care. Ask one to contact you, and only the details you agree to
        share are passed on. Consultation fees are set by the organisation and paid separately.
      </p>
      <ul className="mt-8 space-y-4">
        {(orgs ?? []).map((o) => (
          <li key={o.id}>
            <Card>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold">{o.name}</h2>
                <Badge tone={o.status === "active" ? "live" : "soon"}>
                  {o.status === "active" ? "Accepting referrals" : "Coming soon"}
                </Badge>
              </div>
              {o.city && <p className="mt-1 text-sm text-muted">{o.city}</p>}
              {o.description && <p className="mt-2">{o.description}</p>}
              {o.status === "active" && (
                <details className="mt-3">
                  <summary className="cursor-pointer font-semibold underline">Ask {o.name} to contact me</summary>
                  <RequestForm
                    id={o.id}
                    action={requestReferral}
                    label="Send referral"
                    maxNote={500}
                    consentText={`I agree to share my name, email address and this note with ${o.name} so they can contact me.`}
                  />
                </details>
              )}
            </Card>
          </li>
        ))}
      </ul>
      <p className="mt-8 text-sm text-muted">For emergencies, contact your local emergency services or go to the nearest emergency department.</p>
    </div>
  );
}
