import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/fake" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "two-stroke",
    compatibilityDate: "2026-11-27",
    compatibilityFlags: ["webcrypto_modern_algorithms"],
    entrypoint,
    env: {
      TOKEN_ISSUER: bindings.text<string>("https://issuer.example.com"),
      TOKEN_AUDIENCE: bindings.text<string>("fake"),
      // PBKDF2 hash of "secret"
      API_KEY: bindings.text<string>(
        "AAAA5lB5MJ+hxn6eMHDqzhvo7AAD6NOVOrGlR0YA1JY/hUZN4qvwjdPRwfn5MSvD6Z3m+kN2",
      ),
      SENTRY_DSN: bindings.text<string>("https://public@sentry.example.com/1"),
      SENTRY_ENVIRONMENT: bindings.text<string>("test"),
    },
  },
});
