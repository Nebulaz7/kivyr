# Supabase auth setup

Kivyr signs people in with a **6-digit code emailed to them**, not a magic link.
No passwords, no OAuth, no Privy.

The reason is the CLI. The same code that a browser types into `/login` is what
`npx kivyr login` will ask for, so an agent can be authorised from a terminal
without a browser redirect dance. Both paths call the same Supabase
`verifyOtp({ type: "email" })`.

The app is already written for this. `app/app/(auth)/login/page.tsx` sends the
code, `app/app/auth/confirm/route.ts` also handles link-style confirmations, and
`database/migrations/0007_on_signup.sql` creates the profile, paper account and
guardrail row the moment a user exists.

**What is left is Supabase project configuration, not code.** Five steps, mostly
clicking. Step 3 is the one that silently breaks everything if missed.

---

## Checklist

- [ ] 1. Email provider enabled
- [ ] 2. Both email templates contain `{{ .Token }}`
- [ ] 3. URL configuration points at `localhost:3000`
- [ ] 4. Custom SMTP attached (needed before the demo)
- [ ] 5. End-to-end sign-in verified

---

## 1. Enable the Email provider

Dashboard → **Authentication** → **Sign In / Providers** → **Email**.

(The exact menu label moves between dashboard versions. You are looking for the
provider list with Email, Google, GitHub and so on.)

- **Enable Email provider**: on
- **Confirm email**: on is fine. Leave it at the default.
- **Secure email change**: leave on

There is no password to configure. This row only controls the email OTP flow.

> Sign-in and sign-up are the same action here. The login page calls
> `signInWithOtp({ email, options: { shouldCreateUser: true } })`, so an unknown
> address creates an account and a known one just signs in. There is no separate
> registration page, and no seat for one in a 5-day build.

---

## 2. Put `{{ .Token }}` in the email templates

**This is the step that fails quietly.** A fresh Supabase project ships an email
template that contains only a link. If `.Token` is missing, no code is ever
emailed, the user has nothing to type, and the login page waits forever. Every
symptom looks like an app bug and none of them is one.

Dashboard → **Authentication** → **Emails** (or **Email Templates**).

Edit **both** templates below. Which one Supabase picks depends on whether the
address is new, so leaving one unedited breaks half your users:

| Template | Used when |
|---|---|
| **Confirm signup** | the email address is new |
| **Magic Link** | the address already has an account |

In each, the message body must include the token placeholder:

```html
<h2>Your Kivyr code</h2>
<p>Enter this code to sign in:</p>
<p style="font-size: 28px; font-family: monospace; letter-spacing: 8px">
  {{ .Token }}
</p>
<p>It expires in one hour. If you did not request it, ignore this email.</p>
```

You can keep `{{ .ConfirmationURL }}` in the same template as a "or click here"
link. `app/app/auth/confirm/route.ts` verifies `?token_hash=&type=` links and
lands the user in the same place, so supporting both costs nothing. The typed
code is the primary path; the link is the fallback.

**Subject line**: set it on both templates. The default is fine; something like
`Your Kivyr sign-in code` is better than `Confirm Your Signup`.

### Why the code and not just the link

A link has to open a browser on the machine holding the session. A code can be
typed into a terminal, pasted into an agent, or read out over a call. For a
product whose whole pitch is "point your agent at this account", a browser-only
credential is the wrong shape.

---

## 3. URL configuration

Dashboard → **Authentication** → **URL Configuration**.

- **Site URL**: `http://localhost:3000`
- **Redirect URLs** — add:
  - `http://localhost:3000/auth/confirm`
  - `http://localhost:3000/**` (covers the rest during development)

Site URL is where Supabase sends a link when no `emailRedirectTo` was given.
Redirect URLs is an allowlist: a redirect not on it is silently replaced with the
Site URL, which turns into a confusing "the link goes to the wrong page" bug.

When you deploy, add the production origin here too. Never add a wildcard domain.

> You may have a production URL already filled in from project creation. Leave
> it, and add the two localhost entries alongside it.

---

## 4. Attach custom SMTP

Dashboard → **Project Settings** → **Authentication** → **SMTP Settings**, or
**Authentication** → **Emails** → **SMTP**.

Supabase's built-in email service is for testing only:

- it is rate limited to a handful of messages per hour, and
- it only delivers to addresses belonging to your project's team members.

