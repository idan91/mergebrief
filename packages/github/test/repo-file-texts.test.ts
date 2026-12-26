import { createHash } from "node:crypto";
import type { Octokit } from "octokit";
import { describe, expect, it, vi } from "vitest";
import { GitHubApiErrorCodes } from "../src/errors";
import { getRepoFile } from "../src/operations/repo-file";
import {
  fetchRepoFileTexts,
  REPO_FILE_TEXTS_PAGE_SIZE,
  type CommitFileRef,
} from "../src/operations/repo-file-texts";
import { graphqlResponseError, LEAKED_TOKEN } from "./fixtures/graphql-error";
import { makeOctokitFactory, stubGitHubFetch } from "./client/helpers";

const PREV_HEAD = "1".repeat(40);
const NEW_HEAD = "2".repeat(40);
const REPO = { owner: "o", repo: "r" };
const MAX_BYTES = 64;
const REGULAR_MODE = 0o100644;

function makeFileRef(path: string, ref = PREV_HEAD): CommitFileRef {
  return { path, ref, maxBytes: MAX_BYTES };
}

function hashBlob(bytes: Buffer): string {
  const header = `blob ${bytes.length}\0`;
  return createHash("sha1").update(header).update(bytes).digest("hex");
}

/** A tree entry as GitHub answers it: `text` is a lossy decode of the bytes. */
function makeEntry(bytes: Buffer, mode = REGULAR_MODE, text?: string | null) {
  const served = text === undefined ? bytes.toString("utf8") : text;
  return { mode, object: { oid: hashBlob(bytes), text: served } };
}

function stubGraphql(graphql: ReturnType<typeof vi.fn>): Octokit {
  const stub = { graphql };
  return stub as unknown as Octokit;
}

/** The text one file's entry proves. */
async function readEntry(entry: unknown): Promise<unknown> {
  const graphql = vi
    .fn()
    .mockResolvedValue({ repository: { c0: { f0: entry } } });
  const read = await fetchRepoFileTexts(stubGraphql(graphql), {
    ...REPO,
    files: [makeFileRef("a.ts")],
  });
  return read.ok ? read.value[0] : read.error;
}

/** What the contents API answers for the same bytes. */
async function readOneByOne(bytes: Buffer): Promise<unknown> {
  const request = vi.fn().mockResolvedValue({
    data: {
      type: "file",
      size: bytes.length,
      sha: hashBlob(bytes),
      content: bytes.toString("base64"),
      encoding: "base64",
    },
  });
  const read = await getRepoFile({ request } as unknown as Octokit, {
    ...REPO,
    ...makeFileRef("a.ts"),
  });
  return read.ok && read.value.kind === "file" ? read.value.content : undefined;
}

describe("fetchRepoFileTexts against getRepoFile on the same bytes", () => {
  it.each([
    ["text", Buffer.from("a\nb\n")],
    ["an empty file", Buffer.from("")],
    ["CRLF line ends", Buffer.from("a\r\nb\r\n")],
    ["a byte order mark", Buffer.from("\ufeffa\n")],
    ["wide text", Buffer.from("漢字 😀\n")],
    ["no newline at the end", Buffer.from("a")],
    ["a NUL inside text", Buffer.from("a\0b\n")],
  ])("reads %s the same", async (_name, bytes) => {
    const text = await readEntry(makeEntry(bytes));

    expect(text).toBeTypeOf("string");
    expect(text).toBe(await readOneByOne(bytes));
  });

  it("reads an executable file as text", async () => {
    const entry = makeEntry(Buffer.from("#!/bin/sh\n"), 0o100755);

    expect(await readEntry(entry)).toBe("#!/bin/sh\n");
  });
});

describe("fetchRepoFileTexts on what GraphQL cannot prove", () => {
  const text = Buffer.from("a\nb\n");
  const notUtf8 = Buffer.from([0x61, 0xff, 0x0a]);

  it.each([
    ["bytes that are not UTF-8", makeEntry(notUtf8)],
    ["a binary blob", makeEntry(notUtf8, REGULAR_MODE, null)],
    ["a text cut short", makeEntry(text, REGULAR_MODE, "a\n")],
    [
      "a dropped byte order mark",
      makeEntry(Buffer.from("\ufeffa"), 33188, "a"),
    ],
    ["a file past the byte bound", makeEntry(Buffer.alloc(MAX_BYTES + 1, 97))],
    ["a symlink", makeEntry(Buffer.from("target"), 0o120000)],
    ["a submodule", { mode: 0o160000, object: null }],
    ["a directory", { mode: 0o040000, object: {} }],
    ["a path the commit lacks", null],
    ["an entry out of shape", { mode: "100644" }],
  ])("gives no text for %s", async (_name, entry) => {
    expect(await readEntry(entry)).toBeUndefined();
  });

  it("gives no text for a commit GitHub does not have", async () => {
    const graphql = vi.fn().mockResolvedValue({ repository: { c0: null } });

    const read = await fetchRepoFileTexts(stubGraphql(graphql), {
      ...REPO,
      files: [makeFileRef("a.ts")],
    });

    expect(read).toEqual({ ok: true, value: [undefined] });
  });
});

