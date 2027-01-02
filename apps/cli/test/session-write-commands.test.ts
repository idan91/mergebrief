import { CommentAnchorKinds } from "types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildCreateDraftPayload,
  buildReanchorPayload,
} from "../src/commands/session-write/utils";
import { ExitCodes } from "../src/exit";
import { isRecord } from "../src/utils";
import { startCliApiHarness, type CliApiHarness } from "./harness/api";
import { BASE_SHA, HEAD_SHA, SPAN_FLAGS } from "./harness/consts";
import {
  expectRefusedBeforeRequest,
  expectRelayedRequest,
  HUMAN_ONLY_REFUSAL,
  OFFLINE_REPO_ID,
  OFFLINE_REPOS_ROUTE,
  runCliOffline,
} from "./harness/offline";
import {
  createOnlineCli,
  seedSessionedPr,
  type OnlineCli,
} from "./harness/online";

const SPAN_QUERY = `base=${BASE_SHA}&head=${HEAD_SHA}`;
const COMMENTS_PATH = `/api/repos/${OFFLINE_REPO_ID}/pulls/7/session/comments`;
const CREATE_FLAGS = [
  "--file",
  "src/a.ts",
  "--start",
  "10",
  "--end",
  "12",
  "--body",
  "tighten this",
];

function draftIdOf(out: string): string {
  const parsed: unknown = JSON.parse(out);
  if (!isRecord(parsed)) {
    throw new Error(`no draftId in receipt: ${out}`);
  }
  const draftId = parsed["draftId"];
  if (typeof draftId !== "string") {
    throw new Error(`no draftId in receipt: ${out}`);
  }
  return draftId;
}

describe("session write commands over the real api app", () => {
  let world: CliApiHarness;
  let cli: OnlineCli;

  beforeEach(async () => {
    world = await startCliApiHarness();
    cli = createOnlineCli(world);
  });

  afterEach(async () => {
    await world.close();
  });

  it("draft create --start-side and bare --file land as the session echoes", async () => {
    await seedSessionedPr(world);
    await cli.login();
    const crossing = await cli.run([
      "draft",
      "create",
      "7",
      "--file",
      "src/a.ts",
      "--start-side",
      "old",
      "--start",
      "10",
      "--end",
      "12",
      "--body",
      "spans both sides",
      ...SPAN_FLAGS,
      "--json",
    ]);
    expect(crossing.err).toEqual([]);
    expect(crossing.code).toBe(ExitCodes.OK);
    const onFile = await cli.run([
      "draft",
      "create",
      "7",
      "--file",
      "src/b.ts",
      "--body",
      "on the file",
      ...SPAN_FLAGS,
      "--json",
    ]);
    expect(onFile.err).toEqual([]);
    expect(onFile.code).toBe(ExitCodes.OK);

    const session = await cli.run(["session", "7", ...SPAN_FLAGS, "--json"]);
    expect(session.out).toContain('"startSide":"old"');
    expect(session.out).toContain('"kind":"file"');
    expect(session.out).toContain('"filePath":"src/b.ts"');
    expect(session.out).toContain('"body":"on the file"');
    expect(session.out).not.toContain('"filePath":"src/b.ts","startLine"');
  });

  it("draft create with flags answers a draft id; update edits it silently", async () => {
    await seedSessionedPr(world);
    await cli.login();
    const created = await cli.run([
      "draft",
      "create",
      "7",
      ...CREATE_FLAGS,
      ...SPAN_FLAGS,
      "--json",
    ]);
    expect(created.err).toEqual([]);
    expect(created.code).toBe(ExitCodes.OK);
    const draftId = draftIdOf(created.out);
    expect(draftId).toMatch(/^\d+$/);

    const flagged = await cli.run([
      "draft",
      "update",
      "7",
      draftId,
      "--body",
      "sharper wording",
      ...SPAN_FLAGS,
      "--json",
    ]);
    expect(flagged.err).toEqual([]);
    expect(flagged.code).toBe(ExitCodes.OK);
    expect(flagged.out).toBe("");

    const filed = await cli.run(
      ["draft", "update", "7", draftId, "-F", "-", ...SPAN_FLAGS],
      { readStdin: async () => JSON.stringify({ body: "even sharper" }) },
    );
    expect(filed.err).toEqual([]);
    expect(filed.code).toBe(ExitCodes.OK);
    expect(filed.out).toBe("");

    const session = await cli.run(["session", "7", ...SPAN_FLAGS, "--json"]);
    expect(session.out).toContain('"body":"even sharper"');
  });

  it("chunk-read marks read by default and --unread flips it", async () => {
    await seedSessionedPr(world, {
      body: JSON.stringify({
        changeGroups: [],
        chunks: [{ id: "chunk-1", file: "src/app.ts" }],
      }),
    });
    await cli.login();
    const marked = await cli.run([
      "chunk-read",
      "7",
      "chunk-1",
      ...SPAN_FLAGS,
      "--json",
    ]);
    expect(marked.err).toEqual([]);
    expect(marked.code).toBe(ExitCodes.OK);
    expect(marked.out).toBe("");
    const afterMark = await cli.run(["session", "7", ...SPAN_FLAGS, "--json"]);
    expect(JSON.parse(afterMark.out).readMarks).toEqual(["chunk-1"]);

    const cleared = await cli.run([
      "chunk-read",
      "7",
      "chunk-1",
      "--unread",
      ...SPAN_FLAGS,
      "--json",
    ]);
    expect(cleared.err).toEqual([]);
    expect(cleared.code).toBe(ExitCodes.OK);
    expect(cleared.out).toBe("");
    const afterClear = await cli.run(["session", "7", ...SPAN_FLAGS, "--json"]);
    expect(JSON.parse(afterClear.out).readMarks).toEqual([]);
  });
});

