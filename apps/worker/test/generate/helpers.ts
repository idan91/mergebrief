// Use migrated PGlite, a graphile queue stub, a stub model and github/testing's fake GitHub.
import { randomBytes } from "node:crypto";
import { expect, onTestFinished } from "vitest";
import {
  createArtifactStore,
  createConnectionStore,
  createEnvKeyProvider,
  createGenerationProjection,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  createIngestRoutines,
  createProviderModelStore,
  createTenantRepository,
  GenerationKinds,
  isConnectionId,
  isPullRequestRowId,
  isRepoId,
  isReviewerId,
  MAX_GENERATION_ATTEMPTS,
  parseScopeContext,
  parseTenantContext,
  type AppDatabase,
  type BriefRow,
  type GenerationRow,
  type GenerationTarget,
  type GrantRowId,
  type InstallationId,
  type KeyProvider,
  type PullRequestRow,
  type PullRequestRowId,
  type RepoId,
  type ReviewerId,
  type PullRequestUpsertInput,
  type ScopeContext,
  type SettingValue,
} from "persistence";
import {
  ConnectionStates,
  ProviderConnectionTypes,
  type ProviderConnectionType,
} from "types/connections";
import type { GenerationStatus } from "types/generations";
import { PrStates } from "types/pull-requests";
import {
  seedGrant,
  setTestDailyCap,
  setTestSettingValue,
  TEST_RUN_MODEL,
  TEST_SETTINGS_REVISION,
} from "persistence/testing";
import type { JobHelpers } from "graphile-worker";
import type { z } from "zod/v4";
import {
  DEFAULT_LINK_FETCH,
  GeneratorError,
  GeneratorErrorKinds,
  type GenerateRequest,
  type Generator,
} from "generators";
import {
  formatTriggerConditions,
  type TriggerConditionsBlock,
} from "generators/trigger-conditions";
import { createI18n } from "i18n";
import { RepoConfigPaths } from "repo-config";
import { createLogger, type Logger } from "logging";
import type { Mutable } from "types/utils";
import { DailyCaps, type DailyCap } from "types/instance-settings";
import { InstanceConfigKeys } from "types/instance-config";
import type { StoredTriggerConditions } from "types/trigger-conditions";
import {
  DEFAULT_DETAIL_CONCURRENCY,
  DEFAULT_HUGE_SPAN_RATIO,
  DEFAULT_REVISION_NARRATIVE_ENABLED,
  JiraTransports,
  NotionTransports,
  SINGLE_CALL_MAX_HUNKS,
  createBuiltInContextProviders,
  parseChangedRanges,
  type JiraTransport,
  type NotionTransport,
} from "brief-core";
import type {
  InstallationRepoClient,
  OperatorTokenSource,
  PullRequestFile,
  PullRequestInfo,
  PullRequestRef,
  RepoFileResult,
  RepoReader,
  RepositoryRef,
  ReviewerRepoClient,
} from "github";
import { FakeFailures, makeFakeGitHub, type FakeGitHub } from "github/testing";
import { FullRegenerations, type Effort } from "types/generator-config";
import {
  createGenerateTask,
  createRecoverGenerationTask,
  createSyncEntryTask,
  type GenerateTaskDeps,
} from "../../src/task/generate";
import { buildEntryCommentCappedBody } from "../../src/task/entry-comment";
import { createCheckConnectionTask } from "../../src/task/check-connection";
import type {
  CheckConnectionTaskDeps,
  GitHubTokenOwnerReader,
  JobAttempts,
} from "../../src/task/check-connection/types";
import type { EntryCommentLink } from "../../src/task/entry-comment/types";
import {
  RunPools,
  type GenerateTask,
  type GenerateTaskHelpers,
} from "../../src/task/generate/types";
import type {
  RunSettings,
  RunSettingsSource,
  TrackerAccess,
} from "../../src/run-settings/types";
import type { ConnectionSource } from "../../src/connections";
import type { PushPolicy, PushPolicySource } from "../../src/push-policy";
import { createSettingsTriggerConditions } from "../../src/trigger-conditions";
import { SETTINGS_READ_RETRY_DELAYS_MS } from "../../src/task/generate/logic/run-gates";
import {
  openPerTestPglite,
  registerSharedPglite,
  type SharedPglite,
} from "../shared-pglite";
import {
  createGitHubPort,
  type GitHubPort,
  type UrlBoxAuthDeps,
} from "../../src/task/github-port";

export const HEAD_1 = "a".repeat(40);
export const HEAD_2 = "b".repeat(40);
export const BASE = "c".repeat(40);
export const PUBLIC_URL = "https://brief.example";
export const FIRST_ATTEMPT = {
  attempts: 1,
  max_attempts: MAX_GENERATION_ATTEMPTS,
  run_at: new Date("2026-07-01T00:00:00Z"),
} as const;
export const SECOND_ATTEMPT = { ...FIRST_ATTEMPT, attempts: 2 } as const;
/** graphile's final attempt: no retry follows a failure here. */
export const LAST_ATTEMPT = {
  ...FIRST_ATTEMPT,
  attempts: FIRST_ATTEMPT.max_attempts,
} as const;

export const SMALL_DIFF = `diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -1,2 +1,3 @@
 line
+added
 line2
`;

/** One hunk past the single-call hunk limit, in one file. */
export const MANY_HUNKS_DIFF = `diff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n${"@@ -1 +1 @@\n-x\n+y\n".repeat(SINGLE_CALL_MAX_HUNKS + 1)}`;

/** Whole-PR churn large enough that no span reaches the huge-span ratio. */
export const LARGE_PR_FILES = [
  { path: "a.ts", additions: 100_000, deletions: 0 },
];

export const CUSTOM_RISK = "touches-billing";
export const CUSTOM_RISK_POLICY = `version: 1
attributes:
  ${CUSTOM_RISK}:
    criteria: modifies invoicing code
`;

export function makeRepoId(value: bigint): RepoId {
  if (!isRepoId(value)) {
    throw new Error("bad repo id");
  }
  return value;
}

export function makeReviewerId(value: bigint): ReviewerId {
  if (!isReviewerId(value)) {
    throw new Error("bad reviewer id");
  }
  return value;
}

export interface StubGenerator extends Generator {
  readonly calls: string[];
  /** Canned outputs by label, tests may override an entry. */
  readonly outputs: Record<string, unknown>;
  /** Every request's prompt surfaces, for injection assertions. */
  readonly requests: { label: string; system: string; user: string }[];
  failNextWith?: unknown;
}

/** A statusless connection failure as every API adapter hands it over. */
export function makeConnectionError(): GeneratorError {
  return new GeneratorError(
    GeneratorErrorKinds.PROVIDER_TRANSIENT,
    "Connection error.",
    { cause: new Error("socket hang up") },
  );
}

