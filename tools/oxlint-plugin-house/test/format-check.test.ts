import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readManifest, REPO_ROOT } from "./utils";

const CACHE_FILE = "node_modules/.cache/prettier-format-check";
const ROOT_BINARIES = join(REPO_ROOT, "node_modules/.bin");
const RUN_TIMEOUT_MS = 30_000;

let root: string;

function writeSample(source: string): void {
  writeFileSync(join(root, "sample.yml"), source);
}

/** The root `format:check` script as committed, run over the temporary tree. */
function runFormatCheck(): number | null {
  const script = readManifest("package.json").scripts?.["format:check"];
  if (script === undefined) {
    throw new Error("the root package.json has no format:check script");
  }
  const run = spawnSync("sh", ["-c", script], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: [ROOT_BINARIES, process.env["PATH"]].join(delimiter),
    },
  });
  return run.status;
}

describe("format:check", () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "format-check-"));
    mkdirSync(join(root, "node_modules"));
    copyFileSync(
      join(REPO_ROOT, ".prettierrc.json"),
      join(root, ".prettierrc.json"),
    );
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    "keeps its results on disk after a passing check",
    () => {
      writeSample("items: [one]\n");

      expect(runFormatCheck()).toBe(0);
      expect(existsSync(join(root, CACHE_FILE))).toBe(true);
      expect(runFormatCheck()).toBe(0);
    },
    RUN_TIMEOUT_MS,
  );

  it.each([
    [2, "a syntax error", "items: [one\n"],
    [1, "unformatted code", "items:   [one]\n"],
  ])(
    "fails every run with exit code %i when a checked file gains %s",
    (status, _problem, source) => {
      writeSample("items: [one]\n");
      expect(runFormatCheck()).toBe(0);

      writeSample(source);

      expect(runFormatCheck()).toBe(status);
      expect(runFormatCheck()).toBe(status);
    },
    RUN_TIMEOUT_MS,
  );
});
