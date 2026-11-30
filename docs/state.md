# State & data in the browser

The app has **no database**. It holds three kinds of state — know which is which before adding any.

| Kind | Where | Lives | Example |
|---|---|---|---|
| **Server data** (a copy of the backend's) | TanStack Query cache, by query key | until invalidated / page closed | conversations, topics, dashboards |
| **Session** | memory (access token) + `localStorage` (refresh token) | access 15 min · refresh until rotated or logged out | `agency.refresh` |
| **UI preferences** | `localStorage` | forever on that browser | `agency.theme`, `agency.sidebar.collapsed` |

Everything else is component state (`useState`) and disappears with the screen.

## Query keys (the "tables" of the client cache)

```mermaid
erDiagram
  ME ||--o{ CONVERSATIONS : "['conversations', search]"
  CONVERSATIONS ||--o| CONVERSATION : "['conversation', id]"
  ME ||--o{ TOPICS : "['topics'] — assistants + entitled"
  ME ||--o{ DASHBOARD : "['months'] → ['dashboard', month]"
  ME ||--o| PROFILE : "['profile'] — About you"
  ME ||--o| ADVISOR : "['advisor', session id]"
  ADMIN ||--o{ ADMIN_DATA : "['admin-users'] ['admin-runs', topic] ['admin-guardrails', days, kind] ['admin-quality'] ['admin-settings'] ['datasets'] ['config-tests'] ['admin-data-*'] …"
```

Rules:

1. **After a write, invalidate the key that shows it** — e.g. after a chat answer: `CONVERSATIONS_KEY`; after
   forgetting an answer: `['profile']`. Don't patch the cache by hand unless there's a reason (and write it down).
2. One key per *server resource + its parameters* (`['dashboard', month]`), never per screen.
3. Streaming chat state is **not** in the cache: a refetch would clobber a half-streamed answer. `ChatPage` keeps the
   turns in component state and remembers which chats it started (`known`) so it never refetches them.

## What is stored on the device

| Key | Holds | Why it's OK there |
|---|---|---|
| `agency.refresh` | the refresh token | needed to survive a reload; rotates on every use, revoked on logout and password change |
| `agency.theme` | `light` / `dark` | preference |
| `agency.sidebar.collapsed` | `1` / `0` | preference |

Nothing else — no answers, no personal data, no access token.