/** A provider's rate limit as every API adapter hands it over once its SDK's retries ran out. */
export function makeRateLimitError(): GeneratorError {
  return new GeneratorError(
    GeneratorErrorKinds.PROVIDER_TRANSIENT,
    "429 rate limited",
    { cause: Object.assign(new Error("rate limited"), { status: 429 }) },
  );
}

/** A stub whose every generation is one provider request, run as an API adapter runs its own. */
export function stubAdapter(generator: Generator): Generator {
  return {
    origin: generator.origin,
    generate(req) {
      const send = () => generator.generate(req);
      return req.runRequest ? req.runRequest(send) : send();
    },
  };
}

function makeAbortError(): Error {
  return Object.assign(new Error("Request was aborted."), {
    name: "APIUserAbortError",
  });
}

/**
 * Every call runs `onCall`, then waits for the request's abort and rejects
 * with the SDK's abort shape, as a stream cut short does.
 */
export function stubHangingGenerator(
  onCall: () => Promise<void> = async () => {},
): Generator {
  return {
    async generate<S extends z.ZodType>(
      req: GenerateRequest<S>,
    ): Promise<z.infer<S>> {
      await onCall();
      return new Promise<never>((_, reject) => {
        if (req.signal?.aborted === true) {
          reject(makeAbortError());
          return;
        }
        req.signal?.addEventListener("abort", () => reject(makeAbortError()));
      });
    },
    origin: (effort: Effort) => ({
      provider: "stub",
      model: "stub-model",
      effort,
    }),
  };
}

function makeStubIntentCheck() {
  return {
    ticketUrls: [],
    ticketTitles: [],
    specificity: "none",
    scopeNote: "",
    items: [],
    alignment: { read: "", goal: "", response: "" },
  };
}

function makeStubChangeGroup() {
  return {
    id: "g1",
    title: "stub group",
    summary: "stub group summary",
    dominantCategory: "bugfix",
    secondaryCategories: [],
    uncertain: false,
    uncertainBetween: [],
  };
}

const GROUPING_LABEL = "grouping";
/**
 * The call a one-call brief is followed by. A stub with no `product-diff`
 * output answers it "no Product change" without recording it, so a test
 * about the brief's own calls counts only those.
 */
const PRODUCT_DIFF_LABEL = "product-diff";
const NO_PRODUCT_CHANGE_ANSWER = { changes: [], hasMore: false };
const DETAIL_LABEL_PREFIX = "detail:";
const PR_DIFF_OPEN = "<pr_diff>\n";
const PR_DIFF_CLOSE = "\n</pr_diff>";
const DIFF_FILE_HEADER = "diff --git ";
const OUTLINE_FILE_TITLE = /^### (f\d+) /;
const DETAIL_HUNK_MARKER = /^\[hunk \S+ -> (\S+)\]$/;

/** One detail-call hunk as a standalone patch: its file's diff header, then the hunk. */
interface MarkedHunk {
  groupId: string;
  lines: string[];
}

/** Dispatches canned, schema-minimal outputs by label. */
export function stubGenerator(): StubGenerator {
  const calls: string[] = [];
  const requests: { label: string; system: string; user: string }[] = [];
  const outputs: Record<string, unknown> = {
    brief: {
      summary: "stub brief",
      intentCheck: makeStubIntentCheck(),
      changeGroups: [makeStubChangeGroup()],
      chunks: [
        {
          id: "c1",
          changeGroupId: "g1",
          file: "a.ts",
          concern: "implementation",
          role: "core",
          loc: { added: 1, deleted: 0 },
          addedRanges: [{ start: 2, end: 2 }],
          removedRanges: [],
          riskSurface: [],
        },
      ],
      concernView: [{ concern: "implementation", added: 1, deleted: 0 }],
    },
    delta: {
      summary: "stub delta",
      commentsAddressed: "",
      changedGroups: [],
      chunks: [],
      wholePrImpact: "",
    },
    "revision narrative": { overview: "stub narrative", chunks: [] },
  };
  const generator: StubGenerator = {
    calls,
    outputs,
    requests,
    async generate<S extends z.ZodType>(
      req: GenerateRequest<S>,
    ): Promise<z.infer<S>> {
      const isUnscriptedProductDiff =
        req.label === PRODUCT_DIFF_LABEL &&
        outputs[PRODUCT_DIFF_LABEL] === undefined;
      if (isUnscriptedProductDiff) {
        return req.schema.parse(NO_PRODUCT_CHANGE_ANSWER);
      }
      if (generator.failNextWith !== undefined) {
        const failure = generator.failNextWith;
        generator.failNextWith = undefined;
        throw failure;
      }
      calls.push(req.label);
      requests.push({ label: req.label, system: req.system, user: req.user });
      const output = outputs[req.label];
      if (output === undefined) {
        throw new Error(`no stub output for ${req.label}`);
      }
      // Parsing through the request's own schema types the return without a
      // cast AND asserts the canned output is schema-valid.
      return req.schema.parse(output);
    },
    origin(effort: Effort) {
      return { provider: "stub", model: "stub-model", effort };
    },
  };
  return generator;
}

/** `inner`, except `beforeCall` runs first on each call labelled `label`; a throw there fails the call. */
export function interceptGeneratorCall(
  label: string,
  beforeCall: () => void | Promise<void>,
  inner: Generator = stubGenerator(),
): Generator {
  return {
    async generate<S extends z.ZodType>(
      req: GenerateRequest<S>,
    ): Promise<z.infer<S>> {
      if (req.label === label) {
        await beforeCall();
      }
      return inner.generate(req);
    },
    origin: (effort: Effort) => inner.origin(effort),
  };
}

export function stubGeneratorFailingOn(
  label: string,
  error: unknown,
  inner?: Generator,
): Generator {
  return interceptGeneratorCall(
    label,
    () => {
      throw error;
    },
    inner,
  );
}

function sliceDiffBlock(user: string): string {
  const start = user.lastIndexOf(PR_DIFF_OPEN) + PR_DIFF_OPEN.length;
  return user.slice(start, user.indexOf(PR_DIFF_CLOSE, start));
}

/** Every file of the outline in one group, each assigned whole. */
function answerGrouping(user: string): unknown {
  const fileIds = sliceDiffBlock(user)
    .split("\n")
    .flatMap((line) => {
      const [, fileId] = OUTLINE_FILE_TITLE.exec(line) ?? [];
      return fileId === undefined ? [] : [fileId];
    });

  const group = makeStubChangeGroup();

  return {
    summary: "stub grouping",
    changeGroups: [group],
    readingOrder: [{ groupId: group.id, why: "the one group" }],
    intentCheck: makeStubIntentCheck(),
    hunkMap: [{ groupId: group.id, hunks: fileIds }],
  };
}

