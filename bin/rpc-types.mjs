#!/usr/bin/env node
"use strict";
import { cmd } from "../src/cmd.mjs";
import { DEFINITIONS, contractFromGit, copyContracts, readDefinitions } from "../src/rpc.mjs";

// Copies the RPC contract of each worker in src/rpc-definitions.json, then types the bindings to
// them. Commit what it writes: deploy checks each copy against the worker live in that env.
const definitions = readDefinitions();
if (!definitions) {
  console.error(
    `No ${DEFINITIONS}: ecu writes it when this worker binds to a worker's RpcEntrypoint.`,
  );
  process.exit(1);
}
copyContracts(definitions, { contractOf: contractFromGit });
cmd(
  "wrangler types --env-file=/dev/null --strict-vars=false -c wrangler.jsonc",
  Object.keys(definitions).flatMap((worker) => [
    "-c",
    `src/__definitions__/${worker}/wrangler.jsonc`,
  ]),
);
