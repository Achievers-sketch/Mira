"use client";

import { useActionState } from "react";
import { importContacts, updateOrganization, type AdminState } from "@/app/admin/network/actions";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/Alert";

const input = "mt-1 w-full rounded-lg border-2 border-border bg-surface px-3 py-2 text-base";

export function ImportContactsForm() {
  const [state, action, pending] = useActionState<AdminState, FormData>(importContacts, {});
  return (
    <form action={action} className="space-y-3">
      {state.message && <Alert tone={state.ok ? "info" : "error"}>{state.message}</Alert>}
      <label className="block">
        <span className="font-semibold">One person per line</span>
        <textarea name="lines" rows={6} className={input} placeholder={"Ada Obi, 08031234567, peer, English;Yoruba\nTunde Ade, +2348051112222, mentor"} />
        <span className="text-sm text-muted">Name, WhatsApp number, peer or mentor (optional), languages separated by ; (optional)</span>
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="confirm" className="mt-1 size-5" />
        <span className="text-sm">
          I confirm these people have been verified by me and have agreed to be contacted by Mira on WhatsApp.
        </span>
      </label>
      <Button type="submit" disabled={pending}>{pending ? "Importing…" : "Import supporters"}</Button>
    </form>
  );
}

export function OrganizationForm({
  org,
}: {
  org: {
    id: string;
    city: string | null;
    description: string | null;
    status: string;
    referral_email: string | null;
    referral_whatsapp_e164: string | null;
  };
}) {
  const [state, action, pending] = useActionState<AdminState, FormData>(updateOrganization, {});
  return (
    <form action={action} className="mt-3 space-y-3">
      {state.message && <Alert tone={state.ok ? "info" : "error"}>{state.message}</Alert>}
      <input type="hidden" name="id" value={org.id} />
      <label className="block"><span className="font-semibold">City</span>
        <input name="city" defaultValue={org.city ?? ""} className={input} /></label>
      <label className="block"><span className="font-semibold">Description</span>
        <textarea name="description" rows={2} defaultValue={org.description ?? ""} className={input} /></label>
      <label className="block"><span className="font-semibold">Referral email</span>
        <input name="referralEmail" type="email" defaultValue={org.referral_email ?? ""} className={input} /></label>
      <label className="block"><span className="font-semibold">Referral WhatsApp number (optional)</span>
        <input name="referralWhatsapp" defaultValue={org.referral_whatsapp_e164 ?? ""} className={input} /></label>
      <label className="block"><span className="font-semibold">Status</span>
        <select name="status" defaultValue={org.status} className={input}>
          <option value="coming_soon">Coming soon (listed, no referrals)</option>
          <option value="active">Active (accepting referrals)</option>
        </select></label>
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
    </form>
  );
}