/** Splits a detail batch's diff into one patch per hunk marker, keyed by the marker's group. */
function listMarkedHunks(user: string): MarkedHunk[] {
  const hunks: MarkedHunk[] = [];
  let fileHeader: string[] = [];
  let current: MarkedHunk | undefined;
  for (const line of sliceDiffBlock(user).split("\n")) {
    if (line.startsWith(DIFF_FILE_HEADER)) {
      current = undefined;
      fileHeader = [line];
      continue;
    }
    const [, groupId] = DETAIL_HUNK_MARKER.exec(line) ?? [];
    if (groupId !== undefined) {
      current = { groupId, lines: [...fileHeader] };
      hunks.push(current);
      continue;
    }
    if (current === undefined) {
      fileHeader.push(line);
    } else {
      current.lines.push(line);
    }
  }

  return hunks;
}

/** One chunk per hunk marker, in its marker's group. */
function answerDetail(user: string): unknown {
  const files = listMarkedHunks(user).flatMap((hunk) => {
    const patch = hunk.lines.join("\n");
    return parseChangedRanges(patch).map((file) => ({
      groupId: hunk.groupId,
      file,
    }));
  });

  return {
    chunks: files.map(({ groupId, file }, index) => ({
      id: `c${index + 1}`,
      changeGroupId: groupId,
      file: file.file,
      concern: "implementation",
      role: "core",
      addedRanges: file.addedRanges,
      removedRanges: file.removedRanges,
      riskSurface: [],
    })),
  };
}

function answerMultiCall(label: string, user: string): unknown {
  if (label === GROUPING_LABEL) {
    return answerGrouping(user);
  }
  if (label.startsWith(DETAIL_LABEL_PREFIX)) {
    return answerDetail(user);
  }
  return undefined;
}

/**
 * `stubGenerator` that also answers a multi-call run's grouping and detail
 * calls, and cuts every call whose label `cutLabels` names, as a model
 * reaching its output cap does. A cut call is recorded in `calls`.
 */
export function stubMultiCallGenerator(
  cutLabels: readonly string[] = [],
): StubGenerator {
  const single = stubGenerator();
  const generator: StubGenerator = {
    calls: single.calls,
    outputs: single.outputs,
    requests: single.requests,
    async generate<S extends z.ZodType>(
      req: GenerateRequest<S>,
    ): Promise<z.infer<S>> {
      if (generator.failNextWith !== undefined) {
        single.failNextWith = generator.failNextWith;
        generator.failNextWith = undefined;
        return single.generate(req);
      }
      if (cutLabels.includes(req.label)) {
        single.calls.push(req.label);
        throw new GeneratorError(
          GeneratorErrorKinds.OUTPUT_CUT,
          `${req.label} reached its output token cap before it finished`,
        );
      }
      const answer = answerMultiCall(req.label, req.user);
      if (answer === undefined) {
        return single.generate(req);
      }
      single.calls.push(req.label);
      single.requests.push({
        label: req.label,
        system: req.system,
        user: req.user,
      });
      return req.schema.parse(answer);
    },
    origin: (effort: Effort) => single.origin(effort),
  };
  return generator;
}

/** A 90-hunk PR over three files: two detail batches on the multi-call path. */
export const MULTI_CALL_PATHS = ["src/a.ts", "src/b.ts", "src/c.ts"];
const MULTI_CALL_HUNKS_PER_FILE = 30;

function makeHunkedFileDiff(path: string, hunks: number): string {
  const lines = Array.from({ length: hunks }, (_, index) => [
    `@@ -${index * 10 + 1},1 +${index * 10 + 1},1 @@`,
    "-old",
    "+new",
  ]).flat();
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    ...lines,
    "",
  ].join("\n");
}

export const MULTI_CALL_DIFF = MULTI_CALL_PATHS.map((path) =>
  makeHunkedFileDiff(path, MULTI_CALL_HUNKS_PER_FILE),
).join("");

export const MULTI_CALL_FILES: readonly PullRequestFile[] =
  MULTI_CALL_PATHS.map((path) => ({
    path,
    additions: MULTI_CALL_HUNKS_PER_FILE,
    deletions: MULTI_CALL_HUNKS_PER_FILE,
  }));

/** PR #7 at `headSha` over `MULTI_CALL_DIFF`, or one 30-hunk file per path given. */
export function makeMultiCallGitHub(
  headSha: string,
  paths: readonly string[] = MULTI_CALL_PATHS,
): FakeGitHub {
  const diff = paths
    .map((path) => makeHunkedFileDiff(path, MULTI_CALL_HUNKS_PER_FILE))
    .join("");
  const files = paths.map((path) => ({
    path,
    additions: MULTI_CALL_HUNKS_PER_FILE,
    deletions: MULTI_CALL_HUNKS_PER_FILE,
  }));
  return makeGitHub(headSha, files, diff);
}

function makeStubGroup(id: string) {
  return {
    id,
    title: `Group ${id}`,
    summary: `What ${id} does.`,
    dominantCategory: "logic-refactor",
    secondaryCategories: [],
    uncertain: false,
    uncertainBetween: [],
  };
}

/** One group per file, read g2 first: g2 and g1 fill batch 1, g3 is batch 2. */
export const MULTI_CALL_GROUPING = {
  summary: "Refactors three modules.",
  changeGroups: [makeStubGroup("g1"), makeStubGroup("g2"), makeStubGroup("g3")],
  hunkMap: [
    { groupId: "g1", hunks: ["f1"] },
    { groupId: "g2", hunks: ["f2"] },
    { groupId: "g3", hunks: ["f3"] },
  ],
  readingOrder: [
    { groupId: "g2", why: "the main change" },
    { groupId: "g1", why: "builds on it" },
    { groupId: "g3", why: "side change" },
  ],
  intentCheck: {
    ticketUrls: [],
    ticketTitles: [],
    specificity: "none",
    scopeNote: "",
    items: [],
    alignment: { read: "", goal: "", response: "" },
  },
};

/**
 * One group per file of a `makeMultiCallGitHub` diff over `count` paths,
 * read in file order: two 30-hunk groups fill a detail batch.
 */
export function makeInOrderGrouping(count: number): typeof MULTI_CALL_GROUPING {
  const ids = Array.from({ length: count }, (_, index) => `g${index + 1}`);
  return {
    ...MULTI_CALL_GROUPING,
    changeGroups: ids.map(makeStubGroup),
    hunkMap: ids.map((groupId, index) => ({
      groupId,
      hunks: [`f${index + 1}`],
    })),
    readingOrder: ids.map((groupId) => ({ groupId, why: "in file order" })),
  };
}

export interface ThreeGroupStubGenerator extends Generator {
  /** Every request's label, in call order. */
  readonly calls: string[];
  /** Throws `error` from the label's next call, once. */
  failOn(label: string, error: unknown): void;
  /** Runs before each call answers; a test interleaves a push or a shutdown here. */
  onCall?: (label: string) => Promise<void>;
}

/**
 * Answers the grouping call with `grouping`, each detail call
 * with one chunk per hunk in its batch, and every other label as
 * `stubGenerator` does. A call whose signal is already aborted rejects as
 * a stream cut short does.
 */
