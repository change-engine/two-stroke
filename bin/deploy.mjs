#!/usr/bin/env node
"use strict";
import fs from "fs";
import { cmd, output } from "../src/cmd.mjs";
import { copyPath, readDefinitions, rpcTag, staleContracts } from "../src/rpc.mjs";

const env = process.argv[2];
const release = process.argv[3];
// The app's Sentry project has its package's name. The working directory usually has it too, but not on every
// runner: Forgejo's host executor runs jobs in hostexecutor/.
const project = JSON.parse(fs.readFileSync("package.json", "utf8")).name;

// The sentry CLI (v4) takes the org and project from SENTRY_ORG and SENTRY_PROJECT: `sourcemap upload` has no flags
// for them. Unless set, they are the repository's owner and the package's name.
const owner = process.env.GITHUB_REPOSITORY_OWNER;
if (owner) process.env.SENTRY_ORG ??= owner;
process.env.SENTRY_PROJECT ??= project;

// Stop before anything changes when a copied RPC contract is not the one live in this env.
const wrangler = (args) => JSON.parse(output("wrangler", [...args, "--json", "--env", env])),
  stale = staleContracts(readDefinitions(), env, {
    readCopy: (worker) =>
      fs.existsSync(copyPath(worker)) ? fs.readFileSync(copyPath(worker), "utf8") : undefined,
    liveTags: (name) =>
      wrangler(["deployments", "status", "--name", name]).versions.map(
        ({ version_id: id }) =>
          wrangler(["versions", "view", id, "--name", name]).annotations?.["workers/tag"],
      ),
  }),
  problems = {
    differs: `its contract live in ${env} is not the copy here. Run rpc-types and commit the copy.`,
    untagged: `its version live in ${env} has no contract tag. Deploy it with this two-stroke first.`,
    missing: "there is no copy of its contract. Run rpc-types and commit the copy.",
  };
for (const { worker, reason } of stale) console.error(`${worker}: ${problems[reason]}`);
if (stale.length) process.exit(1);

fs.writeFileSync("src/release.ts", `export default "${release}";`);

cmd(`wrangler secret bulk /dev/stdin --env ${env}`);

cmd(`sentry release create ${release} --finalize`);

// Tries the Sentry repository integration first, then falls back to the local git history.
cmd(`sentry release set-commits ${release}`);

// A worker that serves RPC tags each version with its contract, for the check above.
cmd(
  `wrangler deploy --env ${env} --outdir dist`,
  fs.existsSync("src/rpc.d.ts") ? ["--tag", rpcTag(fs.readFileSync("src/rpc.d.ts", "utf8"))] : [],
);

// --no-rewrite: the files are already deployed, so injecting debug IDs now would make the uploaded files differ
// from the deployed ones. --no-wait: don't fail a deploy that has already gone out on Sentry's processing.
cmd(`sentry sourcemap upload --release ${release} --no-rewrite --no-wait dist`);
