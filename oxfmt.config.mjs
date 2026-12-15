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
  // Ecu writes the Workers' cloudflare.config.ts and vite.config.ts.
  ignorePatterns: ["cloudflare.config.ts", "vite.config.ts"],
});
