# Deployment & security

## From commit to the cluster

```mermaid
flowchart LR
  C[push to main] --> L[Loop CI<br/>ci/test.sh: typecheck · tests · build · entry budget<br/>Gitleaks · Semgrep · SonarQube]
  L --> I[image ghcr.io/everesto-inc/agency-frontend:sha-xxxxxxx<br/>linux/arm64 · Trivy]
  I --> D[Backstage: Deploy to dev<br/>= commit the tag in agency-frontend-gitops apps/dev]
  D --> S[ArgoCD: Sync dev-agency-frontend]
  S --> P[pod nginx :8080 · ns dev-agency-frontend<br/>https://agency-frontend-dev.everesto.live]
```

**CI never deploys.** The image is the same in every environment; only `API_URL` changes.

## Runtime configuration (no rebuild per environment)

At container start nginx renders two templates with the env var `API_URL`:

| File | Becomes |
|---|---|
| `/config.js` | `window.__AGENCY_CONFIG__ = { apiUrl: '<API_URL>' }` — read by `src/config.ts`, never cached |
| security headers | CSP `connect-src 'self' <API_URL>` and `img-src … <API_URL>` |

There are **no secrets** in this app: everything here reaches the browser.

## nginx routes

| Path | Behaviour |
|---|---|
| `/assets/*` | hashed files, cached 1 year (`immutable`) |
| `/config.js` | generated, `no-store` |
| `/healthz` | `200 ok` — the Kubernetes probe |
| everything else | `index.html` (SPA fallback), `no-cache` |

## Security headers (every response)

Strict CSP (`default-src 'self'`, scripts only from the app, API only to `API_URL`, `frame-ancestors 'none'`,
`object-src 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`X-Frame-Options: DENY`, `Permissions-Policy` (no camera, mic, location, payment), `COOP: same-origin`.

!!! warning "nginx gotcha"
    An `add_header` inside a `location` drops all server-level headers. That's why every location includes
    `security-headers.inc` — keep it that way when you add a location.

## The backend must allow this origin

The backend's `CORS_ALLOWED_ORIGINS` (Infisical) must contain the app's URL, or every call fails in the browser
with a CORS error while `curl` works.

## Resources

≈ 10–20 MiB of memory; runs on the argocd worker (default tenant placement). Port 8080, unprivileged user.
