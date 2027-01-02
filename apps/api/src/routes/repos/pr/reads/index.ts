// The reviewer read API, behind the pr subtree's shared gate: PR meta, the
// stored artifacts (brief / brief-context / brief-layout / marks / delta /
// narrative), and
// the LIVE reads (span diff, file range, stack) on the viewer's binding,
// cached per session and NEVER persisted.
import {
  DIFF_MODE_HEADER,
  ProductQueryIds,
  WARM_SPAN_DIFF_HEADER,
  type PullMetaView,
} from "contract";
import type { Handler } from "hono";
import type { OpenPullRequest } from "brief-core/pr-stack";
import type { Logger } from "logging";
import { createArtifactStore, type AppDatabase } from "persistence";
import { HttpStatuses } from "types/http";
import type { Mutable } from "types/utils";
import type { z } from "zod/v4";
import { bindOperatorReader } from "../../../../access/operator-token";
import {
  AccessFootings,
  type PullRequestAccess,
  type PullRequestEnv,
} from "../../../../access/types";
import type { InstanceSettingValues } from "../../../../instance-settings/setting-values";
import {
  productRouter,
  type ProductRouter,
} from "../../../../product-operations/product-router";
import { NotFound } from "../../../../shared-errors/api-error";
import { AuthChannels, type AuthRouteDeps } from "../../../auth/session/types";
import type { LiveFactsReader } from "../../../live-read/types";
import { createTtlCache } from "../../../ttl-cache";
import {
  FILE_BLOB_CACHE_MAX_BYTES,
  FILE_BLOB_CACHE_MAX_ENTRIES,
  HELD_OPEN_PULLS_LIMITS,
  LARGE_DIFF_CACHE_LIMITS,
  OPEN_PULLS_CACHE_MAX_ENTRIES,
  SPAN_DIFF_CACHE_LIMITS,
} from "./consts";
import {
  resolveDiffError,
  resolveFileRangeError,
  resolveLiveReadError,
} from "./logic/wire-failures";
import {
  readBrief,
  readBriefContext,
  readBriefLayout,
  readDelta,
  readMarks,
  readNarrative,
} from "./read-artifact";
import { measureHeldLineBytes } from "./logic/held-bytes";
import { createHeldOpenPullsStore } from "./logic/held-open-pulls";
import { createLargeDiffCache } from "./logic/large-diff-cache";
import { createSpanThread } from "./logic/span-thread";
import { createSpanKeyReader } from "./logic/span-keys";
import { createSpanDiffCache } from "./logic/span-diff-cache";
import { readDiff, warmDiff } from "./read-diff";
import { readFileRange } from "./read-file-range";
import { readGenerationClaims } from "./read-generation-claims";
import { readPlannedGroups } from "./read-planned-groups";
import { readPull } from "./read-pull";
import { readStack } from "./read-stack";
import {
  briefQuerySchema,
  deltaQuerySchema,
  diffQuerySchema,
  fileRangeQuerySchema,
  marksQuerySchema,
  narrativeQuerySchema,
  plannedGroupsQuerySchema,
} from "./schemas";
import type {
  PullMetaWithoutSettings,
  ReadArtifactResult,
  ReadDiffDeps,
  ReadFileRangeDeps,
  ReadsRouteDeps,
  ReadStackDeps,
} from "./types";
import { parseQuery } from "./utils";

const NO_STORE = { "cache-control": "no-store" } as const;

const PLAIN_TEXT = {
  "content-type": "text/plain; charset=utf-8",
  "cache-control": "no-store",
} as const;

const FILE_RANGE_KEYS = ["ref", "path", "from", "to"] as const;

/** A stored body is ALREADY JSON: served verbatim, never re-serialized. */
const STORED_JSON = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
} as const;

type ArtifactOperation<Query> = (
  handle: AppDatabase,
  access: PullRequestAccess,
  query: Query,
) => Promise<ReadArtifactResult>;

function createArtifactHandler<Schema extends z.ZodType>(
  deps: AuthRouteDeps,
  schema: Schema,
  keys: readonly string[],
  operation: ArtifactOperation<z.infer<Schema>>,
): Handler<PullRequestEnv> {
  return async (c) => {
    const query = parseQuery(c, schema, keys);
    const access = c.get("pullRequestAccess");
    const read = await operation(deps.handle, access, query);
    if (!read.ok) {
      throw new NotFound();
    }

    return c.body(read.value, HttpStatuses.OK, STORED_JSON);
  };
}

/**
 * A brief that answers starts its span's diff read when the page's server
 * render asks. The browser's own prefetch makes the hover decision, and a CLI
 * read never asks.
 */