export function stubThreeGroupGenerator(
  grouping: typeof MULTI_CALL_GROUPING = MULTI_CALL_GROUPING,
): ThreeGroupStubGenerator {
  const base = stubGenerator();
  const calls: string[] = [];
  const failures = new Map<string, unknown>();
  const generator: ThreeGroupStubGenerator = {
    calls,
    failOn(label, error) {
      failures.set(label, error);
    },
    async generate<S extends z.ZodType>(
      req: GenerateRequest<S>,
    ): Promise<z.infer<S>> {
      calls.push(req.label);
      await generator.onCall?.(req.label);
      if (req.signal?.aborted === true) {
        throw makeAbortError();
      }
      if (failures.has(req.label)) {
        const failure = failures.get(req.label);
        failures.delete(req.label);
        throw failure;
      }
      if (req.label === "grouping") {
        return req.schema.parse(grouping);
      }
      if (req.label.startsWith("detail:")) {
        return req.schema.parse(answerDetail(req.user));
      }
      return base.generate(req);
    },
    origin: (effort: Effort) => base.origin(effort),
  };
  return generator;
}

export const REPO: RepositoryRef = { owner: "acme", repo: "widget" };
export const PR_REF: PullRequestRef = { ...REPO, prNumber: 7 };
export const VIEWER_TOKEN = "ghu_viewer";
const VIEWER_ID = 100n;

const KEY_REF = "SESSION_KEY_TEST";
export const TEST_KEY_PROVIDER = createEnvKeyProvider({
  [KEY_REF]: randomBytes(32).toString("base64"),
});

const FIXTURE_COMMITS = [BASE, HEAD_1, HEAD_2];

export function makePullRequestInfo(headSha: string): PullRequestInfo {
  return {
    repoId: makeRepoId(7n),
    repoFullName: "acme/widget",
    repoPrivate: false,
    headSha,
    headRef: "feature/stub",
    baseRef: "main",
    baseSha: BASE,
    state: "open",
    draft: false,
    merged: false,
    title: "stub PR",
    body: "",
    htmlUrl: "https://github.com/acme/widget/pull/7",
    commitCount: 3,
    changedFiles: 1,
    additions: 8,
    deletions: 2,
    labels: [],
    pendingReviewRequests: 0,
    authorLogin: "octocat",
    authorIsBot: false,
    closedAt: null,
    updatedAt: new Date("2026-09-20T10:00:00Z"),
    createdAt: new Date("2026-09-01T08:00:00Z"),
    headRepo: { owner: "acme", repo: "widget" },
    baseRepo: { owner: "acme", repo: "widget" },
  };
}

export function arrangeCompare(
  github: FakeGitHub,
  span: { readonly base: string; readonly head: string },
  diff = SMALL_DIFF,
): void {
  github.addCompare(REPO, span, { diff });
}

/** The PR's own diff at `head`: `SMALL_DIFF` with a line naming the head, so each head's change differs. */
export function makeHeadPrDiff(head: string): string {
  return SMALL_DIFF.replace("+added", `+added at ${head.slice(0, 1)}`);
}

/**
 * The PR at HEAD_2 changes `newPrDiff`'s files, so GitHub's file count
 * matches the diff the span read checks against it.
 */
export function arrangeNewHeadPrDiff(
  github: FakeGitHub,
  newPrDiff: string,
  newBase = BASE,
): void {
  arrangeCompare(github, { base: newBase, head: HEAD_2 }, newPrDiff);
  const changedFiles = newPrDiff
    .split("\n")
    .filter((line) => line.startsWith("diff --git ")).length;
  github.updatePullRequest(PR_REF, { changedFiles });
}

/** A commit no head descends from: the merge base a rewritten history leaves behind. */
export const FORK_POINT = "f".repeat(40);

/**
 * A push that rewrote history: `prevHead` is no ancestor of HEAD_2, so the
 * revision span is built from both heads' PR diffs, never the fast path.
 * `betweenHeadsDiff` is what the three-dot compare anchoring reads serves;
 * left out, that read answers not found as an unarranged compare does.
 */
export function arrangeForcePush(
  github: FakeGitHub,
  prevHead = HEAD_1,
  betweenHeadsDiff?: string,
): void {
  const compare: { mergeBase: string; diff?: string } = {
    mergeBase: FORK_POINT,
  };
  if (betweenHeadsDiff !== undefined) {
    compare.diff = betweenHeadsDiff;
  }
  github.addCompare(REPO, { base: prevHead, head: HEAD_2 }, compare);
}

/**
 * The second head's PR diff holds the first head's plus `spanDiff`, so the
 * revision span from HEAD_1 to HEAD_2 is `spanDiff`'s files; the three-dot
 * compare anchoring still reads serves `spanDiff` as well.
 */
export function arrangeRevisionSpan(
  github: FakeGitHub,
  spanDiff: string,
): void {
  arrangeNewHeadPrDiff(github, `${makeHeadPrDiff(HEAD_1)}${spanDiff}`);
  arrangeCompare(github, { base: HEAD_1, head: HEAD_2 }, spanDiff);
}

/**
 * PR #7 at `headSha`. Against BASE each head serves its own PR diff
 * (`makeHeadPrDiff`); every other span between the fixture commits diffs as
 * `SMALL_DIFF`.
 */
export function makeGitHub(
  headSha: string,
  files: readonly PullRequestFile[] = [
    { path: "a.ts", additions: 8, deletions: 2 },
  ],
  diff = SMALL_DIFF,
): FakeGitHub {
  const github = makeFakeGitHub();
  github.addPullRequest(PR_REF, {
    info: makePullRequestInfo(headSha),
    files,
    diff,
  });
  for (const base of FIXTURE_COMMITS) {
    for (const head of FIXTURE_COMMITS) {
      if (base === BASE && head !== BASE) {
        arrangeCompare(github, { base, head }, makeHeadPrDiff(head));
      } else if (base !== head) {
        arrangeCompare(github, { base, head });
      }
    }
  }
  return github;
}

/** GitHub refuses the PR's diff for good: the PR diff and its compare fallback both 406. */
export function refuseDiffs(github: FakeGitHub): void {
  github.failOn("fetchDiff", FakeFailures.NOT_ACCEPTABLE);
  github.failOn("fetchCheckedCompareDiff", FakeFailures.NOT_ACCEPTABLE);
}

/** The task's port over the fake, with the url-box path over this harness's grants. */
export function openTestPort(
  github: FakeGitHub,
  operatorToken?: OperatorTokenSource,
): GitHubPort {
  const urlBox: Mutable<UrlBoxAuthDeps> = {
    handle: harness.handle,
    keyProvider: TEST_KEY_PROVIDER,
  };
  if (operatorToken !== undefined) {
    urlBox.operatorToken = operatorToken;
  }
  return createGitHubPort(github, urlBox);
}

/**
 * A stored grant sealing `token` under the test key; `keyRef` is the name
 * recorded on the row, so a ref the test provider lacks leaves it unreadable.
 */
