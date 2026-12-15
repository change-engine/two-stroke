#!/usr/bin/env node
"use strict";
import fs from "fs";
import { cmd } from "../src/cmd.mjs";

// Env and the runtime types, which oxlint's type-aware rules read: cf generates them from cloudflare.config.ts, into
// .cloudflare, and they aren't committed.
if (fs.existsSync("cloudflare.config.ts")) {
  cmd("cf workers types");
}
cmd("oxlint --report-unused-disable-directives-severity=error");
cmd("oxfmt --check");
