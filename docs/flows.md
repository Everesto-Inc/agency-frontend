# How the main flows work

## 1. Sign in and stay signed in

```mermaid
sequenceDiagram
  actor U as User
  participant App as Web app
  participant TK as tokens.ts
  participant API as Edge gateway
  U->>App: email + password
  App->>API: POST /auth/login
  API-->>App: {access_token (15 min), refresh_token (rotating), plan}
  App->>TK: access → memory · refresh → localStorage "agency.refresh"
  App->>API: GET /auth/me → role, plan, entitled topics
  Note over App: later, any call returns 401 (access expired)
  App->>API: POST /auth/refresh {refresh_token}  — ONE refresh, parallel 401s wait for it
  API-->>App: new pair (the old refresh token is now dead)
  App->>API: the original request again
  alt refresh refused
    App->>TK: clear → back to /login
  end
```

Why it's built so: the access token is never in storage (an XSS can't read it from disk), the refresh token rotates
(a stolen one works once), and `client.ts` shares one refresh between parallel requests — otherwise two tabs of the
same request would use the same refresh token twice and the second would sign the user out.

**New accounts** get plan `none`: they can sign in, see *Waiting for activation*, change their password. An admin
activates them in Admin → Users.

### Sign-up: two steps, one request

```mermaid
flowchart LR
  A["Step 1 · Your account<br/>email · password (strength meter)"] -->|Continue: checked in the browser| B["Step 2 · About you<br/>name · date of birth · occupation<br/>optional: school/company · country · interests · referral<br/>terms"]
  B -->|"POST /auth/register<br/>{email, password, profile}"| S{server}
  S -->|201: account + profile in ONE transaction| P[Waiting for activation]
  S -->|409 email taken| A
  S -->|422 on email / password| A
  S -->|422 on a profile field| B
```

- Nothing is created until the last click: no half-filled accounts.
- The rules live in the backend (`agency_platform.auth.profiles`); `src/lib/profile.ts` mirrors them for instant
  feedback (names of any script, age ≥ 16, "other" needs words). Server errors come back with a `loc` and
  `fieldErrors()` puts each one under its field — and on the right step.
- The half-filled step 2 survives a reload (`sessionStorage`, never the password). The country is pre-selected from
  the browser's language (`fr-FR` → France).
- **Older accounts** (created before the form) have `me.profile = null`: `App.tsx` shows *One more thing — who are
  you?* once (`POST /auth/me/profile`), then the app. Service accounts are never asked.
- The profile is edited in Account → **You** (`PUT /auth/me/profile`), shown in the sidebar ("Jacer Khadka") and
  greets the user: *Good evening, Jacer* (`greetingFor`). It comes with `GET /auth/me` — no extra request, no cache.

## 2. Ask a question (streamed answer)

```mermaid
sequenceDiagram
  actor U as User
  participant Chat as ChatPage
  participant API as Edge gateway
  participant T as Topic service
  U->>Chat: question (+ pictures)
  Chat->>Chat: show the question at once · navigate to /c/<session>
  opt pictures
    Chat->>API: POST /images (upload while "thinking")
  end
  Chat->>API: POST /chat {prompt, session_id, topic|auto, image_ids, stream:true}
  API-->>Chat: event routed {topic, confidence}
  API->>T: forward
  T-->>Chat: event status "Searching the web" …
  T-->>Chat: event token × N (the answer, piece by piece)
  T-->>Chat: event usage {tokens, cost, models}
  T-->>Chat: event done {request_id}
  Chat->>API: invalidate ['conversations'] → sidebar shows / moves the chat
  U->>Chat: 👍 / 👎 → POST /conversations/<id>/messages/<request_id>/feedback
```

The stream is parsed by `parseSse()` in `src/api/chatStream.ts` (unit-tested). *Stop* aborts the fetch
(`AbortController`). A conversation id **is** the chat `session_id`: opening `/c/<id>` loads its messages and the
next question continues it.

## 3. Advisor — your switch to electric

```mermaid
sequenceDiagram
  actor U as User
  participant A as AdvisorPage
  participant API as Edge gateway (advisor)
  U->>A: Start
  A->>API: POST /advisor/ev/sessions → form step 1 of 3 (saved answers skipped)
  loop each step
    U->>A: one click per question (conditional questions appear when their condition is picked)
    A->>API: POST …/answers {only the shown answers}
    API-->>A: next form · or a refining question · or the result
  end
  API-->>A: result: switch in numbers + shortlist + assumptions
  Note over A: session id in the URL (?s=) — reload keeps the step
```

Visibility of conditional questions and "is this step complete" are pure functions in `src/lib/advisor.ts`
(`visible`, `complete`, `shownAnswers`) with tests.

## 4. Admin: activate an account

Admin → Users shows *Waiting for activation / Active / Deactivated*. Activate = `PUT /admin/users/{id}/plan {plan}`;
the user's next `GET /auth/me` (or *Check again*) shows the assistants. Password reset = an admin sets a new one —
the app sends no email. ⋯ → **Daily questions** sets the account's limit (empty = default 20); each card shows
"used / limit today". **Deactivate** signs the user out everywhere; their sign-in (or their open session's next
refresh, 403 `ACCOUNT_DISABLED` → `tokens.clear('disabled')`) shows *An admin has deactivated this account* on the
sign-in page. **Reactivate** on the Deactivated card undoes it.

API errors: `unwrap` builds `ApiError` from the body openapi-fetch has already parsed (a body can be read once —
cloning it afterwards throws). Validation errors name the field ("Email: …").
