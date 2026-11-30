# Architecture

## Context

```mermaid
flowchart LR
  U([Browser]) -->|HTTPS agency-frontend-dev.everesto.live| NG[nginx :8080<br/>static files · /config.js · /healthz]
  U -->|HTTPS + CORS, Bearer token| API[agency backend · edge gateway<br/>agency-dev.everesto.live]
  NG -.->|"config.js tells the app where the API is"| U
  API --> SVC[topic services · model gateway · MySQL · Redis · bucket]
```

The web app is **only static files**. It never talks to the database or to the topic services — every request
goes to the backend's public API (the edge gateway), which checks the token, the plan and the role.

## Layers inside the app

```mermaid
flowchart TB
  subgraph UI["Screens — src/pages"]
    P1[ChatPage] --- P2[AdvisorPage] --- P3[UsagePage] --- P4[AccountPage] --- P5[admin/*]
  end
  subgraph C["Shared components — src/components"]
    L[Layout: sidebar, drawer] --- H[ChatHistory: Recents] --- UIK[ui.tsx: Button, Card, Input, Label…]
  end
  subgraph S["State"]
    RQ[TanStack Query cache<br/>server data] --- AC[AuthContext<br/>who am I]
  end
  subgraph A["API layer — src/api"]
    CL[client.ts<br/>typed openapi-fetch + token refresh] --- SSE[chatStream.ts<br/>SSE parser] --- TK[tokens.ts] --- ER[errors.ts]
  end
  LIB["Pure helpers — src/lib<br/>advisor · pictures · schemaForm · format (unit-tested)"]
  UI --> C & S & LIB
  S --> A
  A --> API[(backend API)]
```

| Folder | Rule |
|---|---|
| `src/api/` | the **only** place that knows URLs, tokens and HTTP. Types come from `schema.d.ts` (generated, never edited by hand). |
| `src/auth/` | session state: login / register / logout, `isActivated`, `isAdmin`. |
| `src/pages/` | one file per screen, **lazy-loaded** (own JS chunk). |
| `src/components/` | shared UI; no data fetching except `ChatHistory` (the sidebar list). |
| `src/lib/` | pure functions, no React, no fetch — this is where logic goes so it can be unit-tested. |
| `mock/` | the fake API for local work. |

## Routing (src/App.tsx)

- Not signed in → only `/login` and `/register`.
- Signed in → everything under `Layout` (sidebar frame). Not activated → `/` shows *Waiting for activation*; chat,
  advisor and usage redirect to `/`.
- `isAdmin` → the `/admin/*` routes exist at all (the backend enforces it again).

## Size budget

Heavy libraries load only on the screens that need them: Recharts (usage, admin), react-markdown (chat). CI fails if
the entry chunk grows over **130 KB gzipped** (it's ~87 KB today) — a fast first page on a phone.
