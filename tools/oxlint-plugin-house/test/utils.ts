import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPORT_MARKER = "// reports";
const WORKSPACE_GROUP = /^\s+-\s+"([^"/]+)\/\*"$/gm;

export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export const FIXTURES_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures",
);

export interface Fixture {
  readonly code: string;
  readonly filename: string;
}

type MarkedLines = readonly number[];

export function readFixture(rule: string, file: string): Fixture {
  const filename = join(FIXTURES_DIR, rule, file);
  return { code: readFileSync(filename, "utf8"), filename };
}

/**
 * The 1-based lines a bad fixture marks with a trailing `// reports`. A bad
 * fixture marking none throws, so it can never pass on zero diagnostics.
 */
export function readMarkedLines(rule: string, file: string): MarkedLines {
  const { code } = readFixture(rule, file);
  const marked: number[] = [];

  for (const [index, line] of code.split("\n").entries()) {
    const reports = line.trimEnd().endsWith(REPORT_MARKER);
    if (reports) {
      marked.push(index + 1);
    }
  }

  if (marked.length === 0) {
    throw new Error(
      `fixture ${rule}/${file} marks no line with ${REPORT_MARKER}`,
    );
  }
  return marked;
}

export interface Manifest {
  readonly name?: string;
  readonly exports?: Readonly<Record<string, unknown>>;
  readonly scripts?: Readonly<Record<string, string>>;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
}

export interface Member {
  /** Repo-relative, such as `packages/types`. */
  readonly path: string;
  readonly manifest: Manifest;
}

export function readRepoFile(path: string): string {
  return readFileSync(join(REPO_ROOT, path), "utf8");
}

export function readManifest(path: string): Manifest {
  const parsed: unknown = JSON.parse(readRepoFile(path));
  return parsed as Manifest;
}

/** Every workspace member under the `<group>/*` globs pnpm-workspace.yaml lists. */
export function listMembers(): Member[] {
  const workspace = readRepoFile("pnpm-workspace.yaml");
  const groups = [...workspace.matchAll(WORKSPACE_GROUP)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );

  return groups.flatMap((group) =>
    readdirSync(join(REPO_ROOT, group))
      .map((name) => `${group}/${name}`)
      .filter((path) => existsSync(join(REPO_ROOT, path, "package.json")))
      .map((path) => ({
        path,
        manifest: readManifest(`${path}/package.json`),
      })),
  );
}
