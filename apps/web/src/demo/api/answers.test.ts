// Every fixture answer goes through the reader the production screen parses
// it with: a shape the live API would fail is a shape the demo fails too.
import { splitUnifiedDiffByFile } from "brief-core/chunk-layout";
import {
  ApiErrorCodes,
  buildOperationPath,
  DIFF_MODE_HEADER,
  DiffModes,
  parseApiErrorBody,
  ProductActionIds,
  ProductQueryIds,
} from "contract";
import { DiffSides, HttpMethods, HttpStatuses, type DiffSide } from "types";
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseViewer } from "@web/features/account/schemas";
import { ViewerStates } from "@web/features/account/types";
import { buildExplanationSchema } from "@web/features/brief/explanation";
import {
  briefContextSchema,
  parseBrief,
  parseComparisonMarks,
  parseRevisionNarrativeArtifact,
} from "@web/features/brief/model";
import {
  mentionTargetsResponseSchema,
  prConversationSchema,
} from "@web/features/conversation/schemas";
import { inboxResponseSchema } from "@web/features/inbox/schemas";
import { prSummarySchema, pullStackSchema } from "@web/features/pulls/schemas";
import { spendViewSchema } from "@web/features/settings/schemas";
import { tokensViewSchema } from "@web/features/tokens/schemas";
import { parseReviewSessionPayload } from "@web/features/review/session";
import { parseVersion } from "@web/features/version/schemas";
import { answerDemoRequest } from "./answers";
import { DEMO_BASE_SHA, DEMO_REV1_HEAD, DEMO_REV2_HEAD } from "./briefs/consts";
import {
  DEMO_HELD_BEHIND_PR_NUMBER,
  DEMO_HELD_PR_NUMBER,
  DEMO_PR,
  DEMO_VIEWER_ID,
  DEMO_VIEWER_LOGIN,
} from "./consts";
import { createDemoSessionStore } from "./session";
import type { PullReadId } from "./types";

const ORIGIN = "http://demo.local";
const REV2_SPAN = `base=${DEMO_BASE_SHA}&head=${DEMO_REV2_HEAD}`;
const REV1_SPAN = `base=${DEMO_BASE_SHA}&head=${DEMO_REV1_HEAD}`;
const PREVIOUS_BRIEF_SPAN = `base=${DEMO_REV1_HEAD}&head=${DEMO_REV2_HEAD}`;
const CONTROLLER_FILE = "apps/api/src/routes/auth/sessions/controller.ts";
const MENU_FILE =
  "apps/web/src/features/account/components/AccountMenu/AccountMenu.tsx";
const DIALOG_FILE =
  "apps/web/src/features/account/components/AccountMenu/SignOutModal/SignOutModal.tsx";
const REV1_GROUP_TITLE =
  'Add "Sign out everywhere": a revoke-all-sessions endpoint and its Account menu row';
const REV2_GROUP_TITLES = [
  'Add "Sign out everywhere": a revoke-all-sessions endpoint and a sign-out dialog in the Account menu',
  "Make Brief page shortcuts stand down inside dialogs as well as menus",
];
const REV1_FILE_COUNT = 18;
const REV2_FILE_COUNT = 28;

function readGet(path: string): Response {
  const url = new URL(path, ORIGIN);
  return answerDemoRequest(
    { method: HttpMethods.GET, url },
    createDemoSessionStore(),
  );
}

function readPullOperation(
  id: PullReadId,
  query = "",
  prNumber: number = DEMO_PR.prNumber,
): Response {
  const path = buildOperationPath(id, { repoId: DEMO_PR.repoId, prNumber });
  return readGet(query === "" ? path : `${path}?${query}`);
}

async function readDiffFiles(
  span: string,
): Promise<ReadonlyMap<string, string>> {
  const response = readPullOperation(ProductQueryIds.READ_DIFF, span);
  expect(response.status).toBe(HttpStatuses.OK);
  return splitUnifiedDiffByFile(await response.text());
}

const HUNK_START = /^@@ -(?<old>\d+)(?:,\d+)? \+(?<new>\d+)/;
const OTHER_SIDE_MARKS = {
  [DiffSides.OLD]: "+",
  [DiffSides.NEW]: "-",
} as const;