function createReadBriefHandler(
  deps: AuthRouteDeps,
  diffReads: ReadDiffDeps,
): Handler<PullRequestEnv> {
  return async (c) => {
    const query = parseQuery(c, briefQuerySchema, ["base", "head"]);
    const access = c.get("pullRequestAccess");
    const read = await readBrief(deps.handle, access, query);
    if (!read.ok) {
      throw new NotFound();
    }

    const warmRequested =
      c.req.header(WARM_SPAN_DIFF_HEADER) !== undefined &&
      access.session.channel === AuthChannels.COOKIE;
    const diffQuery = diffQuerySchema.safeParse(query);
    if (warmRequested && diffQuery.success) {
      void warmDiff(diffReads, access, diffQuery.data, c.get("logger"));
    }
    return c.body(read.value, HttpStatuses.OK, STORED_JSON);
  };
}

/** The operator answers the live read only behind a pass on its token. */
async function selectLiveReadOperator(
  deps: AuthRouteDeps,
  access: PullRequestAccess,
): Promise<LiveFactsReader | undefined> {
  if (access.footing !== AccessFootings.OPERATOR) {
    return undefined;
  }
  return bindOperatorReader(deps, access.session.reviewerId);
}

function addSettingsToPullMeta(
  pull: PullMetaWithoutSettings,
  settings: InstanceSettingValues,
): PullMetaView {
  const meta: Mutable<PullMetaView> = {
    ...pull,
    draftPolicy: { debounceSeconds: settings.draftDebounceSeconds },
  };
  if (pull.appInstalled && settings.explainsEveryBrief(pull.repoId)) {
    meta.explainsEveryBrief = true;
  }
  return meta;
}

function createReadPullHandler(deps: ReadsRouteDeps): Handler<PullRequestEnv> {
  return async (c) => {
    const access = c.get("pullRequestAccess");
    const readDeps = {
      handle: deps.handle,
      operator: await selectLiveReadOperator(deps, access),
      log: c.get("logger"),
    };
    const [settings, pull] = await Promise.all([
      deps.settingValues.read(),
      readPull(readDeps, access),
    ]);
    const meta = addSettingsToPullMeta(pull, settings);

    return c.json(meta, HttpStatuses.OK, NO_STORE);
  };
}

function createReadGenerationClaimsHandler(
  handle: AppDatabase,
): Handler<PullRequestEnv> {
  return async (c) => {
    const claims = await readGenerationClaims(
      handle,
      c.get("pullRequestAccess"),
    );

    return c.json(claims, HttpStatuses.OK, NO_STORE);
  };
}

function createReadDiffHandler(deps: ReadDiffDeps): Handler<PullRequestEnv> {
  return async (c) => {
    const query = parseQuery(c, diffQuerySchema, ["base", "head", "selection"]);
    const access = c.get("pullRequestAccess");
    const { mode, read } = await readDiff(deps, access, query);
    // Set before any throw: the error answer names which read refused.
    c.header(DIFF_MODE_HEADER, mode);
    if (!read.ok) {
      throw resolveDiffError(read.error);
    }

    return c.body(read.value, HttpStatuses.OK, PLAIN_TEXT);
  };
}

function createReadFileRangeHandler(
  deps: ReadFileRangeDeps,
): Handler<PullRequestEnv> {
  return async (c) => {
    const query = parseQuery(c, fileRangeQuerySchema, FILE_RANGE_KEYS);
    const read = await readFileRange(deps, c.get("pullRequestAccess"), query);
    if (!read.ok) {
      throw resolveFileRangeError(read.error);
    }

    return c.json(read.value, HttpStatuses.OK, NO_STORE);
  };
}

function createReadStackHandler(
  deps: AuthRouteDeps,
  caches: Pick<ReadStackDeps, "openPullsCache" | "heldOpenPulls">,
): Handler<PullRequestEnv> {
  return async (c) => {
    const stackDeps = {
      ...caches,
      handle: deps.handle,
      log: c.get("logger"),
    };
    const read = await readStack(stackDeps, c.get("pullRequestAccess"));
    if (!read.ok) {
      throw resolveLiveReadError(read.error);
    }

    return c.json(read.value, HttpStatuses.OK, NO_STORE);
  };
}

/**
 * The span diff's caches, in-flight calls and span thread, created once
 * per `createApp` and shared by the diff read and the brief read's warm.
 */
function createDiffReads(handle: AppDatabase, log: Logger): ReadDiffDeps {
  return {
    spanKeys: createSpanKeyReader(handle),
    spanRunner: createSpanThread({ log }).runner,
    // key `${sessionHash}:${repoId}:${prNumber}:${base}:${head}` → cached diff.
    diffCache: createSpanDiffCache(SPAN_DIFF_CACHE_LIMITS),
    // Same keys, for diffs past the small cache's entry cap.
    largeDiffCache: createLargeDiffCache(LARGE_DIFF_CACHE_LIMITS),
    diffFetches: new Map(),
  };
}

