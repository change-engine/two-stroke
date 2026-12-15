/** The version tag of a worker deployed with this RPC contract (its src/rpc.d.ts). */
export declare function rpcTag(contract: string): string;

/** A bound worker that serves RPC: its repo, which has the contract, and its name in each env. */
export interface RpcWorker {
  repository: string;
  local: string;
  staging: string;
  prod: string;
}

/** Each bound worker that serves RPC, by name, as ecu writes it to src/rpc-definitions.json. */
export type RpcDefinitions = Record<string, RpcWorker>;

/** Why a copied contract is not the one live: another tag, no tag, or no copy. */
export interface StaleContract {
  worker: string;
  reason: "differs" | "untagged" | "missing";
}

/** The bound workers whose contract live in `env` is not the copy. */
export declare function staleContracts(
  definitions: RpcDefinitions,
  env: string,
  readers: {
    readCopy: (worker: string) => string | undefined;
    liveTags: (name: string) => (string | undefined)[];
  },
): StaleContract[];

/** Writes each contract to src/__definitions__/<worker>/, with a config for `wrangler types -c`. */
export declare function copyContracts(
  definitions: RpcDefinitions,
  options: { root?: string; contractOf: (repository: string) => string },
): void;
