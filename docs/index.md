# Autonomous Agency — web app

> **For:** a developer new to this repo. Read this page, then [Architecture](architecture.md) and
> [How the main flows work](flows.md) — after that you can trace any button to the backend.

The face of the agency: people sign up, **wait for an admin to activate them**, then ask questions that the right
assistant answers (streamed, with the cost shown), use the guided **Advisor** to switch to an electric car, and see
what they used. Admins activate accounts and run the agency (cost, runs, guardrails, quality, settings,
experiments, data).

**Stack:** React 19 · TypeScript · Vite (static SPA) · Tailwind CSS 4 · TanStack Query · openapi-fetch (typed from
the backend's OpenAPI) · served by nginx-unprivileged on port 8080.

## Screens

| Screen | Route | For | Main backend calls |
|---|---|---|---|
| Sign in / Create account | `/login`, `/register` | everyone | `POST /api/v1/auth/login` · `/register` |
| Waiting for activation | `/` (plan `none`) | new accounts | `GET /api/v1/auth/me` |
| Chat | `/`, `/c/:id` | activated | `GET /topics` · `POST /chat` (server-sent events) · `/conversations…` · `/images` |
| Advisor — your switch to electric | `/advisor?s=` | activated | `POST /advisor/ev/sessions` · `…/answers` |
| Usage | `/usage` | activated | `GET /dashboard/months` · `GET /dashboard?month=` |
| Account (+ About you) | `/account` | everyone signed in | `PUT /auth/me/password` · `GET /auth/me/export` · `GET/DELETE /profile` |
| Admin → Overview · Users · Runs · Guardrails · Quality · Settings · Experiments · Data | `/admin/*` | admins | `/api/v1/admin/*` |

## Run it

```bash
nvm use 22
npm install
npm run dev:mock     # app + a FAKE API (mock/server.mjs, in memory) — no backend needed
                     # any email signs in; emails starting with "admin" are admins; "Create account" = waiting
npm run dev          # against a real backend (public/config.js → http://localhost:8000)
npm test             # vitest
bash ci/test.sh      # what CI runs: typecheck + tests + build + entry-chunk budget
```

!!! tip "Keep the mock in sync"
    When the backend API changes: `npm run api:types` (regenerates `src/api/schema.d.ts` from
    `../agency-backend/openapi/agency-edge-gateway.json`), fix the type errors, then update `mock/server.mjs` so
    `dev:mock` keeps working for the next person.
