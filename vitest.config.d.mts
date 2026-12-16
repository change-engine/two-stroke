import type { cloudflareTest } from "@cloudflare/vitest-plugin";
import type { UserConfig } from "vitest/config";

export interface VitestConfigOptions {
  /** Extra Miniflare options, such as `serviceBindings`. */
  miniflare?: NonNullable<Parameters<typeof cloudflareTest>[0]>["miniflare"];
  /**
   * The bindings to another Worker's RPC entrypoint that tests answer with a stand-in: a `WorkerEntrypoint` class
   * that test/rpc-fakes.ts exports under the binding's name. Until that file exists, the bindings keep the mocks
   * `miniflare.serviceBindings` gives them.
   */
  rpcFakes?: string[];
  /** The Worker's main module, from its directory: `src/index.ts` by default. Read only with `rpcFakes`. */
  main?: string;
}

export declare function vitestConfig(options?: VitestConfigOptions): UserConfig;

declare const config: UserConfig;
export default config;
