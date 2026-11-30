# Design decisions

## 1. A static SPA, not server-side rendering
Everything is behind login, so SEO doesn't matter; static files are the fastest to serve and the smallest to run
(~10–20 MiB of nginx vs a Node server). **Price:** the first page needs JS — kept small by lazy screens and a CI budget.

## 2. Types generated from the backend's OpenAPI
`schema.d.ts` comes from the backend's spec; `openapi-fetch` checks paths, params and bodies at compile time. A
backend change that breaks the app breaks `npm run typecheck`, not production.

## 3. Access token in memory, rotating refresh token in storage
An XSS can't read the access token from disk; a stolen refresh token works once. One shared refresh for parallel
401s avoids signing users out by mistake.

## 4. Runtime config instead of build-time env
One image for dev and prod; `API_URL` is injected at container start (`/config.js` + CSP). No rebuild to move
environments, no secret ever baked into JS.

## 5. Logic in `src/lib`, screens thin
Pure functions (advisor visibility, picture rules, schema forms, formatting) are unit-tested without React; screens
only wire them to the UI. When a screen grows a rule, move the rule to `lib/` with a test.

## 6. A mock API in the repo
`npm run dev:mock` lets anyone work on the UI without the six backend services, MySQL and Redis. The price is keeping
`mock/server.mjs` in step with the API — part of the definition of done for any API change.
