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

cmd(`wrangler secret bulk /dev/stdin --env ${env}`);

cmd(`sentry release create ${release} --finalize`);

// Tries the Sentry repository integration first, then falls back to the local git history.
cmd(`sentry release set-commits ${release}`);

cmd(`wrangler deploy --env ${env} --outdir dist`);

// --no-rewrite: the files are already deployed, so injecting debug IDs now would make the uploaded files differ
// from the deployed ones. --no-wait: don't fail a deploy that has already gone out on Sentry's processing.
cmd(`sentry sourcemap upload --release ${release} --no-rewrite --no-wait dist`);