The second line is the one that hurts. A judge, a friend, or a second account you
made up will receive **nothing**, and the send will not always error.

Free tier that takes about five minutes: [Resend](https://resend.com).

1. Create an account, create an API key.
2. Supabase SMTP settings:
   - Host `smtp.resend.com`
   - Port `465`
   - Username `resend`
   - Password: the API key
   - Sender email: `onboarding@resend.dev` works without a verified domain
   - Sender name: `Kivyr`
3. Save, then use the dashboard's **Send test email** button.

With `onboarding@resend.dev` as the sender, Resend only delivers to the address
you signed up with until a domain is verified. That is enough for a demo, and
verifying a domain is a 10-minute DNS job if you want real addresses.

---

## 5. Verify it end to end

Three checks, in order. Each one isolates a different layer.

### 5a. The code arrives

```bash
cd app
pnpm dev
```

Open <http://localhost:3000/login>, enter your email, press **Send me a code**.

- **Nothing arrives** → step 2 is wrong, or step 4 is unconfigured. Check
  Dashboard → **Logs** → **Auth Logs** for the send attempt.
- **A link arrives with no digits** → the template for that case is still the
  default. Both templates need `{{ .Token }}`.

### 5b. The session lands

Type the code. On success the page pushes to `/dashboard`.

The dashboard should show:

```
Cash        $100,000.00
Starting    $100,000.00
Slippage    10 bps
Fee         20 bps
```

Those four values come from the row that `0007_on_signup.sql` created in the
`auth.users` insert trigger. If instead you see *"No paper account yet"*, the
user exists but the trigger did not run — apply `0007` again, or run
`node scripts/check-db.ts` from `api/`.

### 5c. The paper write path works

A real `auth.users` row is the last thing the persistence layer was waiting on.
Once 5b passes:

```bash
cd api
node scripts/paper-db-session.ts --list        # which profiles exist?
node scripts/paper-db-session.ts --reset       # full session, persisted
```

If `--list` shows more than one profile, pass `--user-id <uuid> --reset`. The
script refuses to guess which account to spend from.

It should print five fills against live SOL prices, then:

```
✓ ledger reconciles: cash 99897.83249255 == 100000.00000000 + -54.05938867 realized - 48.10811878 fees
```

If it instead says `SUPABASE_SERVICE_ROLE_KEY is not set`, see
`api/.env.example` — that key goes in `api/.env` and nowhere else.

---

## Troubleshooting

| Symptom | Cause |
|---|---|
| No email at all | Built-in SMTP, non-team address. Add custom SMTP. |
| Email has a link but no 6 digits | `{{ .Token }}` missing from the template that fired. |
| New address gets a link, existing one a code | **Confirm signup** template was not updated. |
| "Email rate limit exceeded" | Built-in SMTP hourly cap. Add custom SMTP. |
| Code rejected as invalid | Codes are single-use. Request a fresh one. |
| Link redirects to the wrong page | The redirect is not in the allowlist, so Site URL was used. |
| Sign-in succeeds, then `/login` again immediately | The session cookie is not being written. Check `app/proxy.ts`. |
| `/dashboard` shows "No paper account yet" | `0007_on_signup.sql` has not been applied. |

---

## How this fits the rest of the app

```
browser                          agent (later)
   │                                  │
   │ signInWithOtp                    │ npx kivyr login
   ▼                                  ▼
Supabase Auth ──emails a 6-digit code──► user
   │                                  │
   │ verifyOtp({type:"email"})        │ verifyOtp({type:"email"})
   ▼                                  ▼
auth.users insert trigger (0007)
   ├── profiles
   ├── paper_accounts   ($100,000)
   └── guardrails       (live_enabled = false)
```

Two things follow from that trigger running in the database:

- The web app never creates accounts, paper balances or guardrails. Neither does
  the CLI. One trigger does it for both, so the two paths cannot drift.
- `auth.uid()` is the anchor for every RLS policy. `paper_accounts.user_id`,
  `profiles.id` and `guardrails.user_id` all trace back to it, which is why the
  anon key can be shipped to the browser: the database decides what it may see.

**Do not** use `getSession()` for authorisation. It reads a cookie and trusts it.
`getCurrentUser()` in `app/lib/auth.ts` calls `getUser()`, which revalidates
against the auth server — slower, and correct.
