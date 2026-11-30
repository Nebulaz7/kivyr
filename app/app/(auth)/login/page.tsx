"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { SiteNav } from "@/components/landing/site-nav";
import { btnGhost, btnPrimary, eyebrow } from "@/components/landing/styles";

const LENGTH = 6;

/**
 * Email-code sign-in.
 *
 * Runs against the browser Supabase client rather than a server action: a
 * server function passed to `useActionState` cannot be used during the initial
 * render under Next 16, and this page is prerendered. The client stores the
 * session in cookies, so the server sees it on the next request.
 *
 * No searchParams read either. First sign-in always lands on /dashboard.
 */
export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [digits, setDigits] = useState<string[]>(() => Array(LENGTH).fill(""));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const boxes = useRef<Array<HTMLInputElement | null>>([]);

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
    setNotice(`Code sent to ${address}. It expires in an hour.`);
    requestAnimationFrame(() => boxes.current[0]?.focus());
  }

  async function onVerify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const token = digits.join("");
    if (token.length !== LENGTH) {
      setError("Enter all six digits.");
      return;
    }

    setBusy(true);
    const supabase = createClient();
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email,
      token,
      type: "email",
    });

    if (verifyError) {
      setBusy(false);
      setError(translate(verifyError.message));
      return;
    }

    router.push("/dashboard");
    router.refresh();
  }

  function writeDigit(index: number, raw: string) {
    const char = raw.replace(/\D/g, "").slice(-1);
    setDigits((prev) => {
      const next = [...prev];
      next[index] = char;
      return next;
    });
    if (char && index < LENGTH - 1) boxes.current[index + 1]?.focus();
  }

  function onKeyDown(index: number, event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      event.preventDefault();
      setDigits((prev) => {
        const next = [...prev];
        next[index - 1] = "";
        return next;
      });
      boxes.current[index - 1]?.focus();
      return;
    }
    if (event.key === "ArrowLeft" && index > 0) boxes.current[index - 1]?.focus();
    if (event.key === "ArrowRight" && index < LENGTH - 1) boxes.current[index + 1]?.focus();
  }

  function onPaste(event: React.ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, LENGTH);
    if (!text) return;
    event.preventDefault();
    setDigits(Array.from({ length: LENGTH }, (_, i) => text[i] ?? ""));
    boxes.current[Math.min(text.length, LENGTH - 1)]?.focus();
  }

  function resetToEmail() {
    setStep("email");
    setDigits(Array(LENGTH).fill(""));
    setError(null);
    setNotice(null);
  }

  return (
    <div className="landing min-h-screen bg-canvas text-ink">
      <SiteNav />

      <main className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl items-center gap-14 px-6 py-16 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="hidden lg:block">
          <p className={eyebrow}>Desk access</p>
          <h1 className="mt-6 max-w-md font-display text-[clamp(2rem,3.6vw,3.1rem)] font-semibold leading-[1.03] tracking-[-0.03em]">
            Your agent gets
            <span className="block text-muted">a desk. You keep</span>
            <span className="block text-muted">the keys.</span>
          </h1>
          <div className="mt-10 h-px w-16 bg-accent" />
        </div>

        <div className="w-full max-w-sm lg:justify-self-end">
          <div className="border border-line bg-raised p-7">
            <form onSubmit={step === "code" ? onVerify : onSend} className="flex flex-col gap-4">
              {step === "email" ? (
                <label className="flex flex-col gap-2">
                  <span className={eyebrow}>Email</span>
                  <input
                    id="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="border border-line bg-canvas px-3 py-2.5 font-mono text-sm text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-accent"
                  />
                </label>
              ) : (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate font-mono text-xs text-muted">{email}</span>
                  <button
                    type="button"
                    onClick={resetToEmail}
                    className="shrink-0 font-mono text-[11px] uppercase tracking-[0.12em] text-muted transition-colors hover:text-accent"
                  >
                    change
                  </button>
                </div>
              )}

              {step === "code" ? (
                <div>
                  <span className={eyebrow}>Code</span>
                  <div className="mt-2 flex gap-2" onPaste={onPaste}>
                    {digits.map((digit, i) => (
                      <input
                        key={i}
                        ref={(node) => {
                          boxes.current[i] = node;
                        }}
                        value={digit}
                        onChange={(e) => writeDigit(i, e.target.value)}
                        onKeyDown={(e) => onKeyDown(i, e)}
                        onFocus={(e) => e.target.select()}
                        inputMode="numeric"
                        autoComplete={i === 0 ? "one-time-code" : "off"}
                        aria-label={`Digit ${i + 1}`}
                        maxLength={1}
                        className="h-12 w-full min-w-0 border border-line bg-canvas text-center font-mono text-lg text-ink outline-none transition-colors focus:border-accent"
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {error ? (
                <p role="alert" className="font-mono text-xs leading-relaxed text-[#b42318]">
                  {error}
                </p>
              ) : notice ? (
                <p className="font-mono text-xs leading-relaxed text-muted">{notice}</p>
              ) : null}

              <button type="submit" disabled={busy} className={`${btnPrimary} mt-1 w-full`}>
                {step === "code"
                  ? busy
                    ? "Verifying"
                    : "Enter desk"
                  : busy
                    ? "Sending"
                    : "Send code"}
              </button>
            </form>
          </div>

          <div className="mt-5 flex items-center justify-between gap-4">
            <code className="truncate font-mono text-[11px] text-muted">npx kivyr login</code>
            <Link href="/quickstart" className={`${btnGhost} px-3 py-1 text-[10px]`}>
              Quickstart
            </Link>
          </div>
        </div>
      </main>
    </div>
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
