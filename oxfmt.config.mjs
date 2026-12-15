import { defineConfig } from "oxfmt";

export default defineConfig({
  sortImports: {
    newlinesBetween: false,
    groups: [
      ["value-builtin", "value-external"],
      ["value-internal", "value-parent", "value-sibling", "value-index"],
      { newlinesBetween: true },
      "type-import",
      "unknown",
    ],
  },
  // A copied RPC contract must keep its bytes, or its tag is not the live one's (rpc-types).
  ignorePatterns: ["worker-configuration.d.ts", "wrangler.jsonc", "**/__definitions__/**"],
});
