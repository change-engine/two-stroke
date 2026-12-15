import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cmd, output } from "./cmd.mjs";

// Ecu writes it: each bound worker that serves RPC, with its repo and its name in each env.
const DEFINITIONS = "src/rpc-definitions.json";

export function readDefinitions() {
  return fs.existsSync(DEFINITIONS) ? JSON.parse(fs.readFileSync(DEFINITIONS, "utf8")) : {};
}

export const copyPath = (worker) => `src/__definitions__/${worker}/rpc.d.ts`;

// The contract on the repo's default branch, through the developer's own git access.
export function contractFromGit(repository) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpc-"));
  try {
    cmd("git clone --quiet --depth 1 --no-checkout", [repository, dir]);
    return output("git", ["-C", dir, "cat-file", "blob", "HEAD:src/rpc.d.ts"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// A worker's RPC contract is its src/rpc.d.ts. Its deploys are tagged with the contract's hash, so a
// worker that binds to it can check that its copy is the contract live in each env. 16 hex
// characters: enough to tell versions apart, and short enough for a version tag.
export function rpcTag(contract) {
  return `rpc-${createHash("sha256").update(contract).digest("hex").slice(0, 16)}`;
}

// The bound workers whose contract live in `env` is not the copy here.
export function staleContracts(definitions, env, { readCopy, liveTags }) {
  return Object.entries(definitions).flatMap(([worker, names]) => {
    const copy = readCopy(worker);
    if (copy === undefined) return [{ worker, reason: "missing" }];
    const live = liveTags(names[env]);
    if (live.includes(undefined)) return [{ worker, reason: "untagged" }];
    return live.every((tag) => tag === rpcTag(copy)) ? [] : [{ worker, reason: "differs" }];
  });
}

// Writes each bound worker's contract to src/__definitions__/<worker>/rpc.d.ts unchanged, so its tag
// is the live one's, with a config that names the worker in each env for `wrangler types -c`.
export function copyContracts(definitions, { root = ".", contractOf }) {
  for (const [worker, { repository, local, staging, prod }] of Object.entries(definitions)) {
    const dir = path.join(root, "src/__definitions__", worker);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "rpc.d.ts"), contractOf(repository));
    fs.writeFileSync(
      path.join(dir, "wrangler.jsonc"),
      `${JSON.stringify(
        {
          name: local,
          main: "rpc.d.ts",
          env: { staging: { name: staging }, prod: { name: prod } },
        },
        undefined,
        2,
      )}\n`,
    );
  }
}
