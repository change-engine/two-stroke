#!/usr/bin/env node
"use strict";
import fs from "fs";
import { cmd } from "../src/cmd.mjs";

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

fs.writeFileSync("src/release.ts", `export default "${release}";`);

// The secrets arrive as JSON on stdin, which cf reads as it deploys, so they go up with the Worker's version and never
// touch the disk. Every command before it runs without stdin, so none can consume them first. stdin has to be the
// pipe the caller gives deploy: /dev/stdin can't be opened on the socket Node would pipe a buffer through.
const beforeDeploy = /** @type {const} */ ({ stdin: "ignore" });

cmd(`sentry release create ${release} --finalize`, [], beforeDeploy);

// Tries the Sentry repository integration first, then falls back to the local git history.
cmd(`sentry release set-commits ${release}`, [], beforeDeploy);

// The mode picks the Worker from cloudflare.config.ts, as --env picked it from wrangler.jsonc.
cmd(`cf-wrangler build --mode ${env}`, [], beforeDeploy);
cmd(`cf deploy --prebuilt --mode ${env} --secrets-file /dev/stdin`);

// The Worker cf deploys is the one wrangler built, as it is, so upload the sourcemaps from that build. --no-rewrite:
// the files are already deployed, so injecting debug IDs now would make the uploaded files differ from the deployed
// ones. --no-wait: don't fail a deploy that has already gone out on Sentry's processing.
cmd(
  `sentry sourcemap upload --release ${release} --no-rewrite --no-wait .cloudflare/output/v1/workers/default/bundle`,
);
