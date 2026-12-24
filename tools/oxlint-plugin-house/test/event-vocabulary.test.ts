import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  createSourceFile,
  forEachChild,
  isBinaryExpression,
  isElementAccessExpression,
  isIdentifier,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isStringLiteral,
  isStringLiteralLike,
  ScriptTarget,
  SyntaxKind,
  type Expression,
  type Node,
  type PropertyName,
} from "typescript";
import { describe, expect, it } from "vitest";

import { listMembers, REPO_ROOT, type Member } from "./utils";

const OBSERVABILITY_DOC = "docs/self-host/observability.md";
const VOCABULARY_HEADING = "### Event vocabulary";
const SECTION_HEADING = /^#{1,3} /m;
const TABLE_SEPARATOR = "| ---";
const ROW_NAME = /^\| `([a-z0-9.-]+)`/;
const EVT_KEY = "evt";
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;
const SOURCE_GROUPS = ["apps", "packages", "tools"];
const PROCESS_COLUMN = 3;
const SAMPLE_FILE = "apps/api/src/sample.ts";
const PACKAGE_SAMPLE_FILE = "packages/github/src/sample.ts";
const LOADED_GROUPS = new Set(["apps", "packages"]);

type Vocabulary = ReadonlyMap<string, ReadonlySet<string>>;
type Loaders = ReadonlyMap<string, ReadonlySet<string>>;

interface Minted {
  /** Repo-relative path of the file that logs it. */
  readonly file: string;
  readonly evt: string;
}

/** The vocabulary table's processes by `evt` name; a name split over two rows merges. */
function readVocabulary(): Map<string, Set<string>> {
  const doc = readFileSync(join(REPO_ROOT, OBSERVABILITY_DOC), "utf8");
  const start = doc.indexOf(VOCABULARY_HEADING);
  if (start === -1) {
    throw new Error(`${OBSERVABILITY_DOC} lost its ${VOCABULARY_HEADING}`);
  }
  const body = doc.slice(start + VOCABULARY_HEADING.length);
  const end = body.search(SECTION_HEADING);
  const section = end === -1 ? body : body.slice(0, end);
  const lines = section.split("\n");
  const separator = lines.findIndex((line) => line.startsWith(TABLE_SEPARATOR));
  if (separator === -1) {
    throw new Error(
      `${VOCABULARY_HEADING} in ${OBSERVABILITY_DOC} lost its table`,
    );
  }

  const vocabulary = new Map<string, Set<string>>();
  for (const row of lines.slice(separator + 1)) {
    const name = ROW_NAME.exec(row)?.[1];
    const processes = row.split("|")[PROCESS_COLUMN]?.split(",") ?? [];
    if (name !== undefined) {
      const known = vocabulary.get(name) ?? new Set<string>();
      for (const process of processes) {
        known.add(process.trim());
      }
      vocabulary.set(name, known);
    }
  }
  return vocabulary;
}

/** Non-test source under every member's `src`, repo-relative. */
function listSourceFiles(): string[] {
  return SOURCE_GROUPS.flatMap((group) =>
    readdirSync(join(REPO_ROOT, group))
      .map((member) => join(group, member, "src"))
      .filter((src) => existsSync(join(REPO_ROOT, src)))
      .flatMap((src) =>
        readdirSync(join(REPO_ROOT, src), { recursive: true })
          .map(String)
          .filter((entry) => SOURCE_FILE.test(entry) && !TEST_FILE.test(entry))
          .map((entry) => join(src, entry)),
      ),
  );
}

/** The name of an object key or string-keyed member, else `undefined`. */
function readPropertyName(name: PropertyName): string | undefined {
  return isIdentifier(name) || isStringLiteral(name) ? name.text : undefined;
}

function isEvtTarget(target: Expression): boolean {
  if (isPropertyAccessExpression(target)) {
    return target.name.text === EVT_KEY;
  }
  if (isElementAccessExpression(target)) {
    const key = target.argumentExpression;
    return isStringLiteral(key) && key.text === EVT_KEY;
  }
  return false;
}

function readLiteral(value: Expression): string {
  return isStringLiteralLike(value) ? value.text : "";
}

/** An object key, shorthand key or `.evt` assignment mints; `""` when its value is not a string literal. */
function readMintedValue(node: Node): string | undefined {
  if (isPropertyAssignment(node) && readPropertyName(node.name) === EVT_KEY) {
    return readLiteral(node.initializer);
  }
  if (isShorthandPropertyAssignment(node) && node.name.text === EVT_KEY) {
    return "";
  }
  const assignsEvt =
    isBinaryExpression(node) &&
    node.operatorToken.kind === SyntaxKind.EqualsToken &&
    isEvtTarget(node.left);
  return assignsEvt ? readLiteral(node.right) : undefined;
}

function parseMinted(file: string, source: string): Minted[] {
  const root = createSourceFile(file, source, ScriptTarget.Latest);
  const minted: Minted[] = [];
  const visit = (node: Node): void => {
    const evt = readMintedValue(node);
    if (evt !== undefined) {
      minted.push({ file, evt });
    }
    forEachChild(node, visit);
  };

  visit(root);
  return minted;
}

/** Parses only the files whose text names the key; few do, and parsing every
 * source file outlasts the test timeout on a busy machine. */
