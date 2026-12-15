#!/usr/bin/env node
"use strict";
import ts from "@typescript/typescript6";
import fs from "fs";
import { format } from "oxfmt";
import path from "path";
import consumers from "stream/consumers";
import { cmd } from "../src/cmd.mjs";
import openapiTS from "../src/openapi-typescript.mjs";

if (fs.existsSync("cloudflare.config.ts")) {
  // The Worker as deploy builds it, in the Build Output. Vite writes a partial manifest, naming only the main module,
  // so the modules are the bundle's files, typed by extension; the sourcemaps aren't modules.
  cmd("cf build");
  const output = ".cloudflare/output/v1/workers/default";
  const bundle = `${output}/bundle`;
  const config = JSON.parse(fs.readFileSync(`${output}/worker.config.json`, "utf8"));
  const { mainModule } = config.manifest;
  /** @type {Record<string, "esm" | "cjs" | "wasm" | "json" | "text">} */
  const moduleTypes = {
    ".js": "esm",
    ".mjs": "esm",
    ".cjs": "cjs",
    ".wasm": "wasm",
    ".json": "json",
    ".txt": "text",
    ".html": "text",
  };
  const modules = Object.fromEntries(
    fs
      .readdirSync(bundle, { recursive: true, withFileTypes: true })
      .filter((ent) => ent.isFile() && !ent.name.endsWith(".map"))
      .map((ent) => {
        const file = path.relative(bundle, path.join(ent.parentPath, ent.name));
        const type = moduleTypes[path.extname(ent.name)] ?? "data";
        const contents =
          type === "wasm" || type === "data"
            ? new Uint8Array(fs.readFileSync(`${bundle}/${file}`))
            : fs.readFileSync(`${bundle}/${file}`, "utf8");
        return [file, { type, contents }];
      }),
  );
  // An optional peer: only a worker has it
  const { Miniflare } = await import("miniflare");
  const miniflare = new Miniflare({
    workers: [
      {
        config: {
          name: config.name,
          compatibilityDate: config.compatibilityDate,
          compatibilityFlags: config.compatibilityFlags,
          manifest: { mainModule, modules },
        },
      },
    ],
  });
  const request = await fetch(`${await miniflare.ready}doc`);
  await miniflare.dispose();
  if (request.status === 200) {
    const types = await openapiTS(await consumers.json(request.body));
    const printer = ts.createPrinter({});
    const resultFile = ts.createSourceFile("test/api.d.ts", "", ts.ScriptTarget.Latest);
    const result = types
      .map((t) => printer.printNode(ts.EmitHint.Unspecified, t, resultFile))
      .join("\n\n");
    fs.writeFileSync(
      "test/api.d.ts",
      (await format("test/api.d.ts", result, { parser: "typescript", printWidth: 100 })).code,
    );
  }
}
cmd("vitest", [
  ...(!process.argv.slice(2).includes("-w") && !process.argv.slice(2).includes("--watch")
    ? ["--run"]
    : []),
  ...process.argv.slice(2),
]);