describe("session write payload builders", () => {
  it("buildReanchorPayload carries --start-side for a human-only reanchor", () => {
    expect(
      buildReanchorPayload({
        file: "src/a.ts",
        side: "new",
        startSide: "old",
        start: "10",
        end: "12",
      }),
    ).toEqual({
      filePath: "src/a.ts",
      side: "new",
      startSide: "old",
      startLine: 10,
      endLine: 12,
    });
  });

  it("buildCreateDraftPayload sends --file with no span as file", () => {
    expect(
      buildCreateDraftPayload({
        file: "src/a.ts",
        body: "on the file",
      }),
    ).toEqual({
      kind: CommentAnchorKinds.FILE,
      filePath: "src/a.ts",
      body: "on the file",
    });
  });

  it.each([
    [{ start: "10" }, /only one of --start\/--end/],
    [{ end: "12" }, /only one of --start\/--end/],
    [{ side: "new" }, /cannot take --side or --start-side/],
  ])(
    "buildCreateDraftPayload rejects --file with only %j",
    (flags, message) => {
      expect(() =>
        buildCreateDraftPayload({
          file: "src/a.ts",
          ...flags,
          body: "on the file",
        }),
      ).toThrow(
        expect.objectContaining({
          code: ExitCodes.USAGE,
          message: expect.stringMatching(message),
        }),
      );
    },
  );

  it("buildReanchorPayload converts a Line comment onto a file", () => {
    expect(buildReanchorPayload({ file: "src/a.ts" })).toEqual({
      kind: CommentAnchorKinds.FILE,
      filePath: "src/a.ts",
    });
  });
});

