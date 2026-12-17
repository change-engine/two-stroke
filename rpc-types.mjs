import ts from "@typescript/typescript6";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";

// What src/index.ts holds until a build writes the declarations over it
const PLACEHOLDER = /(["'])two-stroke:rpc-types\1/;

/** The relative modules a declaration file refers to: by import, by export from, and by import("…") type. */
function relativeImports(fileName, text) {
  const specifiers = [];
  const visit = (node) => {
    const specifier =
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier
        ? node.moduleSpecifier
        : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
          ? node.argument.literal
          : undefined;
    if (specifier && ts.isStringLiteral(specifier) && specifier.text.startsWith(".")) {
      specifiers.push(specifier.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true));
  return specifiers;
}

/** The declaration file tsc emitted for the module that `from` imports as `specifier`. */
function declarationOf(from, specifier) {
  const base = resolve(dirname(from), specifier).replace(/\.(?:[cm]?[jt]s|tsx)$/, "");
  const found = [`${base}.d.ts`, join(base, "index.d.ts")].find((file) => existsSync(file));
  if (!found)
    throw new Error(`rpcTypes: no declarations for "${specifier}", which ${from} imports`);
  return found;
}

/**
 * The declarations of the Worker's src/rpc.ts, and of each module of src they refer to, keyed by path from src; null
 * when it has no src/rpc.ts. Its methods' return types are inferred, so tsc emits them as the type-check sees the
 * Worker, with the Env cf generates. Type errors are the type-check's to report: tsc emits regardless.
 */
export function emitRpcTypes(root = process.cwd()) {
  if (!existsSync(join(root, "src/rpc.ts"))) return null;
  const outDir = mkdtempSync(join(tmpdir(), "rpc-types-"));
  try {
    const tsc = join(
      dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
      "bin/tsc",
    );
    const { error, stdout } = spawnSync(
      process.execPath,
      [tsc, "--project", root, "--declaration", "--emitDeclarationOnly"]
        .concat(["--rootDir", root, "--outDir", outDir])
        .concat(["--noEmitOnError", "false"]),
      { encoding: "utf8" },
    );
    if (error) throw error;
    const src = join(outDir, "src");
    const entry = join(src, "rpc.d.ts");
    if (!existsSync(entry)) throw new Error(`rpcTypes: tsc emitted no src/rpc.d.ts\n${stdout}`);

    const files = {};
    const pending = [entry];
    while (pending.length > 0) {
      const file = pending.pop();
      const key = relative(src, file).split(sep).join("/");
      // A caller has only the files served, laid out as in src
      if (key.startsWith("../")) {
        throw new Error(
          `rpcTypes: src/rpc.ts's types refer to ${relative(outDir, file)}, outside src`,
        );
      }
      if (key in files) continue;
      const text = readFileSync(file, "utf8");
      files[key] = text;
      pending.push(
        ...relativeImports(file, text).map((specifier) => declarationOf(file, specifier)),
      );
    }
    return files;
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

/**
 * Vite plugin that builds the declarations of a Worker's src/rpc.ts into it, as two-stroke's GET /doc/rpc serves them
 * to the engines that call its RPC entrypoint, which api-types pulls them from. Builds only: on the dev server and in
 * Vitest, GET /doc/rpc is the Worker's own route, if it has one.
 */
export function rpcTypes(root) {
  let files;
  return {
    name: "two-stroke:rpc-types",
    apply: "build",
    transform(code, id) {
      if (!/[\\/]two-stroke[\\/]src[\\/]index\.ts$/.test(id.split("?")[0] ?? "")) return null;
      // Fails the build if two-stroke moves the placeholder, instead of quietly serving nothing
      if (!PLACEHOLDER.test(code)) {
        throw new Error(
          "rpcTypes: two-stroke's src/index.ts has no placeholder for the declarations",
        );
      }
      files ??= emitRpcTypes(root);
      if (files === null) return null;
      return { code: code.replace(PLACEHOLDER, JSON.stringify(JSON.stringify(files))), map: null };
    },
  };
}
