# two-stroke

A minimalist framework for Cloudflare Workers with built-in routing, authentication, and validation.

## Installation

```bash
npm install two-stroke
```

## Quick Start

```typescript
import { twoStroke } from "two-stroke";
import { z } from "zod/v4";

const app = twoStroke("My API", "1.0.0");

app.get(app.noAuth, "/hello", z.object({ message: z.string() }), async () => ({
  body: { message: "Hello, World!" },
}));

export default app;
```

The `twoStroke` function returns an object that directly satisfies the Cloudflare Workers `ExportedHandler` interface — export it as `default` and it handles `fetch`, `queue`, `scheduled`, and `email` events.

### The entry module

`cloudflare.config.ts` imports the Worker's entry module (`import * as entrypoint from "./src/index" with { type: "cf-worker" }`), which types `exports` and `ctx.exports` from it, and `cf` infers `Env` from that config. So the type of anything the entry module exports can't be inferred from code that reads `Env`: TypeScript reports the loop as `'default' implicitly has type 'any'` (TS7022) or a type that `circularly references itself` (TS2615) in `cloudflare.config.ts`. Export only what the runtime calls, with declared types: the `TwoStroke` app, or a handler declared as `ExportedHandler<Env>`, and the Durable Object classes, whose methods declare their return types. Keep everything else unexported.

```typescript
const worker: ExportedHandler<Env> = {
  ...app,
  fetch: async (req, env, ctx): Promise<Response> => app.fetch(req, env, ctx),
};
export default worker;
```

A Worker reaches its own Durable Objects through `ctx.exports` (or `exports` from `cloudflare:workers`) rather than an `env` binding.

## API Reference

### `twoStroke(title, release, origin?)`

Creates a new application instance.

| Parameter | Type                                 | Description                                                                                                                                                                           |
| --------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`   | `string`                             | API title, used in the generated OpenAPI spec.                                                                                                                                        |
| `release` | `string`                             | Release version, used for Sentry and OpenAPI.                                                                                                                                         |
| `origin`  | `(origin: string \| null) => string` | Optional. Returns the `Access-Control-Allow-Origin` value for a given request origin. If omitted, defaults to `"*"`. In staging environments, `localhost` origins are always allowed. |

Handlers get the Worker's `Env`, which `cf` generates from `cloudflare.config.ts`. To add a value the runtime puts there that the config doesn't declare, extend `Cloudflare.Env`:

```typescript
declare global {
  namespace Cloudflare {
    interface Env {
      OAUTH_PROVIDER: OAuthHelpers;
    }
  }
}
```

Every mode's environment must include `SENTRY_DSN` and `SENTRY_ENVIRONMENT` string bindings. These are used automatically to initialize Sentry on every request, queue batch, scheduled event, and email.

Returns an object with the following methods:

---

### Route Registration

All route methods register an HTTP endpoint with authentication, validation, and a handler.

#### `app.get(auth, path, output, handler, params?)`

Registers a `GET` route.

| Parameter | Type                              | Description                                                                                                  |
| --------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `auth`    | `(c: { req, env }) => Promise<A>` | Authentication function.                                                                                     |
| `path`    | `string`                          | URL path pattern (e.g. `"/users/{userId}"`).                                                                 |
| `output`  | `ZodType`                         | Zod schema validating the response body.                                                                     |
| `handler` | `Handler`                         | Async function handling the request.                                                                         |
| `params`  | `ZodObject`                       | Optional. Zod object schema for query parameters. When provided, these appear in the generated OpenAPI spec. |

#### `app.post(auth, path, input, output, handler, params?)`

Registers a `POST` route.

| Parameter | Type                              | Description                                                                                                                                                                                                                                      |
| --------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `auth`    | `(c: { req, env }) => Promise<A>` | Authentication function.                                                                                                                                                                                                                         |
| `path`    | `string`                          | URL path pattern.                                                                                                                                                                                                                                |
| `input`   | `ZodType \| undefined`            | Zod schema validating the request body. Pass `undefined` for routes that don't require a body, or if you want to handle the body yourself (e.g a stream). Accepts both `application/json` and `application/x-www-form-urlencoded` content types. |
| `output`  | `ZodType`                         | Zod schema validating the response body.                                                                                                                                                                                                         |
| `handler` | `Handler`                         | Async function handling the request.                                                                                                                                                                                                             |
| `params`  | `ZodObject`                       | Optional. Zod object schema for query parameters.                                                                                                                                                                                                |

#### `app.put(auth, path, input, output, handler)`

Registers a `PUT` route. Same signature as `post` (without the optional `params`).

#### `app.delete(auth, path, output, handler, params?)`

Registers a `DELETE` route. Same signature as `get`.

---

### Path Parameters

Path parameters use `{name}` syntax and are automatically extracted via regex:

```typescript
app.get(
  app.noAuth,
  "/users/{userId}/posts/{postId}",
  z.object({ title: z.string() }),
  async ({ params }) => {
    // params.userId and params.postId are typed as string
    return { body: { title: "Hello" } };
  },
);
```

The `ExtractParameterNames<P>` utility type extracts parameter names from the path string at compile time, so `params` is fully typed.

---

### Handler Context

Every route handler receives a single context object:

```typescript
async (c: {
  req: Request;              // Original Cloudflare Request
  env: T;                    // Environment bindings
  body: z.infer<I>;          // Parsed & validated request body (undefined for GET/DELETE)
  params: { ... };           // Extracted path parameters, typed from the path string
  searchParams: URLSearchParams;  // URL query parameters
  claims: A;                 // Authentication claims (type depends on auth method)
  sentry: Toucan;            // Sentry instance for error tracking
  waitUntil: (p: Promise<void>) => void;  // Extend request lifetime
}) => Promise<Response>
```

Handlers must return an object with a `body` and optional `status` and `headers`:

```typescript
// Success (200 is the default)
return { body: { id: "123" } };

