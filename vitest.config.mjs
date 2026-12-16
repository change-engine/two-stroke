import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { kCurrentWorker } from "miniflare";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { configDefaults, defineConfig } from "vitest/config";

const TEST_MAIN = ".cloudflare/vitest-main.ts";
const RPC_FAKES = "test/rpc-fakes.ts";

/**
 * The Worker as its tests run it: the Worker's own exports, and from test/rpc-fakes.ts a stand-in, named after its
 * binding, for each RPC entrypoint it calls. A stand-in runs in the Worker's own isolate, so a test can spy on it.
 */
function rpcFakesOptions(main, rpcFakes) {
  mkdirSync(".cloudflare", { recursive: true });
  writeFileSync(
    TEST_MAIN,
    `// Written by two-stroke's vitestConfig
export * from "../${main}";
export { default } from "../${main}";
export { ${rpcFakes.join(", ")} } from "../${RPC_FAKES}";
`,
  );
  return {
    main: `./${TEST_MAIN}`,
    // Exports are guessed without bundling, which can't see through export *: name the stand-ins
    additionalExports: Object.fromEntries(rpcFakes.map((name) => [name, "WorkerEntrypoint"])),
    serviceBindings: Object.fromEntries(
      rpcFakes.map((name) => [name, { name: kCurrentWorker, entrypoint: name }]),
    ),
  };
}

export function vitestConfig({ miniflare, rpcFakes = [], main = "src/index.ts" } = {}) {
  // Until the Worker has its stand-ins, its bindings keep the HTTP mocks miniflare.serviceBindings gives them: so a
  // binding can move to an RPC entrypoint before the Worker's code and tests do.
  const fakes =
    rpcFakes.length > 0 && existsSync(RPC_FAKES) ? rpcFakesOptions(main, rpcFakes) : undefined;
  return defineConfig({
    plugins: [
      // Cloudflare.config.ts, in Vitest's mode: "test" unless --mode says otherwise.
      cloudflareTest({
        config: true,
        ...(fakes && { main: fakes.main, additionalExports: fakes.additionalExports }),
        miniflare: fakes
          ? {
              ...miniflare,
              serviceBindings: { ...miniflare?.serviceBindings, ...fakes.serviceBindings },
            }
          : miniflare,
      }),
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
