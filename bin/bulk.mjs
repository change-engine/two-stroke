#!/usr/bin/env node
"use strict";

import fs from "fs";
import mime from "mime";
import { cmd } from "../src/cmd.mjs";

const entryOrRest = process.argv[2];
const entry = new Set(process.argv.slice(3));
const namespace = process.env.NAMESPACE;
if (!namespace) throw new Error("NAMESPACE is required");

const ents = await fs.promises.readdir("dist", {
  withFileTypes: true,
  recursive: true,
});

// One put per file, which cf sends from disk. cf kv keys bulk-put takes its JSON only as an argument, and one
// argument can't hold a bundle: Linux caps it at 32 pages, 128 KB on x86-64.
for (const ent of ents
  .filter((e) => e.isFile())
  .filter((e) => (entryOrRest === "entry" ? entry.has(e.name) : !entry.has(e.name)))) {
  const path = `${ent.parentPath}/${ent.name}`;
  const type = mime.getType(path);
  const key = `${ent.parentPath.substring(4)}/${ent.name}`;
  cmd("cf", [
    "kv",
    "keys",
    "put",
    entry.has(ent.name) ? `${process.env.DOMAIN}${key}` : key,
    "--namespace-id",
    namespace,
    "--file",
    path,
    "--metadata",
    JSON.stringify({
      "Content-Type":
        type === "text/html"
          ? "text/html;charset=utf-8"
          : type === "text/javascript"
            ? "text/javascript;charset=utf-8"
            : type,
      "Cache-Control": entry.has(ent.name) ? "nocache" : "max-age=31536000, immutable",
    }),
  ]);
}
