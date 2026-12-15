#!/usr/bin/env node
"use strict";
import { cmd } from "../src/cmd.mjs";

// The Worker's dev server: cf runs Vite, whose port is in vite.config.ts.
cmd("cf dev", process.argv.slice(2));