describe("fetchRepoFileTexts requests", () => {
  it("answers in the order asked and sends paths only as variables", async () => {
    const hostile = 'x") { id } #';
    const graphql = vi.fn().mockResolvedValue({
      repository: {
        c0: { f0: makeEntry(Buffer.from("old")) },
        c1: {
          f1: makeEntry(Buffer.from("new")),
          f2: makeEntry(Buffer.from("odd")),
        },
      },
    });

    const read = await fetchRepoFileTexts(stubGraphql(graphql), {
      ...REPO,
      files: [
        makeFileRef("a.ts", PREV_HEAD),
        makeFileRef("a.ts", NEW_HEAD),
        makeFileRef(hostile, NEW_HEAD),
      ],
    });

    expect(read).toEqual({ ok: true, value: ["old", "new", "odd"] });
    const [query, variables] = graphql.mock.calls[0] ?? [];
    expect(String(query)).not.toContain(hostile);
    expect(variables).toMatchObject({
      c0: PREV_HEAD,
      c1: NEW_HEAD,
      p0: "a.ts",
      p1: "a.ts",
      p2: hostile,
    });
  });

  it("asks nothing for no files and refuses more than a page", async () => {
    const graphql = vi.fn();
    const files = Array.from(
      { length: REPO_FILE_TEXTS_PAGE_SIZE + 1 },
      (_unused, index) => makeFileRef(`${index}.ts`),
    );

    const none = { ...REPO, files: [] };
    expect(await fetchRepoFileTexts(stubGraphql(graphql), none)).toEqual({
      ok: true,
      value: [],
    });
    await expect(
      fetchRepoFileTexts(stubGraphql(graphql), { ...REPO, files }),
    ).rejects.toThrow("at most 100 files");
    expect(graphql).not.toHaveBeenCalled();
  });

  it("asks once when GitHub answers 502", async () => {
    const stub = stubGitHubFetch(() => ({ status: 502, body: {} }));
    const octokit = makeOctokitFactory(stub)("ghu_viewer");

    const read = await fetchRepoFileTexts(octokit, {
      ...REPO,
      files: [makeFileRef("a.ts")],
    });

    expect(read).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.REQUEST_FAILED },
    });
    expect(stub.requests).toHaveLength(1);
  });

  it("gives up at its deadline", async () => {
    const stub = stubGitHubFetch(() => undefined);
    const octokit = makeOctokitFactory(stub)("ghu_viewer");

    const read = await fetchRepoFileTexts(octokit, {
      ...REPO,
      files: [makeFileRef("a.ts")],
      deadlineMs: 10,
    });

    expect(read).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.REQUEST_FAILED },
    });
  });
});

describe("fetchRepoFileTexts refusals", () => {
  const files = [makeFileRef("a.ts"), makeFileRef("b.ts")];

  it("keeps the texts of a partial answer and none for the failed entry", async () => {
    const errors = [
      { type: "INTERNAL", path: ["repository", "c0", "f0"], message: "failed" },
    ];
    const data = {
      repository: { c0: { f0: null, f1: makeEntry(Buffer.from("b\n")) } },
    };
    const error = Object.assign(graphqlResponseError(errors), { data });
    const graphql = vi.fn().mockRejectedValue(error);

    const read = await fetchRepoFileTexts(stubGraphql(graphql), {
      ...REPO,
      files,
    });

    expect(read).toEqual({ ok: true, value: [undefined, "b\n"] });
  });

  it("reports not-found when GitHub hides the repository", async () => {
    const hidden = vi.fn().mockResolvedValue({ repository: null });
    const errors = [{ type: "NOT_FOUND", message: "gone" }];
    const thrown = Object.assign(graphqlResponseError(errors), {
      data: { repository: null },
    });

    for (const graphql of [hidden, vi.fn().mockRejectedValue(thrown)]) {
      const read = await fetchRepoFileTexts(stubGraphql(graphql), {
        ...REPO,
        files,
      });

      expect(read).toMatchObject({
        ok: false,
        error: { code: GitHubApiErrorCodes.NOT_FOUND },
      });
    }
  });

  it.each([
    ["FORBIDDEN", GitHubApiErrorCodes.FORBIDDEN],
    ["RATE_LIMITED", GitHubApiErrorCodes.RATE_LIMITED],
  ])("maps a %s answer without its response", async (type, code) => {
    const error = graphqlResponseError([{ type, message: "refused" }]);
    const graphql = vi.fn().mockRejectedValue(error);

    const read = await fetchRepoFileTexts(stubGraphql(graphql), {
      ...REPO,
      files,
    });

    expect(read).toMatchObject({ ok: false, error: { code } });
    expect(JSON.stringify(read)).not.toContain(LEAKED_TOKEN);
  });

  it("refuses an answer out of shape", async () => {
    const graphql = vi.fn().mockResolvedValue({ repository: "x" });

    const read = await fetchRepoFileTexts(stubGraphql(graphql), {
      ...REPO,
      files,
    });

    expect(read).toMatchObject({
      ok: false,
      error: { code: GitHubApiErrorCodes.REQUEST_FAILED },
    });
  });
});