/**
 * The reads that go to GitHub live: the span diff, the file range and the
 * stack. The file and stack caches are created here, once per `createApp`.
 */
function declareLiveReads(
  app: ProductRouter<PullRequestEnv>,
  deps: AuthRouteDeps,
  diffReads: ReadDiffDeps,
): void {
  // key `${sessionHash}:${repoId}:${ref}:${path}` → the SPLIT blob, so the
  // second edge of one file costs neither a GitHub call nor a re-split.
  const fileCache = createTtlCache<readonly string[]>(
    FILE_BLOB_CACHE_MAX_ENTRIES,
    {
      maxBytes: FILE_BLOB_CACHE_MAX_BYTES,
      measureBytes: measureHeldLineBytes,
    },
  );
  // key `${sessionHash}:${repoId}` → the repo's open PRs, one list per stack walk.
  const openPullsCache = createTtlCache<readonly OpenPullRequest[]>(
    OPEN_PULLS_CACHE_MAX_ENTRIES,
  );
  const heldOpenPulls = createHeldOpenPullsStore(HELD_OPEN_PULLS_LIMITS);
  app.query(
    {
      id: ProductQueryIds.READ_DIFF,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/diff",
    createReadDiffHandler(diffReads),
  );
  app.query(
    {
      id: ProductQueryIds.READ_FILE_RANGE,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/file-range",
    createReadFileRangeHandler({ fileCache }),
  );
  app.query(
    {
      id: ProductQueryIds.READ_STACK,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/stack",
    createReadStackHandler(deps, { openPullsCache, heldOpenPulls }),
  );
}

export function readsRoutes(
  deps: ReadsRouteDeps,
): ProductRouter<PullRequestEnv> {
  const app = productRouter<PullRequestEnv>();
  const diffReads = createDiffReads(deps.handle, deps.logger);
  app.query(
    {
      id: ProductQueryIds.READ_SHARED_SPAN,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/shared-span",
    async (c) => {
      const { rowScope, row } = c.get("pullRequestAccess");
      const { briefs } = createArtifactStore(deps.handle, rowScope);
      const latest = await briefs.latestForPullRequests([row.id]);
      const stored = latest.get(row.id);
      if (!stored) {
        throw new NotFound();
      }
      const { baseSha, headSha, headIndex } = stored;
      return c.json({ baseSha, headSha, headIndex }, HttpStatuses.OK, NO_STORE);
    },
  );
  app.query(
    {
      id: ProductQueryIds.READ_PULL,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/",
    createReadPullHandler(deps),
  );
  app.query(
    {
      id: ProductQueryIds.READ_GENERATION_CLAIMS,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/generation",
    createReadGenerationClaimsHandler(deps.handle),
  );
  app.query(
    {
      id: ProductQueryIds.READ_BRIEF,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/brief",
    createReadBriefHandler(deps, diffReads),
  );
  app.query(
    {
      id: ProductQueryIds.READ_MARKS,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/marks",
    createArtifactHandler(
      deps,
      marksQuerySchema,
      ["baseline", "head", "selection"],
      readMarks,
    ),
  );
  app.query(
    {
      id: ProductQueryIds.READ_DELTA,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/delta",
    createArtifactHandler(
      deps,
      deltaQuerySchema,
      ["baseline", "head", "selection"],
      readDelta,
    ),
  );
  app.query(
    {
      id: ProductQueryIds.READ_NARRATIVE,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/narrative",
    createArtifactHandler(
      deps,
      narrativeQuerySchema,
      ["prevHead", "head", "selection"],
      readNarrative,
    ),
  );
  app.query(
    {
      id: ProductQueryIds.READ_BRIEF_CONTEXT,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/brief-context",
    createArtifactHandler(
      deps,
      briefQuerySchema,
      ["base", "head"],
      readBriefContext,
    ),
  );
  app.query(
    {
      id: ProductQueryIds.READ_BRIEF_LAYOUT,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/brief-layout",
    createArtifactHandler(
      deps,
      briefQuerySchema,
      ["base", "head"],
      readBriefLayout,
    ),
  );
  app.query(
    {
      id: ProductQueryIds.READ_PLANNED_GROUPS,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: true,
    },
    "/planned-groups",
    createArtifactHandler(
      deps,
      plannedGroupsQuerySchema,
      ["head"],
      readPlannedGroups,
    ),
  );
  declareLiveReads(app, deps, diffReads);
  return app;
}