// Redirect
return { body: { url: "/new-location" }, status: 302, headers: { Location: "/new-location" } };

// Error
return { body: { error: "Not found" }, status: 404 };
```

Valid status codes for typed success responses are `200` (default), `301`, and `302`. Any other numeric status is allowed when the body is `{ error: string }` or omitted.

---

### Authentication

#### `app.noAuth`

No authentication. The `claims` value is `null`.

```typescript
app.get(app.noAuth, "/public", outputSchema, handler);
```

#### `app.pbkdf(key, customHeaderName?)`

PBKDF2 key verification. Validates a `Bearer` or `token` scheme credential against a hashed secret stored in the environment. The `claims` value is `void`.

| Parameter          | Type        | Description                                                                       |
| ------------------ | ----------- | --------------------------------------------------------------------------------- |
| `key`              | `StringVar` | Name of the string var holding the PBKDF2 hash.                                   |
| `customHeaderName` | `string`    | Optional. Header name to read the credential from. Defaults to `"Authorization"`. |

```typescript
app.get(app.pbkdf("API_KEY_HASH"), "/protected", outputSchema, handler);

// With custom header
app.get(app.pbkdf("API_KEY_HASH", "X-Api-Key"), "/protected", outputSchema, handler);
```

#### `app.jwt<J>(key, audience)`

JWT verification using JWK (JSON Web Keys). Fetches the OIDC configuration and JWKS from the issuer URL, then verifies the token. The `claims` value is typed as `J`.

| Parameter  | Type        | Description                                           |
| ---------- | ----------- | ----------------------------------------------------- |
| `key`      | `StringVar` | Name of the string var holding the issuer URL.        |
| `audience` | `StringVar` | Name of the string var holding the expected audience. |

```typescript
type Claims = { sub: string; email: string };

