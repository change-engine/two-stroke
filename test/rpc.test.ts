import fs from "node:fs";
import path from "node:path";
import { copyContracts, rpcTag, staleContracts } from "../src/rpc.mjs";

describe("rpcTag", () => {
  it("names a contract by its hash, the same each time", () => {
    // `printf 'export interface A {}\n' | shasum -a 256` starts abc4876476586da5
    expect(rpcTag("export interface A {}\n")).toBe("rpc-abc4876476586da5");
    expect(rpcTag("export interface A {}\n")).toBe(rpcTag("export interface A {}\n"));
  });

  it("names a changed contract differently", () => {
    expect(rpcTag("export interface A {}\n")).not.toBe(rpcTag("export interface B {}\n"));
  });
});

describe("staleContracts", () => {
  const CONTRACT = "export interface A {}\n",
    definitions = {
      "central-locking": {
        repository: "https://example.com/central-locking.git",
        local: "central-locking-local",
        staging: "central-locking-staging",
        prod: "central-locking",
      },
    },
    copies: Record<string, string | undefined> = { "central-locking": CONTRACT },
    readCopy = (worker: string) => copies[worker];

  it("finds none when every live version has the tag of the copy", () => {
    const live: Record<string, (string | undefined)[]> = {
      "central-locking-staging": [rpcTag(CONTRACT)],
    };

    expect(
      staleContracts(definitions, "staging", { readCopy, liveTags: (name) => live[name] ?? [] }),
    ).toStrictEqual([]);
  });

  it("names the worker when one version of a gradual rollout has another contract", () => {
    const live: Record<string, (string | undefined)[]> = {
      "central-locking": [rpcTag(CONTRACT), rpcTag("export interface B {}\n")],
    };

    expect(
      staleContracts(definitions, "prod", { readCopy, liveTags: (name) => live[name] ?? [] }),
    ).toStrictEqual([{ worker: "central-locking", reason: "differs" }]);
  });

  it("names the worker when its live version has no tag, as one deployed before tags did", () => {
    expect(
      staleContracts(definitions, "staging", { readCopy, liveTags: () => [undefined] }),
    ).toStrictEqual([{ worker: "central-locking", reason: "untagged" }]);
  });

  it("names the worker when there is no copy of its contract", () => {
    expect(
      staleContracts(definitions, "staging", {
        readCopy: () => undefined,
        liveTags: () => [rpcTag(CONTRACT)],
      }),
    ).toStrictEqual([{ worker: "central-locking", reason: "missing" }]);
  });
});

describe("copyContracts", () => {
  const definitions = {
    "central-locking": {
      repository: "https://example.com/central-locking.git",
      local: "central-locking-local",
      staging: "central-locking-staging",
      prod: "central-locking",
    },
  };

  it("copies each contract unchanged, with a config that names its worker in each env", () => {
    const root = fs.mkdtempSync("/tmp/rpc-"),
      // Unformatted on purpose: the copy must keep every byte, or its tag differs from the live one
      contract = "export interface   A {}\r\n";
    copyContracts(definitions, {
      root,
      contractOf: (repository) =>
        repository === "https://example.com/central-locking.git" ? contract : "",
    });
    const dir = path.join(root, "src/__definitions__/central-locking");

    expect(fs.readFileSync(path.join(dir, "rpc.d.ts"), "utf8")).toBe(contract);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "wrangler.jsonc"), "utf8"))).toStrictEqual({
      name: "central-locking-local",
      main: "rpc.d.ts",
      env: { staging: { name: "central-locking-staging" }, prod: { name: "central-locking" } },
    });
  });
});
