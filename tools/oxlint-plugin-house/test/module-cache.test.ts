import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { digestImportTargets } from "../../../vitest.shared";

let root: string;

function installDependencies(lockfile: string): void {
  const installed = join(root, "node_modules", ".pnpm", "lock.yaml");
  mkdirSync(dirname(installed), { recursive: true });
  writeFileSync(installed, lockfile);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "module-cache-"));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "price.ts"), "export const price = 1;");
  writeFileSync(join(root, "package.json"), "{}");
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "."], { cwd: root });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("module cache digest", () => {
  it("stays the same when only a source's text changes", () => {
    const before = digestImportTargets(root);
    writeFileSync(join(root, "src", "price.ts"), "export const price = 2;");

    expect(before).toBeDefined();
    expect(digestImportTargets(root)).toBe(before);
  });

  it("changes when a module becomes a folder", () => {
    const before = digestImportTargets(root);
    mkdirSync(join(root, "src", "price"));
    renameSync(
      join(root, "src", "price.ts"),
      join(root, "src", "price", "index.ts"),
    );

    expect(digestImportTargets(root)).not.toBe(before);
  });

  it("changes when a tracked file is deleted", () => {
    const before = digestImportTargets(root);
    rmSync(join(root, "src", "price.ts"));

    expect(digestImportTargets(root)).not.toBe(before);
  });

  it("changes when a manifest does", () => {
    const before = digestImportTargets(root);
    writeFileSync(join(root, "package.json"), '{ "type": "module" }');

    expect(digestImportTargets(root)).not.toBe(before);
  });

  it("changes when another dependency version is installed", () => {
    installDependencies("react@19.2.6");
    const before = digestImportTargets(root);
    installDependencies("react@19.2.7");

    expect(digestImportTargets(root)).not.toBe(before);
  });

  it("is absent outside a git checkout", () => {
    rmSync(join(root, ".git"), { recursive: true });

    expect(digestImportTargets(root)).toBeUndefined();
  });
});
