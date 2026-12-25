// The lockfile child as the image runs it: the file docker/bundle-services.mjs
// writes, forked with no TypeScript loader.
import { execFile, fork } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  LockfileSideKinds,
  summarizeLockfile,
  type LockfileSides,
} from "brief-core/shortened";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const BUNDLE_SCRIPT = fileURLToPath(
  new URL("../../../../docker/bundle-services.mjs", import.meta.url),
);
const LOCKFILE = "pnpm-lock.yaml";

function makeText(version: string): string {
  return [
    "lockfileVersion: '9.0'",
    "packages:",
    `  foo@${version}:`,
    "    resolution: {integrity: a}",
    "snapshots:",
    `  foo@${version}: {}`,
    "",
  ].join("\n");
}

const SIDES: LockfileSides = {
  before: { kind: LockfileSideKinds.TEXT, text: makeText("1.0.0") },
  after: { kind: LockfileSideKinds.TEXT, text: makeText("2.0.0") },
};

describe("bundled lockfile summary child", () => {
  let imageDir = "";
  beforeAll(async () => {
    imageDir = mkdtempSync(join(tmpdir(), "mergebrief-image-child-"));
    await promisify(execFile)(process.execPath, [BUNDLE_SCRIPT, imageDir]);
  });
  afterAll(() => {
    rmSync(imageDir, { recursive: true, force: true });
  });

  it("answers the summary the source gives", async () => {
    const child = fork(join(imageDir, "apps/worker/dist/summary-child.js"), {
      execArgv: [],
      env: {},
      serialization: "advanced",
    });
    const replied = once(child, "message");
    child.send({ path: LOCKFILE, sides: SIDES });

    const [reply]: unknown[] = await replied;

    expect(reply).toEqual({ summary: summarizeLockfile(LOCKFILE, SIDES) });
  });
});