describe("session write refusals before any request", () => {
  it.each([
    [["draft", "create", "7", "-F", "-", "--start-side", "old"]],
    [["draft", "create", "7", "-F", "-", "--body", "x"]],
    [["draft", "reanchor", "7", "1", "-F", "-", "--start", "5"]],
    [["draft", "update", "7", "1", "-F", "-", "--body", "x"]],
  ])("%j rejects -F mixed with flags, exit 2", async (argv) => {
    const result = await runCliOffline([...argv, ...SPAN_FLAGS], {
      stdin: "{}",
    });
    expectRefusedBeforeRequest(result, "mutually exclusive");
  });

  it("draft create --start 0 exits 2, positive integers only", async () => {
    const result = await runCliOffline([
      "draft",
      "create",
      "7",
      "--file",
      "src/a.ts",
      "--start",
      "0",
      "--end",
      "2",
      "--body",
      "x",
      ...SPAN_FLAGS,
      "--json",
    ]);
    expectRefusedBeforeRequest(result, "--start");
  });

  it("draft create with half a span exits 2 before target resolution", async () => {
    const result = await runCliOffline([
      "draft",
      "create",
      "7",
      ...CREATE_FLAGS,
      "--base",
      "a",
      "--json",
    ]);
    expectRefusedBeforeRequest(result, "--base and --head");
  });

  it("chunk-read rejects --read with --unread, exit 2", async () => {
    const result = await runCliOffline([
      "chunk-read",
      "7",
      "chunk-1",
      "--read",
      "--unread",
      ...SPAN_FLAGS,
      "--json",
    ]);
    expectRefusedBeforeRequest(result, "--read and --unread");
  });
});

describe("session write relays over a scripted api", () => {
  it("a -F payload reaches the server untouched, no side default injected", async () => {
    const payload = JSON.stringify({
      filePath: "src/a.ts",
      side: "old",
      startLine: 3,
      endLine: 4,
      body: "why was this removed?",
    });
    const receipt = JSON.stringify({ draftId: "1" });
    const create = {
      method: "POST",
      path: `${COMMENTS_PATH}?${SPAN_QUERY}`,
      status: 201,
      body: receipt,
    };
    const result = await runCliOffline(
      ["draft", "create", "7", "-F", "-", ...SPAN_FLAGS, "--json"],
      { stdin: payload, routes: [OFFLINE_REPOS_ROUTE, create] },
    );
    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(receipt);
    expectRelayedRequest(result, create, payload);
  });

  it("draft reanchor relays the server's human-only refusal as exit 5", async () => {
    const reanchor = {
      method: "PUT",
      path: `${COMMENTS_PATH}/9/anchor?${SPAN_QUERY}`,
      status: 403,
      body: HUMAN_ONLY_REFUSAL,
    };
    const result = await runCliOffline(
      [
        "draft",
        "reanchor",
        "7",
        "9",
        "--file",
        "src/a.ts",
        "--start",
        "20",
        "--end",
        "22",
        ...SPAN_FLAGS,
        "--json",
      ],
      { routes: [OFFLINE_REPOS_ROUTE, reanchor] },
    );
    expect(result.code).toBe(ExitCodes.SERVER_REJECTED);
    expect(result.out).toBe("");
    expect(result.err).toHaveLength(1);
    expect(result.err[0]).toContain("403");
    expectRelayedRequest(
      result,
      reanchor,
      JSON.stringify({
        side: "new",
        filePath: "src/a.ts",
        startLine: 20,
        endLine: 22,
      }),
    );
  });

  it("draft delete relays the server's human-only refusal as exit 5", async () => {
    const remove = {
      method: "DELETE",
      path: `${COMMENTS_PATH}/9?${SPAN_QUERY}`,
      status: 403,
      body: HUMAN_ONLY_REFUSAL,
    };
    const result = await runCliOffline(
      ["draft", "delete", "7", "9", ...SPAN_FLAGS, "--json"],
      { routes: [OFFLINE_REPOS_ROUTE, remove] },
    );
    expect(result.code).toBe(ExitCodes.SERVER_REJECTED);
    expect(result.out).toBe("");
    expect(result.err).toHaveLength(1);
    expect(result.err[0]).toContain("403");
    expectRelayedRequest(result, remove, undefined);
  });
});
