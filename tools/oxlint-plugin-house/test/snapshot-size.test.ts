import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { REPO_ROOT } from "./utils";

/** Past this a reviewer approves a stored snapshot without reading it. */
const MAX_SNAPSHOT_BYTES = 64 * 1024;
const VITEST_ENTRY = /^exports\[`/m;

function listSnapshotFiles(): string[] {
  const listed = spawnSync(
    "git",
    [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      "*/__snapshots__/*",
    ],
    { cwd: REPO_ROOT, encoding: "utf8" },
  );
  return listed.stdout
    .split("\n")
    .filter((file) => file !== "" && existsSync(join(REPO_ROOT, file)));
}

/** A `.snap` file holds many snapshots, any other file holds one. */
function readSnapshots(file: string): string[] {
  const text = readFileSync(join(REPO_ROOT, file), "utf8");
  return file.endsWith(".snap") ? text.split(VITEST_ENTRY) : [text];
}

describe("stored snapshots", () => {
  it("finds the snapshot files", () => {
    expect(listSnapshotFiles()).not.toEqual([]);
  });

  it("keeps every snapshot at or under 64 KB", () => {
    const oversized = listSnapshotFiles().flatMap((file) =>
      readSnapshots(file)
        .filter((text) => Buffer.byteLength(text) > MAX_SNAPSHOT_BYTES)
        .map((text) => `${file}: ${text.split("\n", 1)[0] ?? ""}`),
    );

    expect(oversized).toEqual([]);
  });
});
