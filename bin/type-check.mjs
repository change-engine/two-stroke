#!/usr/bin/env node
"use strict";
import fs from "fs";
import { cmd } from "../src/cmd.mjs";

// Builds as deploy does, to find what only bundling finds. wrangler generates Env and the runtime types from
// cloudflare.config.ts as it builds, into .cloudflare, and they aren't committed. cf build would run Vite: see dev.
if (fs.existsSync("cloudflare.config.ts")) {
  cmd("cf-wrangler build");
}
cmd("tsc --noEmit");