interface PatchSide {
  /** Every row the patch shows of that side's file, by its line number there. */
  readonly rows: ReadonlyMap<number, string>;
  /** The rows only that side has. */
  readonly changed: ReadonlySet<number>;
}

function readPatchSide(patch: string, side: DiffSide): PatchSide {
  const rows = new Map<number, string>();
  const changed = new Set<number>();
  const otherSide = OTHER_SIDE_MARKS[side];
  let nextLine: number | undefined;

  for (const row of patch.split("\n")) {
    const start = HUNK_START.exec(row)?.groups?.[side];
    if (start !== undefined) {
      nextLine = Number(start);
      continue;
    }
    if (nextLine === undefined) {
      continue;
    }
    if (row.startsWith(otherSide) || row.startsWith("\\")) {
      continue;
    }
    if (/^[+-]/.test(row)) {
      changed.add(nextLine);
    }
    rows.set(nextLine, row.slice(1));
    nextLine += 1;
  }

  return { rows, changed };
}

const EXPLAINED_REVISIONS = [
  { name: "revision 1", head: DEMO_REV1_HEAD, span: REV1_SPAN },
  { name: "revision 2", head: DEMO_REV2_HEAD, span: REV2_SPAN },
];

async function readExplanationAnswer(head: string, span: string) {
  const schema = buildExplanationSchema({
    repoId: DEMO_PR.repoId,
    prNumber: DEMO_PR.prNumber,
    base: DEMO_BASE_SHA,
    head,
    viewerId: DEMO_VIEWER_ID,
  });
  const response = readPullOperation(ProductQueryIds.READ_EXPLANATION, span);
  const view = schema.parse(await response.json());
  if (view.result === undefined) {
    throw new Error("the demo serves no explanation");
  }
  return view.result.answer;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("answerDemoRequest reads", () => {
  it("signs the demo viewer in", async () => {
    const response = readGet("/api/auth/session");

    expect(response.status).toBe(HttpStatuses.OK);
    expect(parseViewer(await response.json())).toMatchObject({
      kind: ViewerStates.SIGNED_IN,
      login: DEMO_VIEWER_LOGIN,
      operator: false,
    });
  });

  it("reports a version with nothing newer to notice", async () => {
    const parsed = parseVersion(await readGet("/api/version").json());

    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.value.latest).toBeUndefined();
  });

  it("lists the demo pull request and the held one in the inbox", async () => {
    const response = readGet("/api/inbox?state=open&page=1");
    const inbox = inboxResponseSchema.parse(await response.json());

    expect(inbox.items.map((item) => item.prNumber)).toEqual([
      DEMO_PR.prNumber,
      DEMO_HELD_PR_NUMBER,
    ]);
    expect(inbox.viewer.login).toBe(DEMO_VIEWER_LOGIN);
    expect(inbox.heldTotal).toBe(1);
    expect(inbox.items[1]?.generation?.unmetConditions).toHaveLength(3);
  });

  it("lists only the held pull request in the held view", async () => {
    const response = readGet("/api/inbox?generation=held");
    const inbox = inboxResponseSchema.parse(await response.json());

    expect(inbox.items.map((item) => item.prNumber)).toEqual([
      DEMO_HELD_PR_NUMBER,
    ]);
    expect(inbox.total).toBe(1);
    expect(inbox.heldTotal).toBe(1);
  });

  it("holds the held pull request's head with every condition read", async () => {
    const response = readPullOperation(
      ProductQueryIds.READ_PULL,
      "",
      DEMO_HELD_PR_NUMBER,
    );
    const meta = prSummarySchema.parse(await response.json());

    expect(meta.generation?.status).toBe("held");
    expect(meta.revisions).toBeUndefined();
    expect(meta.generation?.unmetConditions?.map((item) => item.kind)).toEqual([
      "ready-for-review",
      "ci",
      "any",
    ]);
  });

  it("keeps the first brief behind the held push on the other pull", async () => {
    const response = readPullOperation(
      ProductQueryIds.READ_PULL,
      "",
      DEMO_HELD_BEHIND_PR_NUMBER,
    );
    const meta = prSummarySchema.parse(await response.json());
    const brief = readPullOperation(
      ProductQueryIds.READ_BRIEF,
      REV1_SPAN,
      DEMO_HELD_BEHIND_PR_NUMBER,
    );

    expect(meta.generation?.status).toBe("held");
    expect(meta.revisions?.map((revision) => revision.headSha)).toEqual([
      DEMO_REV1_HEAD,
    ]);
    expect(brief.status).toBe(HttpStatuses.OK);
  });

  it("describes two revisions with a previous-brief comparison", async () => {
    const body: unknown = await readPullOperation(
      ProductQueryIds.READ_PULL,
    ).json();
    const meta = prSummarySchema.parse(body);

    expect(meta.revisions?.map((revision) => revision.headSha)).toEqual([
      DEMO_REV1_HEAD,
      DEMO_REV2_HEAD,
    ]);
    expect(meta.headSha).toBe(DEMO_REV2_HEAD);
    expect(meta.comparisons?.previousBrief).toMatchObject({
      kind: "available",
      narrativeAvailable: true,
    });
    expect(meta.viewerCanPush).toBe(false);
    expect(meta.viewerCanResolve).toBe(false);
  });

  it("serves each revision's brief for its exact span", async () => {
    const latest = readPullOperation(ProductQueryIds.READ_BRIEF, REV2_SPAN);
    const earlier = readPullOperation(ProductQueryIds.READ_BRIEF, REV1_SPAN);
    const unknown = readPullOperation(
      ProductQueryIds.READ_BRIEF,
      `base=${DEMO_BASE_SHA}&head=deadbeef`,
    );

    const parsedLatest = parseBrief(await latest.text());
    const parsedEarlier = parseBrief(await earlier.text());
    expect(parsedLatest.ok).toBe(true);
    expect(
      parsedLatest.ok &&
        parsedLatest.value.changeGroups.map((group) => group.title),
    ).toEqual(REV2_GROUP_TITLES);
    expect(
      parsedEarlier.ok &&
        parsedEarlier.value.changeGroups.map((group) => group.title),
    ).toEqual([REV1_GROUP_TITLE]);
    expect(unknown.status).toBe(HttpStatuses.NOT_FOUND);
  });

  it.each(EXPLAINED_REVISIONS)(
    "quotes the code of $name in its explanation as the diff has it",
    async ({ head, span }) => {
      const answer = await readExplanationAnswer(head, span);
      const files = await readDiffFiles(span);
      const passages = [
        ...answer.outcomes.flatMap((outcome) => [
          outcome.first,
          ...outcome.related,
        ]),
        ...(answer.smaller ?? []).map((change) => change.passage),
      ];

      const misquoted = passages.filter((passage) => {
        const patch = files.get(passage.path) ?? "";
        const { rows } = readPatchSide(patch, passage.side);
        return passage.lines.some(
          (line, index) => rows.get(passage.startLine + index) !== line,
        );
      });

      expect(passages.length).toBeGreaterThan(0);
      expect(misquoted).toEqual([]);
    },
  );

  it("refuses an explanation of a span it does not hold", () => {
    const response = readPullOperation(
      ProductQueryIds.READ_EXPLANATION,
      `base=${DEMO_BASE_SHA}&head=deadbeef`,
    );

    expect(response.status).toBe(HttpStatuses.NOT_FOUND);
  });

  it("serves each revision's full span with every file it touches", async () => {
    const earlier = await readDiffFiles(REV1_SPAN);
    const latest = await readDiffFiles(REV2_SPAN);

    expect(earlier.size).toBe(REV1_FILE_COUNT);
    expect(latest.size).toBe(REV2_FILE_COUNT);
    expect(earlier.has(DIALOG_FILE)).toBe(false);
    expect(latest.has(DIALOG_FILE)).toBe(true);
  });

  it("serves the previous-brief span without the files it left alone", async () => {
    const earlier = await readDiffFiles(REV1_SPAN);
    const latest = await readDiffFiles(REV2_SPAN);
    const previousBrief = await readDiffFiles(PREVIOUS_BRIEF_SPAN);

    expect(previousBrief.has(CONTROLLER_FILE)).toBe(false);
    expect(previousBrief.get(MENU_FILE)).not.toBe(latest.get(MENU_FILE));
    expect(previousBrief.get(DIALOG_FILE)).toBe(latest.get(DIALOG_FILE));
    expect(earlier.get(CONTROLLER_FILE)).toBe(latest.get(CONTROLLER_FILE));
  });

  it.each([
    { span: REV2_SPAN, mode: DiffModes.COMPARE },
    { span: PREVIOUS_BRIEF_SPAN, mode: DiffModes.REVISION_SPAN },
  ])("names the $mode read it served", ({ span, mode }) => {
    const response = readPullOperation(ProductQueryIds.READ_DIFF, span);

    expect(response.headers.get(DIFF_MODE_HEADER)).toBe(mode);
  });

  it.each([
    {
      name: "reversed",
      span: `base=${DEMO_REV2_HEAD}&head=${DEMO_REV1_HEAD}`,
    },
    { name: "unknown head", span: `base=${DEMO_BASE_SHA}&head=deadbeef` },
    { name: "baseless", span: `head=${DEMO_REV2_HEAD}` },
  ])("refuses the $name diff span as not found", async ({ span }) => {
    const response = readPullOperation(ProductQueryIds.READ_DIFF, span);

    expect(response.status).toBe(HttpStatuses.NOT_FOUND);
    expect(parseApiErrorBody(await response.json())?.code).toBe(
      ApiErrorCodes.NOT_FOUND,
    );
    expect(response.headers.get(DIFF_MODE_HEADER)).toBe(DiffModes.COMPARE);
  });

  it("serves the previous-brief marks and the revision narrative", async () => {
    const marks = readPullOperation(
      ProductQueryIds.READ_MARKS,
      `baseline=${DEMO_REV1_HEAD}&head=${DEMO_REV2_HEAD}`,
    );
    const narrative = readPullOperation(
      ProductQueryIds.READ_NARRATIVE,
      `prevHead=${DEMO_REV1_HEAD}&head=${DEMO_REV2_HEAD}`,
    );

    expect(parseComparisonMarks(await marks.json()).ok).toBe(true);
    expect(parseRevisionNarrativeArtifact(await narrative.text()).ok).toBe(
      true,
    );
  });

  it("answers the layout read with no stored counts", async () => {
    const layout = readPullOperation(ProductQueryIds.READ_BRIEF_LAYOUT);

    expect(layout.status).toBe(HttpStatuses.OK);
    expect(await layout.json()).toEqual({ layout: null });
  });

  it("carries no repo config, no live stack and no mention targets", async () => {
    const context = readPullOperation(ProductQueryIds.READ_BRIEF_CONTEXT);
    const stack = readPullOperation(ProductQueryIds.READ_STACK);
    const targets = readGet(
      `${buildOperationPath(ProductQueryIds.RESOLVE_MENTION_TARGETS, { repoId: DEMO_PR.repoId })}?targets=octocat`,
    );

    expect(briefContextSchema.parse(await context.json())).toBeNull();
    expect(pullStackSchema.parse(await stack.json()).stack).toBeUndefined();
    expect(mentionTargetsResponseSchema.parse(await targets.json())).toEqual({
      users: [],
      teams: [],
    });
  });

  it("serves a conversation with an outdated thread on the first push", async () => {
    const conversation = prConversationSchema.parse(
      await readPullOperation(ProductQueryIds.READ_CONVERSATION).json(),
    );

    expect(conversation.threads.length).toBeGreaterThanOrEqual(2);
    expect(
      conversation.threads.some(
        (thread) => thread.isOutdated && thread.anchorSha === DEMO_REV1_HEAD,
      ),
    ).toBe(true);
    expect(conversation.reviews).toHaveLength(2);
  });

  it("anchors every placed thread on a line its revision adds", async () => {
    const conversation = prConversationSchema.parse(
      await readPullOperation(ProductQueryIds.READ_CONVERSATION).json(),
    );
    const latest = await readDiffFiles(REV2_SPAN);
    const placed = conversation.threads.filter(
      (thread) => thread.line !== undefined,
    );

    const offDiff = placed.filter((thread) => {
      const patch = latest.get(thread.path) ?? "";
      const { changed } = readPatchSide(patch, DiffSides.NEW);
      return !changed.has(thread.line ?? Number.NaN);
    });

    expect(placed.length).toBeGreaterThan(0);
    expect(placed.every((thread) => thread.anchorSha === DEMO_REV2_HEAD)).toBe(
      true,
    );
    expect(offDiff.map((thread) => thread.rootCommentId)).toEqual([]);
  });

  it("serves a bot reviewer's threads, some open and some resolved", async () => {
    const conversation = prConversationSchema.parse(
      await readPullOperation(ProductQueryIds.READ_CONVERSATION).json(),
    );

    const botThreads = conversation.threads.filter(
      (thread) => thread.comments[0]?.author.isBot === true,
    );
    expect(botThreads.filter((thread) => thread.isResolved)).toHaveLength(2);
    expect(botThreads.filter((thread) => !thread.isResolved)).toHaveLength(2);
    expect(conversation.reviews.some((review) => review.author.isBot)).toBe(
      true,
    );
  });

  it("serves settings reads the demo viewer can open", async () => {
    const tokens = readGet(buildOperationPath(ProductQueryIds.LIST_TOKENS, {}));
    const spend = readGet(buildOperationPath(ProductQueryIds.READ_SPEND, {}));

    expect(tokensViewSchema.parse(await tokens.json()).tokens).toEqual([]);
    expect(spendViewSchema.parse(await spend.json()).startedRuns).toBe(0);
  });

  it("opens on an empty review session and serves no file ranges", async () => {
    const session = readGet(
      `${buildOperationPath(ProductQueryIds.READ_REVIEW_SESSION, {
        repoId: DEMO_PR.repoId,
        prNumber: DEMO_PR.prNumber,
      })}?${REV2_SPAN}`,
    );
    const range = readPullOperation(
      ProductQueryIds.READ_FILE_RANGE,
      `ref=${DEMO_REV2_HEAD}&path=README.md&from=1&to=10`,
    );

    const body: unknown = await session.json();
    const payload = parseReviewSessionPayload(body);
    expect(body).toMatchObject({ materialized: false });
    expect(payload.ok && payload.value.draftComments).toEqual([]);
    expect(parseApiErrorBody(await range.json())?.code).toBe(
      ApiErrorCodes.FILE_NOT_FOUND,
    );
  });

  it("answers an unknown read with not-found and a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const response = readGet("/api/nothing-here");

    expect(response.status).toBe(HttpStatuses.NOT_FOUND);
    expect(parseApiErrorBody(await response.json())?.code).toBe(
      ApiErrorCodes.NOT_FOUND,
    );
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe("answerDemoRequest writes", () => {
  it("refuses every write outside the review session as forbidden", async () => {
    const store = createDemoSessionStore();
    const submit = answerDemoRequest(
      {
        method: HttpMethods.POST,
        url: new URL(
          `${buildOperationPath(ProductActionIds.CONFIRM_REVIEW, {
            repoId: DEMO_PR.repoId,
            prNumber: DEMO_PR.prNumber,
          })}?${REV2_SPAN}`,
          ORIGIN,
        ),
      },
      store,
    );
    const generate = answerDemoRequest(
      {
        method: HttpMethods.POST,
        url: new URL(
          buildOperationPath(ProductActionIds.GENERATE_BRIEF, {}),
          ORIGIN,
        ),
      },
      store,
    );

    expect(submit.status).toBe(HttpStatuses.FORBIDDEN);
    expect(parseApiErrorBody(await submit.json())?.code).toBe(
      ApiErrorCodes.FORBIDDEN,
    );
    expect(generate.status).toBe(HttpStatuses.FORBIDDEN);
  });

  it("lets sign out succeed without a session to end", () => {
    const response = answerDemoRequest(
      { method: HttpMethods.POST, url: new URL("/api/auth/logout", ORIGIN) },
      createDemoSessionStore(),
    );

    expect(response.status).toBe(HttpStatuses.NO_CONTENT);
  });

  it("lets signing out everywhere succeed too", () => {
    const response = answerDemoRequest(
      {
        method: HttpMethods.DELETE,
        url: new URL("/api/auth/sessions", ORIGIN),
      },
      createDemoSessionStore(),
    );

    expect(response.status).toBe(HttpStatuses.OK);
  });
});