export async function seedViewerGrant(
  token = VIEWER_TOKEN,
  keyRef = KEY_REF,
): Promise<GrantRowId> {
  const sealingProvider: KeyProvider = {
    resolveKey: () => TEST_KEY_PROVIDER.resolveKey(KEY_REF),
  };
  const grant = await seedGrant(harness.handle, {
    userId: makeReviewerId(VIEWER_ID),
    accessToken: token,
    refreshToken: "refresh",
    keyProvider: sealingProvider,
    keyRef,
    refreshExpiresAt: new Date(Date.now() + 3_600_000),
  });
  return grant.id;
}

/** Wraps each repo client the task binds as the installation: an interleaving the fake cannot arrange. */
export function interceptInstallationRepo(
  github: FakeGitHub,
  wrap: (
    client: InstallationRepoClient,
    repo: RepositoryRef,
    installationId: InstallationId,
  ) => InstallationRepoClient,
): void {
  const bind = github.bindInstallationGitHub.bind(github);
  github.bindInstallationGitHub = (installationId) => {
    const bound = bind(installationId);
    return {
      ...bound,
      forRepo: (repo) => wrap(bound.forRepo(repo), repo, installationId),
    };
  };
}

export interface ReadCount {
  count: number;
}

/** The first `settings.yaml` read answers as `failing` does; later reads as `github`. */
export function failFirstSettingsRead(
  github: FakeGitHub,
  failing: FakeGitHub,
): ReadCount {
  const reads: ReadCount = { count: 0 };
  interceptInstallationRepo(github, (client, repo, installationId) => {
    const failingClient = failing
      .bindInstallationGitHub(installationId)
      .forRepo(repo);
    return {
      ...client,
      fetchRepoFile(input) {
        if (input.path !== RepoConfigPaths.SETTINGS) {
          return client.fetchRepoFile(input);
        }
        reads.count += 1;
        if (reads.count === 1) {
          return failingClient.fetchRepoFile(input);
        }
        return client.fetchRepoFile(input);
      },
    };
  });
  return reads;
}

/** As `interceptInstallationRepo`, for the viewer's binding on a url-box job. */
export function interceptReviewerRepo(
  github: FakeGitHub,
  wrap: (client: ReviewerRepoClient) => ReviewerRepoClient,
): void {
  const bind = github.bindReviewerGitHub.bind(github);
  github.bindReviewerGitHub = (credential, options) => {
    const bound = bind(credential, options);
    return { ...bound, forRepo: (repo) => wrap(bound.forRepo(repo)) };
  };
}

function wrapFirstHeadRead<Client extends RepoReader>(
  client: Client,
  onRead: () => void,
): Client {
  return {
    ...client,
    async fetchPullRequest(prNumber: number) {
      const read = await client.fetchPullRequest(prNumber);
      onRead();
      return read;
    },
  };
}

/** The first head read sees the arranged head; every later one sees `nextHead`. */
export function pushHeadAfterFirstRead(
  github: FakeGitHub,
  nextHead: string,
): void {
  let reads = 0;
  function onRead(): void {
    reads += 1;
    if (reads === 1) {
      github.updatePullRequest(PR_REF, { headSha: nextHead });
    }
  }
  interceptInstallationRepo(github, (client) =>
    wrapFirstHeadRead(client, onRead),
  );
  interceptReviewerRepo(github, (client) => wrapFirstHeadRead(client, onRead));
}

/** A newer head's Entry comment another run stored. */
export const NEWER_COMMENT_ID = 9_001n;
export const NEWER_BODY = "A newer head's Entry comment";

/** The first head read answers; GitHub fails every later one. */
export function failHeadReadsAfterFirst(github: FakeGitHub): void {
  let reads = 0;
  function onRead(): void {
    reads += 1;
    if (reads === 1) {
      github.failOn("fetchPullRequest", FakeFailures.SERVER_ERROR);
    }
  }
  interceptInstallationRepo(github, (client) =>
    wrapFirstHeadRead(client, onRead),
  );
}

const COMMENT_VERBS: Readonly<Record<string, string>> = {
  deleteComment: "delete",
  editComment: "edit",
  fetchComment: "fetch",
};

/** The bodies of the comments live on the fake's PR #7 repository. */
export function readLiveBodies(github: FakeGitHub): string[] {
  return [...github.readComments(REPO).values()];
}

/** The Entry comment calls in order: `post`, `delete:<id>`, `edit:<id>`, `fetch:<id>`. */
export function listCommentCalls(github: FakeGitHub): string[] {
  const calls = github.calls.filter(
    (call) =>
      call.operation === "postEntryComment" ||
      COMMENT_VERBS[call.operation] !== undefined,
  );
  return calls.map((call) => {
    if (call.operation === "postEntryComment") {
      return "post";
    }
    const { commentId } = call.input as { commentId: bigint };
    return `${COMMENT_VERBS[call.operation]}:${commentId}`;
  });
}

/** Every `pull_request` query fails while `run` runs, as a dead pooled connection would; other tables still answer. */
export async function runWithPullRequestsOffline<Value>(
  run: () => Promise<Value>,
): Promise<Value> {
  await harness.raw("alter table pull_request rename to pull_request_offline");
  try {
    return await run();
  } finally {
    await harness.raw(
      "alter table pull_request_offline rename to pull_request",
    );
  }
}

/** Runs `hook` after each accepted Entry post, before the post returns. */
export function runAfterEachPost(
  github: FakeGitHub,
  hook: () => Promise<void>,
): void {
  interceptInstallationRepo(github, (client) => ({
    ...client,
    async postEntryComment(input) {
      const posted = await client.postEntryComment(input);
      if (posted.ok) {
        await hook();
      }
      return posted;
    },
  }));
}

/** Another slot's Entry post landing inside this run's round trip: its comment, swapped onto the row. */
export async function storeAnotherRunsEntry(
  github: FakeGitHub,
  pullRequestId: PullRequestRowId,
  comment: { readonly id: bigint; readonly body: string },
): Promise<void> {
  github.addComment(REPO, comment.id, comment.body);
  const { pullRequests } = createTenantRepository(harness.handle, ctx);
  const row = await pullRequests.getById(pullRequestId);
  await pullRequests.swapEntryComment(pullRequestId, {
    seen: row?.entryCommentId ?? null,
    next: comment.id,
  });
}

/** The id an Entry body seeded by `trackEntryBody` takes. */
export const SEEDED_ENTRY_ID = 9_101n;

/** The thread holds only `body`, tracked on the row as its Entry comment. */
export async function trackEntryBody(
  github: FakeGitHub,
  pullRequestId: PullRequestRowId,
  body: string,
): Promise<void> {
  for (const commentId of github.readComments(REPO).keys()) {
    github.removeComment(REPO, commentId);
  }
  await storeAnotherRunsEntry(github, pullRequestId, {
    id: SEEDED_ENTRY_ID,
    body,
  });
}

