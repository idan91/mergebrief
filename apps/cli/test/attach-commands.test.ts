// `draft attach`: against the REAL api app the bytes ride the upload route
// with the Bearer token, the App's push is answered by the GitHub stub at
// the Git Data endpoints, and with --draft the URL lands in the held draft.
// The receipt and refusal arms run over a scripted api, pinning the three
// requests the command sends and what it prints.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExitCodes } from "../src/exit";
import { isRecord } from "../src/utils";
import { startCliApiHarness, type CliApiHarness } from "./harness/api";
import { BASE_SHA, HEAD_SHA, SPAN_FLAGS } from "./harness/consts";
import {
  expectRefusedBeforeRequest,
  OFFLINE_REPO_ID,
  OFFLINE_REPOS_ROUTE,
  runCliOffline,
  type OfflineRunOptions,
  type ScriptedRoute,
} from "./harness/offline";
import {
  createOnlineCli,
  seedSessionedPr,
  type OnlineCli,
} from "./harness/online";

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
]);
const BRANCH_URL_PATTERN =
  /^https:\/\/github\.com\/octo\/hello\/blob\/mergebrief\/attachments\/[0-9a-f-]{36}\.png\?raw=true$/;
const SPAN_QUERY = `base=${BASE_SHA}&head=${HEAD_SHA}`;
const PULL_PATH = `/api/repos/${OFFLINE_REPO_ID}/pulls/7`;
const SESSION_PATH = `${PULL_PATH}/session?${SPAN_QUERY}`;
const UPLOAD_PATH = `${PULL_PATH}/attachments`;
const DRAFT_ID = "5";
const DRAFT_PATH = `${PULL_PATH}/session/comments/${DRAFT_ID}?${SPAN_QUERY}`;
const IMAGE_PATH = "/shots/shot.png";
const BRANCH_URL = "https://github.com/octo/hello/blob/x/a.png?raw=true";

function readImage(path: string): Uint8Array {
  if (path !== IMAGE_PATH) {
    throw new Error(`unexpected read: ${path}`);
  }
  return PNG_BYTES;
}

/** The App token mint, and an absent branch that the push creates. */
function stubGitHub(world: CliApiHarness): void {
  world.github.serve((url) => {
    const { pathname } = new URL(url);
    if (pathname.endsWith("/access_tokens")) {
      return Response.json(
        { token: "ghs_installation_token", expires_at: "2099-01-01T00:00:00Z" },
        { status: 201 },
      );
    }
    if (pathname.includes("/git/ref/")) {
      return Response.json({ message: "Not Found" }, { status: 404 });
    }
    if (pathname.endsWith("/git/blobs")) {
      return Response.json({ sha: "blob1" }, { status: 201 });
    }
    if (pathname.endsWith("/git/trees")) {
      return Response.json({ sha: "tree1" }, { status: 201 });
    }
    if (pathname.endsWith("/git/commits")) {
      return Response.json(
        { sha: "commit1", tree: { sha: "tree1" } },
        { status: 201 },
      );
    }
    if (pathname.endsWith("/git/refs")) {
      return Response.json(
        { ref: "refs/heads/mergebrief/attachments" },
        { status: 201 },
      );
    }
    return undefined;
  });
}

function readReceiptField(out: string, field: string): string {
  const parsed: unknown = JSON.parse(out);
  const value = isRecord(parsed) ? parsed[field] : undefined;
  if (typeof value !== "string") {
    throw new Error(`no ${field} in receipt: ${out}`);
  }
  return value;
}

describe("draft attach over the real api app", () => {
  let world: CliApiHarness;
  let cli: OnlineCli;

  beforeEach(async () => {
    world = await startCliApiHarness();
    cli = createOnlineCli(world);
    stubGitHub(world);
  });

  afterEach(async () => {
    await world.close();
  });

  it("posts the bytes and prints the branch url receipt verbatim", async () => {
    await seedSessionedPr(world);
    await cli.login();

    const result = await cli.run(
      ["draft", "attach", "7", IMAGE_PATH, "--json"],
      { readBinaryFile: readImage },
    );

    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(readReceiptField(result.out, "url")).toMatch(BRANCH_URL_PATTERN);
    const gitCalls = world.github.requested.filter((path) =>
      path.includes("/git/"),
    );
    const gitPaths = gitCalls.map((path) => path.split("?")[0]);
    expect(gitPaths).toEqual([
      "/repos/octo/hello/git/ref/heads%2Fmergebrief%2Fattachments",
      "/repos/octo/hello/git/blobs",
      "/repos/octo/hello/git/trees",
      "/repos/octo/hello/git/commits",
      "/repos/octo/hello/git/refs",
    ]);
  });

  it("appends the image to a held draft with --draft", async () => {
    await seedSessionedPr(world);
    await cli.login();
    const created = await cli.run([
      "draft",
      "create",
      "7",
      "--file",
      "src/a.ts",
      "--start",
      "10",
      "--end",
      "12",
      "--body",
      "tighten this",
      ...SPAN_FLAGS,
      "--json",
    ]);
    expect(created.code).toBe(ExitCodes.OK);
    const draftId = readReceiptField(created.out, "draftId");

    const attached = await cli.run(
      [
        "draft",
        "attach",
        "7",
        IMAGE_PATH,
        "--draft",
        draftId,
        ...SPAN_FLAGS,
        "--json",
      ],
      { readBinaryFile: readImage },
    );

    expect(attached.code).toBe(ExitCodes.OK);
    const url = readReceiptField(attached.out, "url");
    const session = await cli.run(["session", "7", ...SPAN_FLAGS, "--json"]);
    expect(session.out).toContain(`tighten this\\n\\n![Image](${url})`);
  });
});