app.get(
  app.jwt<Claims>("AUTH_ISSUER", "AUTH_AUDIENCE"),
  "/me",
  z.object({ email: z.string() }),
  async ({ claims }) => ({
    // claims is typed as Claims
    body: { email: claims.email },
  }),
);
```

Authentication failures return `401` with a `WWW-Authenticate: Bearer` header.

---

### Queue Handling

#### `app.queueHandler(input, handler)`

Registers a queue consumer. Only one queue handler can be registered per app.

| Parameter | Type                                                        | Description                                          |
| --------- | ----------------------------------------------------------- | ---------------------------------------------------- |
| `input`   | `ZodType`                                                   | Zod schema for validating each message in the batch. |
| `handler` | `(c: { env, batch, sentry, parsedBatch }) => Promise<void>` | Async function processing the batch.                 |

The `parsedBatch` is an array of `ZodSafeParseResult` objects, one per message, allowing you to handle valid and invalid messages individually.

```typescript
app.queueHandler(
  z.object({ userId: z.string(), action: z.string() }),
  async ({ batch, parsedBatch, env }) => {
    for (let i = 0; i < batch.messages.length; i++) {
      const result = parsedBatch[i];
      if (result.success) {
        console.log(result.data.userId, result.data.action);
        batch.messages[i].ack();
      } else {
        batch.messages[i].retry();
      }
    }
  },
);
```

### `addToQueue(queue, message, config?)`

Standalone utility for sending messages to a queue with exponential backoff retry.

```typescript
import { addToQueue } from "two-stroke";

await addToQueue(env.MY_QUEUE, { userId: "123", action: "sync" });
```

| Config Option   | Type     | Default | Description                                                  |
| --------------- | -------- | ------- | ------------------------------------------------------------ |
| `retries`       | `number` | `5`     | Maximum number of send attempts.                             |
| `backoffFactor` | `number` | `2`     | Base for exponential backoff (in seconds: `factor^attempt`). |

All other properties on `config` are forwarded to the Cloudflare `Queue.send()` options (e.g. `contentType`, `delaySeconds`).

---

### Scheduled Tasks

#### `app.schedule(cron, handler)`

Registers a cron-triggered handler. Multiple schedules can be registered.

| Parameter | Type                                    | Description                                                                 |
| --------- | --------------------------------------- | --------------------------------------------------------------------------- |
| `cron`    | `string`                                | Cron expression (must match a scheduled trigger in `cloudflare.config.ts`). |
| `handler` | `(c: { env, sentry }) => Promise<void>` | Async function to run on schedule.                                          |

```typescript
app.schedule("0 * * * *", async ({ env, sentry }) => {
  // Runs every hour
});

