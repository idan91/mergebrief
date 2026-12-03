import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const OBSERVABILITY_DOC = "docs/self-host/observability.md";
const VOCABULARY_HEADING = "### Event vocabulary";
const SECTION_HEADING = /^#{1,3} /m;
const TABLE_SEPARATOR = "| ---";
const ROW_NAME = /^\| `([a-z0-9.-]+)`/;
const EVT_KEY = /\bevt\s*:\s*/g;
const EVT_LITERAL = /^"([a-z0-9.-]+)"/;
const SOURCE_FILE = /\.(?:ts|tsx|mts)$/;
const TEST_FILE = /\.test\.tsx?$/;
const SOURCE_GROUPS = ["apps", "packages", "tools"];
const PROCESS_COLUMN = 3;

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

/** Every `evt` key in source; a value that is not a string literal reads as `""`. */
function readMinted(): Minted[] {
  return listSourceFiles().flatMap((file) => {
    const source = readFileSync(join(REPO_ROOT, file), "utf8");
    return [...source.matchAll(EVT_KEY)].map((match) => {
      const rest = source.slice(match.index + match[0].length);
      return { file, evt: EVT_LITERAL.exec(rest)?.[1] ?? "" };
    });
  });
}

/** The process an app's line logs under; a package logs under whichever app loads it. */
function readOwningApp(file: string): string | undefined {
  const [group, member] = file.split("/");
  return group === "apps" ? member : undefined;
}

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

  it("logs an app's evt only where its row names that process", () => {
    const vocabulary = readVocabulary();
    const misplaced = readMinted()
      .filter(({ file, evt }) => {
        const app = readOwningApp(file);
        const processes = vocabulary.get(evt);
        return app !== undefined && processes?.has(app) === false;
      })
      .map(({ file, evt }) => `${file}: ${evt}`);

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
