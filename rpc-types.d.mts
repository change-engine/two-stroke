/**
 * The declarations of the Worker's src/rpc.ts, and of each module of src they refer to, keyed by path from src; null
 * when it has no src/rpc.ts. `root` is the Worker's directory, the working directory by default.
 */
export declare function emitRpcTypes(root?: string): Record<string, string> | null;

/**
 * Vite plugin that builds the declarations of a Worker's src/rpc.ts into it, as two-stroke's GET /doc/rpc serves them
 * to the engines that call its RPC entrypoint, which api-types pulls them from. Applies to builds only.
 */
export declare function rpcTypes(root?: string): {
  name: string;
  apply: "build";
  transform: (code: string, id: string) => { code: string; map: null } | null;
};