app.schedule("0 0 * * *", async ({ env }) => {
  // Runs daily at midnight
});
```

---

### Email Handling

#### `app.emailHandler(handler)`

Registers an email handler for Cloudflare Email Routing. Only one email handler can be registered per app.

| Parameter | Type                                             | Description                          |
| --------- | ------------------------------------------------ | ------------------------------------ |
| `handler` | `(c: { env, message, sentry }) => Promise<void>` | Async function processing the email. |

The `message` is a Cloudflare `ForwardableEmailMessage`.

```typescript
app.emailHandler(async ({ message, env }) => {
  console.log(`Email from ${message.from} to ${message.to}`);
  await message.forward("archive@example.com");
});
```

---

### OpenAPI Documentation

A `GET /doc` endpoint is automatically registered and serves an OpenAPI 3.1.0 specification generated from all registered routes. It includes:

- Path and query parameters (from path patterns and `params` schemas)
- Request body schemas (from `input`)
- Response body schemas (from `output`)
- Security requirements (routes using auth other than `noAuth` are marked with bearer auth)
- Standard `400` and `500` error response schemas

---

### RPC entrypoints

A Worker can offer other Workers an RPC entrypoint: a `WorkerEntrypoint` class named `Rpc` in `src/rpc.ts`, which the entry module also exports. Its methods' types are inferred from their implementations, and the Workers calling it get them as declarations:

- **Serving them**: with `rpcTypes()` from `two-stroke/rpc-types.mjs` among the plugins of its `vite.config.ts`, the Worker's build emits the declarations of `src/rpc.ts` and of the modules in `src` they refer to, and `GET /doc/rpc` serves them as JSON, one entry per file. Callers get those modules' declarations too, so keep the methods' input schemas and types in a module that imports only what every caller has, such as zod. Declarations that refer outside `src` fail the build.
- **Pulling them**: `api-types` fetches `/doc/rpc` beside `/doc` and writes each file into `src/__definitions__/<host>-rpc/`, whose `rpc.ts` the caller's `cloudflare.config.ts` imports to type its binding. They are written as `.ts`, not `.d.ts`, so that the type-check reports their errors: one it skipped, such as a package the caller lacks, would leave the binding's types `any`.
- **Testing with them**: `vitestConfig({ rpcFakes: ["TRACKING"] })` binds `TRACKING` to the `WorkerEntrypoint` class of that name that `test/rpc-fakes.ts` exports, which can declare `implements Pick<Rpc, "method">`. It runs in the tests' own isolate, so a test can spy on its prototype. Until `test/rpc-fakes.ts` exists, the bindings keep the mocks `miniflare.serviceBindings` gives them, so a binding can move to RPC before the Worker's code and tests do. Catch a rejection with `.catch()` rather than `expect(...).rejects`, whose look at the RPC promise's properties starts pipelined calls on it.

**Changing a method**: each caller is built against the declarations the deployment served when it pulled them, and calls the method that way until it is rebuilt. Change a method only in ways those calls still satisfy, such as an optional input or more in what it returns. Anything else is a new method, and the old one stays until nothing calls it.

---

### Request & Response Behavior

**Request validation**: `POST` and `PUT` bodies are validated against the `input` schema. Invalid bodies return `400` with an `error` message and Zod `issues` array.

**Response validation**: `200` responses are validated against the `output` schema. Validation failures are logged but the response is still sent (the schema acts as a development-time warning, not a gate).

**CORS**: All responses include `Access-Control-Allow-Origin`. `OPTIONS` requests are handled automatically with a `204` and appropriate headers allowing `GET`, `HEAD`, `PUT`, `POST`, `DELETE` methods and `Authorization`, `Content-Type` headers.

**Security headers**: All responses include `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: default-src 'self'`. Custom headers from the handler are preserved and take precedence.

**Content types**: Responses default to `application/json`. Handlers can override this via the `headers` return value — when `Content-Type` is not `application/json`, the body is sent as-is without JSON serialization.

**Errors**: Unhandled exceptions return `500` and are reported to Sentry. Authentication failures return `401`.

**404**: Unmatched routes return an empty `404` response.

---

## Calling Other Engines

### `createClient<paths>(options?)`

A typed `fetch` client for the `paths` types that `api-types` writes. Each call's path, params, body and results are checked against the engine's OpenAPI document. It runs in Workers and browsers, and has openapi-fetch's call shape and results, so moving a caller off openapi-fetch only changes the import.

```ts
import createClient from "two-stroke/src/api-client";

import type { paths } from "./__definitions__/example.changeengine.com-definitions";

const example = createClient<paths>({
  baseUrl: "https://example.changeengine.com",
  headers: { Authorization: `Bearer ${token}` },
});