/** The session `draft attach --draft` reads, holding the drafts given. */
function stubSessionRoute(
  drafts: readonly { id: string; body: string }[],
): ScriptedRoute {
  return {
    method: "GET",
    path: SESSION_PATH,
    body: JSON.stringify({ draftComments: drafts }),
  };
}

function stubUploadRoute(receipt: string): ScriptedRoute {
  return { method: "POST", path: UPLOAD_PATH, status: 201, body: receipt };
}

function makeAttachOptions(
  routes: readonly ScriptedRoute[],
): OfflineRunOptions {
  return {
    routes: [OFFLINE_REPOS_ROUTE, ...routes],
    files: { [IMAGE_PATH]: PNG_BYTES },
  };
}

const HELD_DRAFT = { id: DRAFT_ID, body: "tighten this" };
const ATTACH_TO_DRAFT = [
  "draft",
  "attach",
  "7",
  IMAGE_PATH,
  "--draft",
  DRAFT_ID,
  ...SPAN_FLAGS,
  "--json",
];

describe("draft attach over a scripted api", () => {
  it("posts the bytes under their media type after reading the draft", async () => {
    const receipt = JSON.stringify({ url: BRANCH_URL, size: 9 });
    const result = await runCliOffline(
      ATTACH_TO_DRAFT,
      makeAttachOptions([
        stubSessionRoute([HELD_DRAFT]),
        stubUploadRoute(receipt),
        { method: "PATCH", path: DRAFT_PATH },
      ]),
    );

    expect(result.err).toEqual([]);
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.out).toBe(receipt);
    expect(result.requests.map((request) => request.method)).toEqual([
      "GET",
      "GET",
      "POST",
      "GET",
      "PATCH",
    ]);
    expect(result.requests[2]).toMatchObject({
      path: UPLOAD_PATH,
      headers: { "content-type": "image/png" },
      body: PNG_BYTES,
    });
    expect(result.requests[4]).toMatchObject({
      path: DRAFT_PATH,
      body: JSON.stringify({
        body: `tighten this\n\n![Image](${BRANCH_URL})`,
      }),
    });
  });

  it("an append the server refuses still prints the image url", async () => {
    const result = await runCliOffline(
      ATTACH_TO_DRAFT,
      makeAttachOptions([
        stubSessionRoute([HELD_DRAFT]),
        stubUploadRoute(JSON.stringify({ url: BRANCH_URL })),
        {
          method: "PATCH",
          path: DRAFT_PATH,
          status: 400,
          body: JSON.stringify({ error: "body too long" }),
        },
      ]),
    );

    expect(result.code).toBe(ExitCodes.SERVER_REJECTED);
    expect(result.out).toBe("");
    expect(result.err).toEqual([
      `body too long (HTTP 400); the image is at ${BRANCH_URL}`,
    ]);
    expect(
      result.requests.filter((request) => request.path === UPLOAD_PATH),
    ).toHaveLength(1);
  });

  it("refuses an upload receipt with no url, exit 1", async () => {
    const result = await runCliOffline(
      ATTACH_TO_DRAFT,
      makeAttachOptions([
        stubSessionRoute([HELD_DRAFT]),
        stubUploadRoute("{}"),
      ]),
    );

    expect(result.code).toBe(ExitCodes.GENERIC);
    expect(result.out).toBe("");
    expect(result.err).toEqual(["upload receipt carried no url"]);
    expect(
      result.requests.filter((request) => request.method === "PATCH"),
    ).toEqual([]);
  });

  it("a draft that is not held is refused before any push, exit 4", async () => {
    const result = await runCliOffline(
      ATTACH_TO_DRAFT,
      makeAttachOptions([stubSessionRoute([])]),
    );

    expect(result.code).toBe(ExitCodes.NOT_FOUND);
    expect(result.out).toBe("");
    expect(result.err).toEqual([
      `draft ${DRAFT_ID} is not held in this session`,
    ]);
    expect(
      result.requests.filter((request) => request.path === UPLOAD_PATH),
    ).toEqual([]);
  });

  it("refuses half a span beside --draft, exit 2", async () => {
    const result = await runCliOffline(
      [
        "draft",
        "attach",
        "7",
        IMAGE_PATH,
        "--draft",
        DRAFT_ID,
        "--base",
        "a",
        "--json",
      ],
      makeAttachOptions([]),
    );
    expectRefusedBeforeRequest(result, "--base and --head");
  });
});
