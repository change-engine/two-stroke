#!/usr/bin/env node
"use strict";
import ts from "@typescript/typescript6";
import fs from "fs";
import { format } from "oxfmt";
import consumers from "stream/consumers";
import { cmd } from "../src/cmd.mjs";
import openapiTS from "../src/openapi-typescript.mjs";

if (fs.existsSync("cloudflare.config.ts")) {
  // The Worker as deploy builds it, in the Build Output: cf build would run Vite (see dev).
  cmd("cf-wrangler build");
  const output = ".cloudflare/output/v1/workers/default";
  const config = JSON.parse(fs.readFileSync(`${output}/worker.config.json`, "utf8"));
  const { mainModule } = config.manifest;
  const modules = Object.fromEntries(
    Object.entries(config.manifest.modules).map(([file, { type }]) => [
      file,
      {
        type,
        contents:
          type === "wasm"
            ? new Uint8Array(fs.readFileSync(`${output}/bundle/${file}`))
            : fs.readFileSync(`${output}/bundle/${file}`, "utf8"),
      },
    ]),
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