const { data, error } = await example.GET("/users/{id}", { params: { path: { id } } });
```

- **Options**: `baseUrl`; `headers`, sent with every call; `fetch`, `globalThis.fetch` unless given, such as a service binding's (`fetch: (request) => env.EXAMPLE.fetch(request)`); and any other `RequestInit`.
- **Each call**: `params.path` and `params.query` (arrays repeat the name), a `body` sent as JSON, `headers` that win over the client's, and any other `RequestInit`, such as `signal`. `GET`, `POST`, `PUT`, `PATCH` and `DELETE`.
- **Result**: `{ data, response }` for a 2xx and `{ error, response }` otherwise, each typed from the document. A body is parsed as JSON; an error body that is not JSON is its text, and an empty body is `undefined`.
- **Not covered**: middleware, custom serializers, `parseAs`, form or `FormData` bodies, and `request()`.

---

## Testing Utilities

Two-stroke exports testing utilities from `two-stroke/test` designed for use with Vitest and `@cloudflare/vitest-plugin`.

### Vitest config

`two-stroke/vitest.config.mjs` is a stock config: the Workers pool reading `cloudflare.config.ts` in Vitest's mode (`test`, or what `--mode` gives), globals, console interception off (it can deadlock the run, [workers-sdk#15719](https://github.com/cloudflare/workers-sdk/issues/15719)), a 30s test timeout, and Vitest's default excludes plus `.claude/worktrees/**`. Use it as-is:

```typescript
// vitest.config.ts
export { default } from "two-stroke/vitest.config.mjs";
```

The pool plugin's options can't be changed once it is built, so to pass Miniflare options, build the config with `vitestConfig()` instead:

```typescript
import { vitestConfig } from "two-stroke/vitest.config.mjs";
import * as serviceBindings from "./test/service-mocks.ts";

export default vitestConfig({ miniflare: { serviceBindings } });
```

Extend either with `mergeConfig`, which appends arrays such as `exclude` rather than replacing them:

```typescript
import { vitestConfig } from "two-stroke/vitest.config.mjs";
import { defineConfig, mergeConfig } from "vitest/config";

export default mergeConfig(vitestConfig(), defineConfig({ test: { testTimeout: 60_000 } }));
```

Because the settings live in the config file, editor integrations such as the VS Code Vitest extension pick them up too, not only the `test` command.

### `setupTests<Paths>()`

Initializes the test environment. Call once per test file. Returns:

| Property                            | Type                                              | Description                                                                                                                                              |
| ----------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`                               | `URL`                                             | Base URL (`https://example.com/`).                                                                                                                       |
| `fetchMock`                         | `MockAgent`                                       | Cloudflare's fetch mock (from `cloudflare:test`). Activated with `disableNetConnect()` in `beforeAll`.                                                   |
| `client`                            | `Client<Paths>`                                   | An `openapi-fetch` client pointed at the worker, typed with the `Paths` generic (typically generated from the OpenAPI spec).                             |
| `waitForQueue(trigger)`             | `(trigger: () => Promise<void>) => Promise<void>` | Triggers an action and waits until the queue batch finishes processing.                                                                                  |
| `fakeJWK(issuer, audience, claims)` | `(issuer, audience, claims) => Promise<string>`   | Generates an RS256-signed JWT for testing. Automatically mocks the OIDC discovery and JWKS endpoints on the issuer URL. Returns the signed token string. |

```typescript
import { setupTests } from "two-stroke/test";

import type { paths } from "./api";

const { client, fetchMock, fakeJWK, waitForQueue } = await setupTests<paths>();

describe("GET /hello", () => {
  it("returns a greeting", async () => {
    const { data, response } = await client.GET("/hello");
    expect(response.status).toBe(200);
    expect(data?.message).toBe("Hello, World!");
  });
});
```

### `recordRequest(cb, statusCode, data, responseOptions?)`

Creates a fetch mock reply handler that captures the JSON request body and returns a fixed response. Useful for intercepting outgoing API calls.

```typescript
let captured: unknown;
fetchMock
  .get("https://api.example.com")
  .intercept({ method: "POST", path: "/webhook" })
  .reply(
    recordRequest(
      (data) => {
        captured = data;
      },
      200,
      { ok: true },
    ),
  );
```

### `recordFormRequest(cb, statusCode, data, responseOptions?)`

Same as `recordRequest` but parses the body as `application/x-www-form-urlencoded`.

### `recordFirehoseRequest(cb, statusCode, data, responseOptions?)`

Same as `recordRequest` but also decodes and parses a base64-encoded `Record.Data` field from the JSON body (for AWS Firehose-style payloads). Calls `cb` twice: once with the raw body and once with the decoded inner payload.

---

## Module Federation

`federationEntry(name, shared)` from `two-stroke/federation.mjs` names a remote's entry `<name>_entry-<hash>.js`, hashing the installed major version of each shared library. A major upgrade gives a new name, so the host keeps loading the old entry until it is released with the same majors. Remote and host must pass the same list.

```typescript
// Remote vite.config.ts
import { federationEntry } from "two-stroke/federation.mjs";

const shared = { react: { singleton: true }, "react-dom": { singleton: true } };

federation({ name: "remote", filename: federationEntry("remote", Object.keys(shared)), shared });
```

```typescript
// Host vite.config.ts
remotes: {
  remote: { type: "module", name: "remote", entry: `/${federationEntry("remote", ["react", "react-dom"])}` },
},
```

Deploy with `bulk entry $(basename dist/remote_entry-*.js)`.

A shared library is shared by its bare name only, and the runtime loads the highest version any app offers. A deep import such as `@mui/material/Tabs`, which @mui/lab and MUI X use, bundles a second copy, and components whose halves come from different copies lose their React context. `muiMaterialShare()` rewrites each deep import that `@mui/material`'s root re-exports into the bare name, so the app runs one copy. Add it to every app that shares `@mui/material`:

```typescript
import { federationEntry, muiMaterialShare } from "two-stroke/federation.mjs";

plugins: [muiMaterialShare(), federation({ /* … */ })],
```

## CLI Commands

Two-stroke provides executable bin scripts. In consuming projects, these are available directly as commands (e.g. `npx dev`, `npx test`). For framework development, run them with `pnpm`:

### `dev`

Starts the Worker's local development server with `cf dev`, passing on its arguments.

The Worker is configured in `cloudflare.config.ts`, whose mode (`--mode`) picks the deployment. `cf` builds and serves it with the Cloudflare Vite plugin, so a Worker has a `vite.config.ts` with `cloudflare()` among its plugins, where the dev server's port goes (`server.port`). Vitest reads `vitest.config.ts` instead, so the plugin stays out of the tests. A frontend built apart can be Vite's `publicDir`, which becomes the Worker's static assets. Add `.cloudflare` to `.gitignore`, and `.cloudflare/types/index.d.ts` to the tsconfig's `types`.

### `test`

Builds the worker with `cf build`, generates TypeScript types from the OpenAPI spec into `test/api.d.ts`, then runs `vitest`. Passes all arguments through to vitest (e.g. `test --watch`, `test src/users.test.ts`).

### `lint`

Runs [oxlint](https://oxc.rs/docs/guide/usage/linter) (type-aware, with unused disable directives reported as errors) followed by `oxfmt --check`. Fails on any violation. If the project has a `cloudflare.config.ts`, it first generates `Env` and the runtime types from it with `cf workers types`, as the type-aware rules read them.

### `format`

Runs [oxfmt](https://oxc.rs/docs/guide/usage/formatter) to format files, followed by `oxlint --fix`.

### `type-check`

Runs `cf build`, to find what only bundling finds, and `cf workers types`, which generates `Env` and the runtime types, followed by `tsc --noEmit`.

### `deploy <env> <version>`

Deploys the worker to a Cloudflare environment with Sentry release tracking:

1. Writes the version to `src/release.ts`
2. Creates and finalizes a Sentry release, and sets its commits
3. Builds with `cf build --mode <env>`
4. Deploys that build with `cf deploy --prebuilt`, uploading the secrets it reads as JSON on stdin with the new version
5. Uploads the build's sourcemaps to Sentry: the Vite plugin writes them

Needs `@sentry/cli` 4 or later (its command is `sentry`) and `SENTRY_AUTH_TOKEN`. The Sentry org and project are `SENTRY_ORG` and `SENTRY_PROJECT`, or when unset the repository's owner (`GITHUB_REPOSITORY_OWNER`) and the package's name.

### `api-types <urls>`

Generates TypeScript type definitions from live OpenAPI endpoints. Accepts a comma-separated list of service URLs. Fetches `/doc` from each, converts to TypeScript via `openapi-typescript`, and writes definition files to `src/__definitions__/`. From a service that serves `/doc/rpc`, it also writes its RPC entrypoint's declarations (see RPC entrypoints).

### `bulk <entry|rest> <entryfile>`

Uploads files from `dist/` to a Cloudflare KV namespace. Used for serving static assets.

- `bulk entry index.html` — uploads only the entry file (with `nocache` cache control)
- `bulk rest index.html` — uploads everything except the entry file (with immutable cache control)

Requires `NAMESPACE` and `DOMAIN` environment variables, and `cf`, authenticated with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Each file is its own `cf kv keys put --file`: `cf kv keys bulk-put` takes its JSON only as an argument, which can't hold a bundle.

### `check-remotes`

Run in a module federation host before deploying it. Loads `vite.config.ts` as `vite build` would and fetches each federation remote's entry from `https://$DOMAIN`. Fails unless every entry is served as JavaScript, so a host built against new shared majors can't go out before its remotes have.

## License

MIT
