import { execFileSync } from "node:child_process";
import { createHash, type Hash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const WEB_DIR = "apps/web";
const DIST_DIR = `${WEB_DIR}/dist`;
/** What the build can read: its own tree, every workspace package, the lockfile. */
const INPUT_PATHS = [
  WEB_DIR,
  "packages",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
];
const NEVER_BUILT = /^apps\/web\/e2e\/|\.test\.tsx?$/;
const INLINED_ENV_NAME = /^(VITE_|ENABLE_|NODE_ENV$)/;
const LIST_MAX_BYTES = 64 * 1024 * 1024;

export interface WebBuild {
  /** Holds the digests of the last finished build. */
  readonly stampPath: string;
  readonly digestInputs: () => string;
  readonly digestOutput: () => string;
  readonly build: () => void;
}

function addFile(hash: Hash, root: string, path: string): void {
  const file = join(root, path);
  const content = existsSync(file) ? readFileSync(file) : undefined;
  hash.update(`${path}\0${String(content?.length ?? "missing")}\0`);
  if (content !== undefined) {
    hash.update(content);
  }
}

/** One digest over the paths and contents; a listed file that is gone counts. */
export function digestFiles(root: string, paths: readonly string[]): string {
  const hash = createHash("sha256");
  for (const path of paths.toSorted()) {
    addFile(hash, root, path);
  }
  return hash.digest("hex");
}

/** Tracked and new files alike, so an uncommitted edit changes the digest. */
function listSourceFiles(repoRoot: string): string[] {
  const listed = execFileSync(
    "git",
    ["ls-files", "-coz", "--exclude-standard", "--", ...INPUT_PATHS],
    { cwd: repoRoot, encoding: "utf8", maxBuffer: LIST_MAX_BYTES },
  );
  const paths = new Set(listed.split("\0"));
  return [...paths].filter((path) => path !== "" && !NEVER_BUILT.test(path));
}

/** Ignored by git, and read by Vite. */
function listEnvFiles(repoRoot: string): string[] {
  const names = readdirSync(join(repoRoot, WEB_DIR));
  return names
    .filter((name) => name.startsWith(".env"))
    .map((name) => `${WEB_DIR}/${name}`);
}

function listInlinedEnv(env: NodeJS.ProcessEnv): string[] {
  return Object.keys(env)
    .filter((name) => INLINED_ENV_NAME.test(name))
    .toSorted()
    .map((name) => `${name}=${env[name] ?? ""}`);
}

export function digestWebInputs(
  repoRoot: string,
  env: NodeJS.ProcessEnv,
): string {
  const files = [...listSourceFiles(repoRoot), ...listEnvFiles(repoRoot)];
  const settings = [process.version, ...listInlinedEnv(env)];
  return createHash("sha256")
    .update(digestFiles(repoRoot, files))
    .update(settings.join("\0"))
    .digest("hex");
}

export function digestWebOutput(repoRoot: string): string {
  const dist = join(repoRoot, DIST_DIR);
  if (!existsSync(dist)) {
    return "missing";
  }
  const entries = readdirSync(dist, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dist.length + 1));
  return digestFiles(dist, files);
}

/**
 * Builds unless `dist/` is still the output of these exact inputs. The output
 * is digested too, so a build another command left there is never served.
 */
export function refreshWebBuild(webBuild: WebBuild): "built" | "reused" {
  const { stampPath, digestInputs, digestOutput, build } = webBuild;
  const inputs = digestInputs();
  const current = `${inputs}\n${digestOutput()}\n`;
  if (existsSync(stampPath) && readFileSync(stampPath, "utf8") === current) {
    return "reused";
  }

  rmSync(stampPath, { force: true });
  build();

  mkdirSync(dirname(stampPath), { recursive: true });
  writeFileSync(stampPath, `${inputs}\n${digestOutput()}\n`);
  return "built";
}
