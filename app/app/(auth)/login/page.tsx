"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * Email-code sign-in.
 *
 * Runs against the browser Supabase client rather than a server action: a
 * server function passed to `useActionState` cannot be used during the initial
 * render under Next 16, and this page is prerendered. The client stores the
 * session in cookies, so the server sees it on the next request.
 *
 * No searchParams read either — first sign-in always lands on /dashboard.
 */
export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);

    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError("Enter a valid email address.");
      setBusy(false);
      return;
    }

    const supabase = createClient();
    // New addresses create the account, so sign-in and sign-up are one flow.
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: true },
    });

    setBusy(false);

    if (sendError) {
      setError(translate(sendError.message));
      return;
    }

    setEmail(address);
    setStep("code");
    setNotice(`We sent a code to ${address}. It expires in an hour.`);
  }

  async function onVerify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);

    const supabase = createClient();
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email,
      token: token.replace(/\s+/g, ""),
      type: "email",
    });

    if (verifyError) {
      setBusy(false);
      setError(translate(verifyError.message));
      return;
    }

    // refresh() re-renders server components so they pick up the new cookie.
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-semibold tracking-tight">Kivyr</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Paper trade with your agent. Go live when it works.
        </p>

        <form
          onSubmit={step === "code" ? onVerify : onSend}
          className="mt-8 flex flex-col gap-3"
        >
          <label htmlFor="email" className="text-sm font-medium">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            readOnly={step === "code"}
            placeholder="you@example.com"
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900 read-only:bg-neutral-50 read-only:text-neutral-500"
          />

          {step === "code" ? (
            <>
              <label htmlFor="token" className="mt-2 text-sm font-medium">
                Code from your email
              </label>
              <input
                id="token"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                autoFocus
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="123456"
                className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-sm tracking-widest outline-none focus:border-neutral-900"
              />
            </>
          ) : null}

          {error ? (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          ) : notice ? (
            <p className="text-sm text-neutral-600">{notice}</p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="mt-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-inverse hover:bg-neutral-800 disabled:opacity-50"
          >
            {step === "code"
              ? busy
                ? "Verifying…"
                : "Verify code"
              : busy
                ? "Sending…"
                : "Send me a code"}
          </button>

          {step === "code" ? (
            <button
              type="button"
              onClick={() => {
                setStep("email");
                setToken("");
                setError(null);
                setNotice(null);
              }}
              className="text-sm text-neutral-500 underline-offset-4 hover:underline"
            >
              Use a different email
            </button>
          ) : null}
        </form>

        <p className="mt-6 text-xs text-neutral-500">
          No password. The same code works in the CLI:{" "}
          <code className="rounded bg-neutral-100 px-1 py-0.5">npx kivyr login</code>
        </p>
      </div>
    </main>
  );
}

function translate(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("rate limit") || lower.includes("too many")) {
    return "Too many attempts. Wait a minute and try again.";
  }
  if (lower.includes("expired")) {
    return "That code expired. Request a new one.";
  }
  if (lower.includes("invalid") && lower.includes("token")) {
    return "That code is not right. Check the email and try again.";
  }
  return message;
}
