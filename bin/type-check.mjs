#!/usr/bin/env node
"use strict";
import fs from "fs";
import { cmd } from "../src/cmd.mjs";

// Builds as deploy does, to find what only bundling finds, and generates Env and the runtime types from
// cloudflare.config.ts, into .cloudflare: they aren't committed.
if (fs.existsSync("cloudflare.config.ts")) {
  cmd("cf build");
  cmd("cf workers types");
}
cmd("tsc --noEmit");
