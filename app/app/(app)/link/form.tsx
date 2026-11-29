"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { btnPrimary, inputClass } from "@/components/dashboard/ui";

/**
 * Posts the typed code to the API, carrying the browser session's access token.
 *
 * `getSession()` is used only to obtain the token; the authorization decision is
 * made by the API, which revalidates it against Supabase's `/auth/v1/user`. A
 * token that is stale or forged is rejected there, not trusted here.
 */
export function LinkForm() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);

    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token) {
        setError("Your session expired. Sign in again, then reopen this page.");
        return;
      }

      const apiUrl = process.env.NEXT_PUBLIC_KIVYR_API_URL ?? "http://localhost:8787";
      const response = await fetch(`${apiUrl}/device/approve`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ user_code: code }),
      });

      const body = (await response.json().catch(() => ({}))) as {
        approved?: boolean;
        reason?: string;
        message?: string;
      };

      if (!response.ok) {
        setError(body.message ?? "Could not reach the Kivyr API. Is it running?");
        return;
      }

      if (body.approved) {
        setNotice("Approved. Return to your terminal — it should sign in within a few seconds.");
        setCode("");
      } else {
        setError(reasonText(body.reason));
      }
    } catch {
      setError("Could not reach the Kivyr API. Is it running?");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <input
        id="user-code"
        aria-label="Code from your terminal"
        required
        autoFocus
        autoComplete="one-time-code"
        value={code}
        onChange={(event) => setCode(event.target.value.toUpperCase())}
        placeholder="ABCD-2345"
        className={`${inputClass} py-3 text-center text-lg tracking-[0.3em]`}
      />

      {error ? (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      ) : notice ? (
        <p className="text-sm text-emerald-400">{notice}</p>
      ) : null}

      <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
        {busy ? "Approving…" : "Approve"}
      </button>
    </form>
  );
}

function reasonText(reason: string | undefined): string {
  switch (reason) {
    case "not_found":
      return "That code is not recognised. Check the terminal and try again.";
    case "expired":
      return "That code expired. Run `npx kivyr login` again for a fresh one.";
    case "invalid_code":
      return "Enter the 8-character code, like ABCD-2345.";
    default:
      return reason?.startsWith("already_")
        ? "That code has already been used."
        : "Could not approve that code. Try again.";
  }
}