/** HEAD_1's capped Entry, whose reset time is a part no rebuilt body matches. */
export async function trackCappedEntry(
  github: FakeGitHub,
  pullRequestId: PullRequestRowId,
): Promise<void> {
  const body = buildEntryCommentCappedBody(createI18n().t, {
    ...ENTRY_PR_VIEW,
    headSha: HEAD_1,
    resetsAt: new Date(),
  });
  await trackEntryBody(github, pullRequestId, body);
}

/** Entry comment calls GitHub accepted, with the ids it answered: `post:<id>`, `delete:<id>`, `fetch:<id>`. */
export function recordCommentCalls(github: FakeGitHub): string[] {
  const calls: string[] = [];
  interceptInstallationRepo(github, (client) => ({
    ...client,
    async postEntryComment(input) {
      const posted = await client.postEntryComment(input);
      if (posted.ok) {
        calls.push(`post:${posted.value.commentId}`);
      }
      return posted;
    },
    async deleteComment(commentId) {
      const deleted = await client.deleteComment(commentId);
      if (deleted.ok) {
        calls.push(`delete:${commentId}`);
      }
      return deleted;
    },
    async fetchComment(commentId) {
      const fetched = await client.fetchComment(commentId);
      if (fetched.ok) {
        calls.push(`fetch:${commentId}`);
      }
      return fetched;
    },
  }));
  return calls;
}

export function listRepoFilePaths(github: FakeGitHub): string[] {
  const calls = github.listCalls("fetchRepoFile");
  return calls.map((call) => (call.input as { path: string }).path);
}

export function buildRepoFile(
  content: string,
  blobSha: string,
): RepoFileResult {
  return {
    kind: "file",
    content,
    blobSha,
    size: Buffer.byteLength(content, "utf8"),
  };
}

/** A pnpm lockfile holding each package key under its resolution. */
export function makePnpmLockfileOf(packages: Record<string, string>): string {
  const keys = Object.keys(packages);
  return [
    "lockfileVersion: '9.0'",
    "packages:",
    ...keys.map((key) => `  ${key}:\n    resolution: ${packages[key]}`),
    "snapshots:",
    ...keys.map((key) => `  ${key}: {}`),
    "",
  ].join("\n");
}

export function addSettings(
  github: FakeGitHub,
  content: string,
  ref?: string,
): void {
  const file = buildRepoFile(content, "sha-settings");
  if (ref === undefined) {
    github.addRepoFile(REPO, { path: RepoConfigPaths.SETTINGS }, file);
    return;
  }
  github.addRepoFile(REPO, { path: RepoConfigPaths.SETTINGS, ref }, file);
}

export interface CapturedLogger {
  logger: Logger;
  readLines: () => Array<Record<string, unknown>>;
}

export function captureLogger(
  env: Record<string, string> = {},
): CapturedLogger {
  const written: string[] = [];
  const logger = createLogger({
    env,
    destination: { write: (line: string) => void written.push(line) },
  });
  function readLines(): Array<Record<string, unknown>> {
    return written.map((line) => {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== "object" || parsed === null) {
        throw new Error(`expected NDJSON object: ${line}`);
      }
      return { ...parsed };
    });
  }
  return { logger, readLines };
}

export let harness: SharedPglite;
export const ctx = parseTenantContext({ installationId: 42 });

const RUN_WINDOW_MS = 60_000;

/** The instance's spend units started within a minute of now, as the daily cap sums them. */
export async function countStartedRuns(): Promise<number> {
  const now = Date.now();
  return createGenerationProjection(harness.handle, ctx).countStartedRuns({
    from: new Date(now - RUN_WINDOW_MS),
    to: new Date(now + RUN_WINDOW_MS),
  });
}

/**
 * One migrated PGlite `harness` for the calling file, reset to its migrated
 * state before each test.
 */
export function setUpHarness(): void {
  harness = registerSharedPglite();
}

/**
 * Points `harness` at an instance of the running test's own until it ends.
 * Call it first in a test that alters the schema, which the shared reset
 * could not undo.
 */
export async function openPerTestHarness(): Promise<void> {
  const shared = harness;
  harness = await openPerTestPglite();
  onTestFinished(() => {
    harness = shared;
  });
}

export interface TriggeredJob {
  pr: PullRequestRow;
  payload: unknown;
}

export interface TriggerOptions {
  /** The webhook's author gate: the PR author is not a trusted author. */
  readonly requiresTriggerApproval?: boolean;
  /** A push carries this; a trigger without it can't move the PR to a head it left. */
  readonly githubUpdatedAt?: Date;
  readonly prNumber?: number;
  readonly debounceSeconds?: number;
  readonly openingDebounceSeconds?: number;
}

/** Enqueue via the REAL ingest boundary and return {pr row, job payload}. */
export async function trigger(
  headSha: string,
  {
    githubUpdatedAt,
    prNumber = PR_REF.prNumber,
    ...options
  }: TriggerOptions = {},
): Promise<TriggeredJob> {
  const pullRequest: Mutable<PullRequestUpsertInput> = {
    repoId: makeRepoId(7n),
    prNumber,
    repoSlug: "acme/widget",
    state: PrStates.OPEN,
  };
  if (githubUpdatedAt !== undefined) {
    pullRequest.githubUpdatedAt = githubUpdatedAt;
  }
  const outcome = await createIngestRoutines(
    harness.handle,
    ctx,
  ).triggerGeneration({
    pullRequest,
    headSha,
    debounceSeconds: 0,
    ...options,
  });
  const jobs = await harness.raw(
    "select payload from graphile_worker.jobs where task_identifier = 'generate'",
  );
  const payload = jobs.at(-1)?.["payload"];
  return { pr: outcome.pullRequest, payload };
}

export async function readQueuedPayloads(): Promise<unknown[]> {
  const jobs = await harness.raw(
    "select payload from graphile_worker.jobs where task_identifier = 'generate' and locked_at is null",
  );
  return jobs.map((job) => job["payload"]);
}

export function makeTarget(
  pr: PullRequestRow,
  headSha: string,
): GenerationTarget {
  if (!isPullRequestRowId(pr.id)) {
    throw new Error("bad pr id");
  }
  return {
    pullRequestId: pr.id,
    kind: GenerationKinds.BRIEF,
    headSha,
    baselineSha: null,
  };
}

interface UrlBoxJobPayload {
  readonly owner_user_id: string;
  readonly grant_id: string;
  readonly pull_request_id: string;
  readonly head_sha: string;
}

export interface UrlBoxJob {
  readonly ownerCtx: ScopeContext;
  readonly pr: PullRequestRow;
  readonly payload: UrlBoxJobPayload;
}

