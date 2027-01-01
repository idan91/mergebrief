// What the image runs: docker-entrypoint.sh over the bundles
// docker/bundle-services.mjs writes, and over the source it can fall back to.
import { execFile, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { formatLineDiffPatch, type LineDiffInput } from "brief-core/pr-span";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSpanThread } from "../src/routes/repos/pr/reads/logic/span-thread";

const REPO_DIR = fileURLToPath(new URL("../../..", import.meta.url));
const BOOT_REPORT = new URL("fixtures/report-boot.mjs", import.meta.url).href;
const APPS = ["api", "worker", "web"];
const START_TIMEOUT_MS = 30_000;
/** What each service says as it refuses to start here, so all its code has loaded. */
const REFUSALS = [
  ["api", "api composition: invalid configuration"],
  ["worker", "worker composition: invalid configuration"],
  ["migrate", "migrate: invalid persistence configuration"],
  ["web", "MERGEBRIEF_WEB_PORT is invalid"],
] as const;
const REFUSED_ENV = { MERGEBRIEF_WEB_PORT: "none" };
/** Tracing on; a refused start exports nothing, so nothing listens here. */
const TRACED_ENV = {
  ...REFUSED_ENV,
  OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:1",
};
const TRACED_MODULES = [
  ["api", "http and pg"],
  ["worker", "http and pg"],
  ["web", "http"],
] as const;
const WEB_BOOT_ERROR = "throw new Error(`web boot: ";

let imageDir = "";

async function bundleServices(): Promise<void> {
  const script = join(REPO_DIR, "docker/bundle-services.mjs");
  await promisify(execFile)(process.execPath, [script, imageDir]);
}

/** The image's `/app`: each app's bundles beside its source and packages. */
async function buildImageDir(): Promise<void> {
  imageDir = mkdtempSync(join(tmpdir(), "mergebrief-image-services-"));
  await bundleServices();
  for (const app of APPS) {
    for (const name of ["src", "node_modules"]) {
      const shared = join("apps", app, name);
      symlinkSync(join(REPO_DIR, shared), join(imageDir, shared));
    }
  }
}

/** What a service prints when the image's start script runs it. */
function startService(word: string, env: Record<string, string>): string {
  const script = readFileSync(join(REPO_DIR, "docker-entrypoint.sh"), "utf8");
  const { stdout, stderr } = spawnSync(
    "sh",
    ["-c", script.replaceAll("/app/", `${imageDir}/`), "sh", word],
    {
      env: {
        PATH: process.env["PATH"],
        NODE_OPTIONS: `--import=${BOOT_REPORT}`,
        ...env,
      },
      encoding: "utf8",
      timeout: START_TIMEOUT_MS,
    },
  );
  return stdout + stderr;
}

describe("image services", () => {
  beforeAll(buildImageDir);
  afterAll(() => {
    rmSync(imageDir, { recursive: true, force: true });
  });

  it.each(REFUSALS)(
    "starts %s without loading a TypeScript file",
    (word, refusal) => {
      const output = startService(word, REFUSED_ENV);

      expect(output).toContain(refusal);
      expect(output).toContain("typescript loads: 0\n");
    },
    START_TIMEOUT_MS,
  );

  it.each(REFUSALS)(
    "starts %s from its source when asked to",
    (word, refusal) => {
      const output = startService(word, {
        ...REFUSED_ENV,
        MERGEBRIEF_RUN_SOURCE: "true",
      });

      expect(output).toContain(refusal);
      expect(output).toMatch(/typescript loads: [1-9]/);
    },
    START_TIMEOUT_MS,
  );

  it.each(TRACED_MODULES)(
    "patches what tracing instruments in %s",
    (word, traced) => {
      const output = startService(word, TRACED_ENV);

      expect(output).toContain(`traced: ${traced}\n`);
    },
    START_TIMEOUT_MS,
  );

  it(
    "bundles again into a folder that already holds the bundles",
    async () => {
      await expect(bundleServices()).resolves.toBeUndefined();
    },
    START_TIMEOUT_MS,
  );

  it("names the source file and line in a stack trace", () => {
    const serverDir = join(imageDir, "apps/web/dist/server");
    mkdirSync(serverDir);
    writeFileSync(join(serverDir, "server.js"), "export default {};\n");
    const file = "apps/web/src/server/serve/index.ts";
    const lines = readFileSync(join(REPO_DIR, file), "utf8").split("\n");
    const thrownAt = lines.findIndex((line) => line.includes(WEB_BOOT_ERROR));

    const output = startService("web", {});

    expect(output).toMatch(new RegExp(`${file}:${thrownAt + 1}:\\d+\\)`));
  });

  it("answers a line diff on the bundled span thread", async () => {
    const entry = join(imageDir, "apps/api/dist/span-thread.js");
    const thread = createSpanThread({ entry: pathToFileURL(entry) });
    const input: LineDiffInput = {
      contents: {
        prevPath: "a.ts",
        path: "a.ts",
        prevContent: "one\n",
        newContent: "two\n",
      },
      maxEditLength: 100,
    };

    const patch = await thread.runner.runLineDiff(
      input,
      new AbortController().signal,
    );
    await thread.terminate();

    expect(patch).toContain("+two");
    expect(patch).toBe(formatLineDiffPatch(input));
  });
});
