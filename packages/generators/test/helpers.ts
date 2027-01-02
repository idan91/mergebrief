import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Result } from "types/utils";
import { expect, onTestFinished, vi } from "vitest";
import { z } from "zod/v4";
import { GeneratorError } from "../src/contract/errors";
import type { HarnessCliEnv } from "../src/harness/run";

/** A fresh directory for the running test, removed when that test ends. */
export function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  onTestFinished(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

/** An instance config file holding `contents`, removed when the running test ends. */
export function writeConfigFile(contents: string): string {
  const path = join(
    makeTempDir("mergebrief-config-"),
    "mergebrief.config.yaml",
  );
  writeFileSync(path, contents);
  return path;
}

/** Fails with the whole result printed unless it succeeded; narrows it when it did. */
export function expectOk<Value, Failure>(
  result: Result<Value, Failure>,
): asserts result is Extract<typeof result, { ok: true }> {
  expect(result).toMatchObject({ ok: true });
}

/** The refusal half of `expectOk`. */
export function expectErr<Value, Failure>(
  result: Result<Value, Failure>,
): asserts result is Extract<typeof result, { ok: false }> {
  expect(result).toMatchObject({ ok: false });
}

export async function catchRejection(
  promise: Promise<unknown>,
): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

export async function catchGeneratorError(
  promise: Promise<unknown>,
): Promise<GeneratorError> {
  const caught = await catchRejection(promise);
  if (!(caught instanceof GeneratorError)) {
    throw new Error("expected a GeneratorError", { cause: caught });
  }
  return caught;
}

/**
 * Every message in the cause chain, joined. console.error prints cause chains
 * recursively, so a raw SDK cause would undo the redaction at any full-object
 * log sink.
 */
export function readCauseMessages(error: unknown): string {
  const messages: string[] = [];
  let node = error;
  while (node instanceof Error) {
    messages.push(node.message);
    node = node.cause;
  }
  return messages.join("\n");
}

/** The request URL, whatever shape `fetch` was handed. */
export function getRequestUrl(input: string | URL | Request): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

export function getRequestBody(init: RequestInit | undefined): string {
  const body = init?.body;
  if (typeof body !== "string") {
    throw new Error("expected a string request body");
  }
  return body;
}

export interface CapturedRequest {
  url: string;
  headers: Headers;
  /** How the request asked a 3xx answer to be handled. */
  redirect: RequestInit["redirect"];
}

export interface CapturingFetch {
  requests: CapturedRequest[];
  fetch: typeof fetch;
}

/** A fetch that records each request's url and headers, then answers via `respond`. */
export function stubCapturingFetch(
  respond: (
    url: string,
    init: RequestInit | undefined,
  ) => Response | Promise<Response>,
): CapturingFetch {
  const requests: CapturedRequest[] = [];
  const fixture: typeof fetch = async (input, init) => {
    const url = getRequestUrl(input);
    requests.push({
      url,
      headers: new Headers(init?.headers),
      redirect: init?.redirect,
    });
    return respond(url, init);
  };
  return { requests, fetch: fixture };
}

/** Canary values for the openai SDK's env-read host and account vars. */
export const AMBIENT_OPENAI_ENV = {
  OPENAI_BASE_URL: "https://redirect.invalid/v1",
  OPENAI_ORG_ID: "org-canary",
  OPENAI_PROJECT_ID: "proj-canary",
  OPENAI_ADMIN_KEY: "admin-key-canary",
} as const;

/** Points every openai SDK env read at a canary for the current test. */
export function stubAmbientOpenAiEnv(): void {
  for (const [name, value] of Object.entries(AMBIENT_OPENAI_ENV)) {
    vi.stubEnv(name, value);
  }
}

export function expectNoAmbientAccountHeaders(headers: Headers): void {
  expect(headers.has("openai-organization")).toBe(false);
  expect(headers.has("openai-project")).toBe(false);
}

const ShimCwdRecordSchema = z.object({
  argv: z.array(z.string()),
  cwd: z.string(),
  entries: z.array(z.string()),
  cursorConfig: z.string().optional(),
});

/** One shim invocation as `SHIM_CWD_LOG` recorded it, read during the run. */
export type ShimCwdRecord = z.infer<typeof ShimCwdRecordSchema>;

/** Every invocation a shim appended to its `SHIM_CWD_LOG` file, in order. */
export function readShimCwdLog(file: string): ShimCwdRecord[] {
  const text = readFileSync(file, "utf8");
  const lines = text.trim().split("\n");
  const records: ShimCwdRecord[] = [];
  for (const line of lines) {
    const value: unknown = JSON.parse(line);
    records.push(ShimCwdRecordSchema.parse(value));
  }
  return records;
}

/**
 * Asserts every recorded spawn ran in a temp dir named by `prefix`, under the
 * home cache rather than the shared temp dir, that held nothing but
 * `allowedEntries` while the CLI ran and is gone now; returns the records.
 */
export function expectEmptyRemovedCwds(
  file: string,
  prefix: string,
  allowedEntries: readonly string[] = [],
): ShimCwdRecord[] {
  const records = readShimCwdLog(file);
  const home = realpathSync(homedir());
  const harnessBase = join(home, ".cache", "mergebrief");
  expect(records.length).toBeGreaterThan(0);
  for (const record of records) {
    expect(record.cwd).toContain(prefix);
    expect(record.cwd.startsWith(harnessBase)).toBe(true);
    expect(record.cwd).not.toBe(process.cwd());
    expect(record.entries).toEqual(allowedEntries);
    expect(existsSync(record.cwd)).toBe(false);
  }
  return records;
}

/** The `SHIM_*` settings direct harness calls pass by name; adapter tests hand theirs over through `stubShimCommand`. */
export const SHIM_CLI_ENV: HarnessCliEnv = {
  passVars: [
    "SHIM_CWD_LOG",
    "SHIM_DRIP_COUNT",
    "SHIM_DRIP_MS",
    "SHIM_DRIP_THEN",
    "SHIM_EXIT_CODE",
    "SHIM_GRANDCHILD_PID_FILE",
    "SHIM_MARKER_FILE",
    "SHIM_OUTPUT",
    "SHIM_SCENARIO",
    "SHIM_STDERR",
  ],
  fixedVars: {},
};

/** A fake CLI command plus the env left for the spawn allowlist to filter. */
export interface ShimCommand {
  command: string;
  env: Record<string, string | undefined>;
}

const SHIM_VAR_PREFIX = "SHIM_";

/**
 * The one executable every shim command links to. macOS scans each new
 * executable on its first exec (about half a second), so a fresh wrapper
 * per test starves the timing tests; a symlink to this one is not scanned.
 * It sources the settings file named after the link, then execs the shim.
 */
const WRAPPER_SCRIPT = [
  "#!/bin/sh",
  '. "$0.settings"',
  'exec "$SHIM_NODE" "$SHIM_TARGET" "$@"',
  "",
].join("\n");

let wrapperPath: string | undefined;

function getWrapperPath(): string {
  if (wrapperPath === undefined) {
    const dir = mkdtempSync(join(tmpdir(), "mergebrief-shim-"));
    process.once("exit", () => {
      rmSync(dir, { recursive: true, force: true });
    });
    const file = join(dir, "wrapper");
    writeFileSync(file, WRAPPER_SCRIPT, { mode: 0o700 });
    wrapperPath = file;
  }
  return wrapperPath;
}

function quoteForShell(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/**
 * Adapters spawn with their own allowlist, which drops a fake's `SHIM_*`
 * settings, so those ride in a settings file the shared `sh` wrapper sources
 * before it execs the shim under node. Every other var stays in `env` and
 * meets the allowlist like a real spawn's would.
 */
export function stubShimCommand(
  shim: string,
  env: Record<string, string | undefined>,
): ShimCommand {
  const exports = [
    `export SHIM_NODE=${quoteForShell(process.execPath)}`,
    `export SHIM_TARGET=${quoteForShell(shim)}`,
  ];
  const rest: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith(SHIM_VAR_PREFIX)) {
      rest[key] = value;
      continue;
    }
    if (value !== undefined) {
      exports.push(`export ${key}=${quoteForShell(value)}`);
    }
  }

  const wrapper = getWrapperPath();
  const link = join(dirname(wrapper), `${basename(shim)}-${randomUUID()}`);
  writeFileSync(`${link}.settings`, [...exports, ""].join("\n"), {
    mode: 0o600,
  });
  symlinkSync(wrapper, link);
  return { command: link, env: rest };
}