function readMinted(): Minted[] {
  return listSourceFiles().flatMap((file) => {
    const source = readFileSync(join(REPO_ROOT, file), "utf8");
    return source.includes(EVT_KEY) ? parseMinted(file, source) : [];
  });
}

/** The members an app loads through workspace dependencies, itself included. */
function listLoadedMembers(
  app: Member,
  byName: ReadonlyMap<string, Member>,
): Member[] {
  const loaded = new Map([[app.path, app]]);
  let pending = [app];
  while (pending.length > 0) {
    const names = pending.flatMap(({ manifest }) =>
      Object.keys(manifest.dependencies ?? {}),
    );
    pending = names.flatMap((name) => {
      const member = byName.get(name);
      if (member === undefined || loaded.has(member.path)) {
        return [];
      }
      loaded.set(member.path, member);
      return [member];
    });
  }
  return [...loaded.values()];
}

/** Each member's path to the apps (by folder, as the table names processes) that load it. */
function readLoadingApps(): Map<string, Set<string>> {
  const members = listMembers();
  const byName = new Map(
    members.map((member) => [member.manifest.name ?? member.path, member]),
  );
  const apps = members.filter(({ path }) => path.startsWith("apps/"));

  const loaders = new Map<string, Set<string>>();
  for (const app of apps) {
    const process = basename(app.path);
    for (const { path } of listLoadedMembers(app, byName)) {
      const known = loaders.get(path) ?? new Set<string>();
      known.add(process);
      loaders.set(path, known);
    }
  }
  return loaders;
}

/** The processes that can run a file's mint; a tool's mint is not placed. */
function readLoadingProcesses(
  file: string,
  loaders: Loaders,
): ReadonlySet<string> | undefined {
  const [group, member] = file.split("/");
  if (group === undefined || !LOADED_GROUPS.has(group)) {
    return undefined;
  }
  return loaders.get(`${group}/${member}`) ?? new Set<string>();
}

/** Mints whose row names no process that loads the minting file. */
function findMisplaced(
  minted: readonly Minted[],
  vocabulary: Vocabulary,
  loaders: Loaders,
): string[] {
  return minted
    .filter(({ file, evt }) => {
      const loading = readLoadingProcesses(file, loaders);
      const processes = vocabulary.get(evt);
      if (loading === undefined || processes === undefined) {
        return false;
      }
      return ![...loading].some((process) => processes.has(process));
    })
    .map(({ file, evt }) => `${file}: ${evt}`);
}

describe("evt reader", () => {
  it("reads a shorthand or assigned evt as not a literal", () => {
    const source = [
      'log.info({ evt: "api.access" });',
      "log.warn({ evt });",
      "fields.evt = name;",
      'fields["evt"] = "job.fail";',
    ].join("\n");
    const names = parseMinted(SAMPLE_FILE, source).map(({ evt }) => evt);

    expect(names).toEqual(["api.access", "", "", "job.fail"]);
  });

  it("skips an evt parameter, type member or class field", () => {
    const source = [
      "function onClick(evt: MouseEvent) {}",
      "interface Fields { evt: string }",
      'type Warning = { fields: { evt: "link-fetch.public" } };',
      "class Handler { evt: string = name; }",
    ].join("\n");

    expect(parseMinted(SAMPLE_FILE, source)).toEqual([]);
  });
});

describe("evt placement", () => {
  const loaders: Loaders = new Map([
    ["packages/github", new Set(["api", "worker"])],
  ]);
  const vocabulary: Vocabulary = new Map([
    ["job.fail", new Set(["worker"])],
    ["web.render", new Set(["web"])],
  ]);

  it("passes a package evt whose row names a process that loads it", () => {
    const minted = [{ file: PACKAGE_SAMPLE_FILE, evt: "job.fail" }];

    expect(findMisplaced(minted, vocabulary, loaders)).toEqual([]);
  });

  it("flags a package evt whose row names no process that loads it", () => {
    const minted = [{ file: PACKAGE_SAMPLE_FILE, evt: "web.render" }];

    expect(findMisplaced(minted, vocabulary, loaders)).toEqual([
      `${PACKAGE_SAMPLE_FILE}: web.render`,
    ]);
  });

  it("reaches a package an app loads only through another package", () => {
    const generators = readLoadingApps().get("packages/generators");

    expect(generators).toContain("cli");
  });
});

describe("event vocabulary", () => {
  it("logs every evt as a literal the taxonomy table lists", () => {
    const vocabulary = readVocabulary();
    const minted = readMinted();
    const unlisted = minted
      .filter(({ evt }) => !vocabulary.has(evt))
      .map(({ file, evt }) => `${file}: ${evt || "not a string literal"}`);

    expect(minted.length).toBeGreaterThan(0);
    expect(unlisted).toEqual([]);
  });

  it("logs each evt only in a process its row names", () => {
    const vocabulary = readVocabulary();
    const misplaced = findMisplaced(
      readMinted(),
      vocabulary,
      readLoadingApps(),
    );

    expect(vocabulary.size).toBeGreaterThan(0);
    expect(misplaced).toEqual([]);
  });

  it("mints every row of the taxonomy table somewhere", () => {
    const minted = new Set(readMinted().map(({ evt }) => evt));
    const unminted = [...readVocabulary().keys()].filter(
      (evt) => !minted.has(evt),
    );

    expect(minted.size).toBeGreaterThan(0);
    expect(unminted).toEqual([]);
  });
});