/** A url-box PR with its pending row, and the job payload the enqueue door writes. */
export async function seedUrlBoxJob(): Promise<UrlBoxJob> {
  const ownerCtx = parseScopeContext({ ownerUserId: 555 });
  const grantId = await seedViewerGrant();
  const pr = await createTenantRepository(
    harness.handle,
    ownerCtx,
  ).pullRequests.upsert({
    repoId: makeRepoId(7n),
    prNumber: 7,
    repoSlug: "acme/widget",
    state: PrStates.OPEN,
  });
  await createGenerationProjection(harness.handle, ownerCtx).upsertPending(
    makeTarget(pr, HEAD_1),
  );
  const payload = {
    owner_user_id: "555",
    grant_id: String(grantId),
    pull_request_id: String(pr.id),
    head_sha: HEAD_1,
  };
  return { ownerCtx, pr, payload };
}

/** A reviewer's checkpoint, so a run over the head owes that reviewer a delta. */
export async function submitCheckpoint(
  pullRequestId: PullRequestRowId,
  lastSubmittedSha: string,
): Promise<void> {
  const repository = createTenantRepository(harness.handle, ctx);
  await repository.checkpoints.upsertOnSubmit({
    pullRequestId,
    reviewerId: makeReviewerId(100n),
    lastSubmittedSha,
    submittedAt: new Date(),
  });
}

export async function readRow(
  pr: PullRequestRow,
  headSha: string,
  scope: ScopeContext = ctx,
): Promise<GenerationRow | undefined> {
  const projection = createGenerationProjection(harness.handle, scope);
  return projection.get(makeTarget(pr, headSha));
}

/** The status the head's row holds now, or none when it has no row. */
export async function readRowStatus(
  pr: PullRequestRow,
  headSha: string,
): Promise<GenerationStatus | undefined> {
  const row = await readRow(pr, headSha);
  return row?.status;
}

/** The head's stored brief against `BASE`. */
export async function readBriefRow(
  pr: PullRequestRow,
  headSha: string,
  scope: ScopeContext = ctx,
): Promise<BriefRow | undefined> {
  const store = createArtifactStore(harness.handle, scope);
  return store.briefs.get(pr.id, BASE, headSha);
}

/** The `rev` the PR's first brief takes. */
export const FIRST_BRIEF_INDEX = 1;

/** The seeded PR #7's view in the Entry links a run builds. */
export const ENTRY_PR_VIEW = {
  publicBaseUrl: PUBLIC_URL,
  repoId: makeRepoId(7n),
  prNumber: 7,
} as const;

/** The Entry link a run builds for `headSha` on PR #7. */
export function makeEntryLink(
  headSha: string,
  headIndex = FIRST_BRIEF_INDEX,
): EntryCommentLink {
  return { ...ENTRY_PR_VIEW, headIndex, headSha };
}

/** The generator values a test varies; each is one field of every reading the task's stub source hands out. */
export type RunSettingsOverrides = Partial<Omit<RunSettings, "revision">>;

/** A source whose readings a test swaps; a run that already read keeps its own. */
export interface StubRunSettingsSource extends RunSettingsSource {
  /** A stub always holds a reading. */
  current(): RunSettings;
  /** Replaces the named fields of every later reading. */
  set(next: Partial<RunSettings>): void;
}

/** A stub source's first reading: a field left absent takes its default. */
export type StubRunSettings = {
  readonly [Field in keyof RunSettings]?: RunSettings[Field] | undefined;
};

/** A reading with no tracker Connection live: no Notion or Jira read builds. */
const NO_TRACKER_ACCESS: TrackerAccess = {
  contextSources: [],
  credentials: {},
};

function shapeStubRunSettings(initial: StubRunSettings): RunSettings {
  const settings: Mutable<RunSettings> = {
    revision: initial.revision ?? TEST_SETTINGS_REVISION,
    generator: initial.generator ?? stubGenerator(),
    fullRegeneration: initial.fullRegeneration ?? FullRegenerations.NEVER,
    revisionNarrative: initial.revisionNarrative ?? {
      enabled: DEFAULT_REVISION_NARRATIVE_ENABLED,
    },
    defaultRatio: initial.hugeSpanRatio === undefined,
    hugeSpanRatio: initial.hugeSpanRatio ?? DEFAULT_HUGE_SPAN_RATIO,
    detailConcurrency: initial.detailConcurrency ?? DEFAULT_DETAIL_CONCURRENCY,
    forceMultiCall: initial.forceMultiCall ?? false,
    runModel: initial.runModel ?? TEST_RUN_MODEL,
    linkFetch: initial.linkFetch ?? DEFAULT_LINK_FETCH,
    trackerAccess: initial.trackerAccess ?? NO_TRACKER_ACCESS,
    trackers: initial.trackers ?? [],
  };
  if (initial.effort !== undefined) {
    settings.effort = initial.effort;
  }
  return settings;
}

const STUB_CONNECTION_IDS: Readonly<Record<ProviderConnectionType, string>> = {
  [ProviderConnectionTypes.ANTHROPIC]: "00000000-0000-4000-8000-00000000000a",
  [ProviderConnectionTypes.OPENAI]: "00000000-0000-4000-8000-00000000000b",
  [ProviderConnectionTypes.OPENROUTER]: "00000000-0000-4000-8000-00000000000c",
};

export interface KeyedTrackerTransports {
  readonly notion: NotionTransport;
  readonly jira: JiraTransport;
}

/** The real tracker transports, for a check of a provider's key that never calls them. */
export function makeTrackerTransports(): KeyedTrackerTransports {
  return {
    notion: NotionTransports.HTTP.create(),
    jira: JiraTransports.HTTP.create(),
  };
}

/** A GitHub token check for a suite that checks no URL fallback token: any call fails the test. */
export function stubNoGitHubCheck(): GitHubTokenOwnerReader {
  return {
    readTokenOwner: () =>
      Promise.reject(new Error("this suite checks no GitHub token")),
  };
}

export interface ConnectionCheck {
  /** Runs the task for one row id, as graphile hands it a job. */
  readonly run: (id: string, attempts?: JobAttempts) => Promise<void>;
  readonly readLogLines: () => Array<Record<string, unknown>>;
}

type ConnectionCheckInputs = Pick<CheckConnectionTaskDeps, "keyProvider"> &
  Partial<Omit<CheckConnectionTaskDeps, "log">>;

/** The `check-connection` task over `handle`'s stores and an Anthropic file, unless `inputs` says otherwise. */
export function openConnectionCheck(
  handle: AppDatabase,
  inputs: ConnectionCheckInputs,
): ConnectionCheck {
  const log = captureLogger();
  const task = createCheckConnectionTask({
    store: createConnectionStore(handle),
    models: createProviderModelStore(handle),
    fileGenerator: { provider: "anthropic" },
    settings: createInstanceSettingsReader(createInstanceSettingsStore(handle)),
    trackers: makeTrackerTransports(),
    github: stubNoGitHubCheck(),
    envSecrets: [],
    log: log.logger,
    maxRetries: 0,
    ...inputs,
  });
  return {
    run: async (id, attempts = { attempts: 1, max_attempts: 5 }) => {
      await task({ connection_id: id }, { job: attempts } as JobHelpers);
    },
    readLogLines: log.readLines,
  };
}

