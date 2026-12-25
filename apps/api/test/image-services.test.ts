// What the image runs: the bundles docker/bundle-services.mjs writes, started
// with the arguments docker-entrypoint.sh gives each service.
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { formatLineDiffPatch, type LineDiffInput } from "brief-core/pr-span";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSpanThread } from "../src/routes/repos/pr/reads/logic/span-thread";

const REPO_DIR = fileURLToPath(new URL("../../..", import.meta.url));
const ENTRYPOINT = join(REPO_DIR, "docker-entrypoint.sh");
const LOAD_COUNTER = fileURLToPath(
  new URL("fixtures/count-typescript-loads.mjs", import.meta.url),
);
const SERVICE_COMMAND =
  /^ {2}(?<word>\w+)\)\n {4}cd \/app\/(?<dir>\S+)\n {4}exec node (?<flags>.+) "\$@"$/gm;
const START_TIMEOUT_MS = 30_000;
/** What each service says as it refuses to start here, so all its code has loaded. */
const REFUSALS = {
  api: "api composition: invalid configuration",
  worker: "worker composition: invalid configuration",
  migrate: "migrate: invalid persistence configuration",
  web: "dist/server/server.js",
};

let imageDir = "";

interface ServiceCommand {
  readonly word: string;
  readonly dir: string;
  readonly flags: readonly string[];
}

function readServiceCommands(): ServiceCommand[] {
  const script = readFileSync(ENTRYPOINT, "utf8");
  return [...script.matchAll(SERVICE_COMMAND)].map(({ groups }) => ({
    word: groups?.["word"] ?? "",
    dir: groups?.["dir"] ?? "",
    flags: groups?.["flags"]?.split(" ") ?? [],
  }));
}

/** Starts a service with no configuration and no web bundle, so it refuses and exits. */
function startUnconfigured(command: ServiceCommand): string {
  const { stdout, stderr } = spawnSync(
    process.execPath,
    ["--import", LOAD_COUNTER, ...command.flags],
    {
      cwd: join(imageDir, command.dir),
      env: {},
      encoding: "utf8",
      timeout: START_TIMEOUT_MS,
    },
  );
  return stdout + stderr;
}

describe("image services", () => {
  beforeAll(async () => {
    imageDir = mkdtempSync(join(tmpdir(), "mergebrief-image-services-"));
    const script = join(REPO_DIR, "docker/bundle-services.mjs");
    await promisify(execFile)(process.execPath, [script, imageDir]);
  });
  afterAll(() => {
    rmSync(imageDir, { recursive: true, force: true });
  });

  it("starts every service without loading a TypeScript file", () => {
    const outputs = new Map<string, string>();
    for (const command of readServiceCommands()) {
      outputs.set(command.word, startUnconfigured(command));
    }

    expect([...outputs.keys()].toSorted()).toEqual(
      Object.keys(REFUSALS).toSorted(),
    );
    for (const [word, refusal] of Object.entries(REFUSALS)) {
      expect(outputs.get(word)).toContain(refusal);
      expect(outputs.get(word)).toContain("typescript loads: 0\n");
    }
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
