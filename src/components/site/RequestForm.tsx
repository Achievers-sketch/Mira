"use client";

import { useActionState } from "react";
import type { RequestState } from "@/app/network/actions";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/Alert";

export function RequestForm({
  id,
  action,
  label,
  consentText,
  maxNote,
}: {
  id: string;
  action: (prev: RequestState, fd: FormData) => Promise<RequestState>;
  label: string;
  consentText: string;
  maxNote: number;
}) {
  const [state, formAction, pending] = useActionState<RequestState, FormData>(action, {});
  if (state.ok) return <Alert title="Done"><span role="status">{state.message}</span></Alert>;
  return (
    <form action={formAction} className="mt-3 space-y-3">
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="id" value={id} />
      <label className="block">
        <span className="font-semibold">Optional note</span>
        <textarea
          name="note"
          rows={3}
          maxLength={maxNote}
          className="mt-1 w-full rounded-lg border-2 border-border bg-surface px-3 py-2 text-base"
          placeholder="Anything you'd like them to know (please don't include health details)"
        />
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="consent" className="mt-1 size-5" required />
        <span className="text-sm">{consentText}</span>
      </label>
      <Button type="submit" disabled={pending}>{pending ? "Sending…" : label}</Button>
    </form>
  );
}