/** What `stubConnectionSource` opens for every provider. */
export const STUB_CONNECTION_SECRET = "sk-stub-connection-key-0123456789";

/** A source whose every reading holds an opened live key for each provider, for a test that is not about Connections. */
export function stubConnectionSource(): ConnectionSource {
  const opened = Object.values(ProviderConnectionTypes).map((type) => {
    const id = STUB_CONNECTION_IDS[type];
    if (!isConnectionId(id)) {
      throw new Error("a stub connection id is no UUID");
    }
    return {
      id,
      type,
      state: ConnectionStates.ACTIVE,
      host: "https://stub.test",
      secret: STUB_CONNECTION_SECRET,
    };
  });
  return {
    read: () => Promise.resolve({ opened, unopenable: [] }),
    markFailing: () => Promise.resolve(false),
  };
}

/** Readings at `TEST_SETTINGS_REVISION` over a fresh stub generator and the built-in defaults, unless `initial` says otherwise. */
export function stubRunSettingsSource(
  initial: StubRunSettings = {},
): StubRunSettingsSource {
  let settings = shapeStubRunSettings(initial);
  return {
    read: () => Promise.resolve(settings),
    current: () => settings,
    set(next) {
      settings = { ...settings, ...next };
    },
  };
}

/** Deps a test varies; `github` is the fake the task's port binds. */
export interface TaskOverrides
  extends
    Omit<Partial<GenerateTaskDeps>, "github" | "triggerConditions">,
    RunSettingsOverrides {
  readonly github?: FakeGitHub;
  /** The instance's trigger conditions when the task runs, saved as an Operator would; absent is none. */
  readonly triggerConditions?: TriggerConditionsBlock;
  /** A raw stored value in place of `triggerConditions`, for a row the check a save runs refuses. */
  readonly storedTriggerConditions?: SettingValue;
  readonly operatorToken?: OperatorTokenSource;
  /** The cap the instance holds when the task runs; absent is unlimited. */
  readonly dailyCap?: DailyCap;
  /** The revision the stub source's readings name; absent is `TEST_SETTINGS_REVISION`. */
  readonly settingsRevision?: bigint;
}

/** An instance that lists the repository's account and delays no draft, save what a test overrides. */
export function stubPushPolicy(
  overrides: Partial<PushPolicy> = {},
): PushPolicySource {
  return {
    read: () =>
      Promise.resolve({
        accountListed: true,
        draftDebounceSeconds: undefined,
        ...overrides,
      }),
  };
}

const NO_SETTINGS_READ_PAUSES = SETTINGS_READ_RETRY_DELAYS_MS.map(() => 0);

/** The deps a test task runs on, and the settings the instance holds when it runs. */
interface TestTaskSetup {
  readonly deps: GenerateTaskDeps;
  readonly dailyCap: DailyCap;
  readonly triggerConditions: TriggerConditionsBlock | undefined;
  readonly storedTriggerConditions: SettingValue | undefined;
}

function makeTaskDeps(overrides: TaskOverrides): TestTaskSetup {
  const {
    github = makeGitHub(HEAD_1),
    operatorToken,
    dailyCap = DailyCaps.UNLIMITED,
    triggerConditions,
    storedTriggerConditions,
    settingsRevision = TEST_SETTINGS_REVISION,
    generator,
    effort,
    fullRegeneration,
    revisionNarrative,
    hugeSpanRatio,
    detailConcurrency,
    forceMultiCall,
    runModel,
    linkFetch,
    trackerAccess,
    trackers,
    ...rest
  } = overrides;
  const settingsReader = createInstanceSettingsReader(
    createInstanceSettingsStore(harness.handle),
  );
  return {
    dailyCap,
    triggerConditions,
    storedTriggerConditions,
    deps: {
      handle: harness.handle,
      triggerConditions: createSettingsTriggerConditions(
        settingsReader,
        captureLogger().logger,
      ),
      pushPolicy: stubPushPolicy(),
      publicBaseUrl: PUBLIC_URL,
      translate: createI18n().t,
      runSettings: stubRunSettingsSource({
        revision: settingsRevision,
        generator,
        effort,
        fullRegeneration,
        revisionNarrative,
        hugeSpanRatio,
        detailConcurrency,
        forceMultiCall,
        runModel,
        linkFetch,
        trackerAccess,
        trackers,
      }),
      buildContextProviders: createBuiltInContextProviders,
      settingsReadRetryDelaysMs: NO_SETTINGS_READ_PAUSES,
      log: captureLogger().logger,
      ...rest,
      github: openTestPort(github, operatorToken),
    },
  };
}

function formatStoredConditions(
  block: TriggerConditionsBlock | undefined,
): StoredTriggerConditions | null {
  return block === undefined ? null : formatTriggerConditions(block);
}

/** The task saving the setup's cap and trigger conditions before each run, as an Operator would have. */
function runUnderDailyCap(
  task: GenerateTask,
  { dailyCap, triggerConditions, storedTriggerConditions }: TestTaskSetup,
): GenerateTask {
  const storedConditions =
    storedTriggerConditions ?? formatStoredConditions(triggerConditions);
  return async (payload, helpers) => {
    await setTestDailyCap(harness.handle, dailyCap);
    await setTestSettingValue(
      harness.handle,
      InstanceConfigKeys.TRIGGER_CONDITIONS,
      storedConditions,
    );
    await task(payload, helpers);
  };
}

/** The task over this test's harness, a fresh stub generator and a HEAD_1 fake GitHub; uncapped unless `dailyCap` says otherwise. */
export function makeTask(overrides: TaskOverrides = {}): GenerateTask {
  const setup = makeTaskDeps(overrides);
  return runUnderDailyCap(createGenerateTask(setup.deps), setup);
}

/** One `generate` run whose model call ends in a lost connection. */
export async function failRunOnConnection(
  payload: unknown,
  overrides: TaskOverrides = {},
  helpers?: GenerateTaskHelpers,
): Promise<void> {
  const generator = stubGenerator();
  generator.failNextWith = makeConnectionError();
  const task = makeTask({ ...overrides, generator });
  await expect(task(payload, helpers)).rejects.toThrow("Connection error");
}

export function makeRecoveryTask(overrides: TaskOverrides = {}): GenerateTask {
  const setup = makeTaskDeps(overrides);
  return runUnderDailyCap(createRecoverGenerationTask(setup.deps), setup);
}

export function makeLargePoolTask(overrides: TaskOverrides = {}): GenerateTask {
  const setup = makeTaskDeps(overrides);
  return runUnderDailyCap(
    createGenerateTask(setup.deps, { pool: RunPools.LARGE }),
    setup,
  );
}

export function makeSyncEntryTask(overrides: TaskOverrides = {}): GenerateTask {
  const setup = makeTaskDeps(overrides);
  return runUnderDailyCap(createSyncEntryTask(setup.deps), setup);
}
