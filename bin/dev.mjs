#!/usr/bin/env node
"use strict";
import { cmd } from "../src/cmd.mjs";

// Cf dev, like cf build, would run Vite, which the Workers have for Vitest: cf-wrangler is wrangler's entry point for
// what cf hands a Worker without the Cloudflare Vite plugin, and reads cloudflare.config.ts and wrangler.config.ts.
cmd("cf-wrangler dev");
