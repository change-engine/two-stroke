# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What is this?

Two-stroke is a lightweight TypeScript framework for building type-safe APIs on Cloudflare Workers. It provides structured routing, authentication (PBKDF, JWT/JWK), Zod-based request/response validation, auto-generated OpenAPI docs, queue/cron/email handlers, and Sentry error tracking.

## Commands

All commands are exposed as bin scripts (no `npm run` prefix needed when installed). In this repo, `package.json` `scripts` point at the same `bin/` files, so `pnpm lint`, `pnpm test` etc. behave identically here:

- **`pnpm lint`** — oxlint (type-aware) + oxfmt check (fails on violations)
- **`pnpm format`** — oxfmt write + oxlint fix
- **`pnpm test`** — Builds with `cf build`, then runs Vitest with Cloudflare Workers pool (Miniflare). Here it tests the fixture app in `src/fake.ts` via `test/index.test.ts`
- **`pnpm type-check`** — `cf build` + `cf workers types` + `tsc --noEmit`
- **`pnpm dev`** — Local dev server via `cf dev` (the Cloudflare Vite plugin)
- **`pnpm deploy <env> <version>`** — Deploy with Sentry release tracking
- **`pnpm api-types <url>`** — Generate TypeScript types from an OpenAPI endpoint

Arguments pass through to Vitest, e.g. `pnpm test test/index.test.ts` or `pnpm test --watch`.

## Architecture

### Core source files (`src/`)

- **`index.ts`** — Main `twoStroke()` factory, typed against the Worker's generated `Env` and returning the declared `TwoStroke` interface. Returns `fetch`, `queue`, `scheduled`, `email` handlers plus route registration methods (`get`, `post`, `put`, `delete`) and auth builders (`noAuth`, `pbkdf`, `jwt`). Routes are regex-matched with path parameters like `{userId}`.
- **`types.ts`** — Core type definitions: `Route<A>`, `Handler<I, O, A, P>`, `ExtractParameterNames<S>` (extracts `{param}` from path strings).
- **`open-api.ts`** — Generates OpenAPI 3.1.0 spec from registered routes; served at `/doc`.
- **`test.ts`** — Test utilities: `setupTests()` (fetch mocking, OpenAPI client), `fakeJWK()` (RS256 test tokens), request recording helpers, `waitForQueue()`.
- **`cmd.mjs`** — Shared utility for spawning subprocesses in bin scripts.
- **`api-client.ts`** — `createClient<paths>()`, a typed `fetch` client for the `paths` that `api-types` writes, imported as `two-stroke/src/api-client`. Adapted from openapi-fetch 0.17 (no longer maintained) with the same call shape and results, minus middleware, serializers and `parseAs`; runs in Workers and browsers. `test/api-client.test.ts` covers it against the fake app and a recording `fetch`.

### Request flow

1. Route matched by regex against URL pathname
2. Auth handler runs (returns claims or throws)
3. Request body parsed and validated against Zod input schema (POST/PUT)
4. Handler executes with typed context: `{ req, env, body, params, searchParams, claims, sentry, waitUntil }`
5. Response validated against Zod output schema
6. CORS + security headers applied automatically

### Key conventions

- **Zod v4** — imported as `zod/v4` (not `zod`)
- **ESM only** — `"type": "module"` with `verbatimModuleSyntax` in tsconfig
- **Strict TypeScript** — `strict: true`, `noUncheckedIndexedAccess: true`, `isolatedModules: true`
- **Node 24.9+** required, pnpm 10.30+ via Corepack
- **oxfmt** — formatter (100 char print width, sorted imports), configured in `oxfmt.config.mjs`
- **oxlint** — type-aware linter via `oxlint-tsgolint`, configured in `oxlint.config.mjs`. Not ESLint or Prettier; don't add their configs or disable comments
- **Testing** — Vitest with `@cloudflare/vitest-pool-workers` pool; globals enabled (no imports needed for `describe`, `it`, `expect`)
