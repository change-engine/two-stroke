import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { configDefaults, defineConfig } from "vitest/config";

export function vitestConfig({ miniflare } = {}) {
  return defineConfig({
    plugins: [
      // Cloudflare.config.ts, in Vitest's mode: "test" unless --mode says otherwise.
      cloudflareTest({ config: true, miniflare }),
    ],
    test: {
      // A log from another I/O context (queue handler, waitUntil) can deadlock the run after the
      // last test: https://github.com/cloudflare/workers-sdk/issues/15719
      disableConsoleIntercept: true,
      globals: true,
      testTimeout: 30_000,
      // Claude Code checks out other branches here; their tests are not this project's.
      exclude: [...configDefaults.exclude, ".claude/worktrees/**"],
    },
  });
}

export default vitestConfig();
