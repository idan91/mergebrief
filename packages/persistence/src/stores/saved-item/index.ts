import { isDeepStrictEqual } from "node:util";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import {
  SavedItemTargetKinds,
  SavedItemStatuses,
  type SavedItem,
  type SavedItemRevision,
} from "types/reviews";
import type { Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { reviewSession } from "../../schema/review-session";
import { savedItem } from "../../schema/saved-item";
import type { ReviewSessionId } from "../../types";
import type { RowScope } from "../scope";
import type {
  ReviewSessionKey,
  SessionOperationResult,
} from "../review-session";
import { carrySavedItem } from "./carry-saved-item";
import { readQuestionPlacement, verifyQuestions } from "./continuity";
import { readOutcomePlacement } from "./outcome-placement";
import { SavedItemBodySchema } from "./schemas";
import {
  SavedItemErrorCodes,
  type ClearSavedItemInput,
  type SetSavedItemInput,
  type SavedItemCarry,
} from "./types";

const BODY_VERSION = 2;
const INITIAL_VERSION = 1;
// Include cleared IDs. A stale creation must never replace a tombstone.
const MAX_SAVED_ITEMS = 1024;

function selectSavedItems(tx: Tx, scope: RowScope, sessionId: ReviewSessionId) {
  const parent = tx
    .select({ id: reviewSession.id })
    .from(reviewSession)
    .innerJoin(brief, eq(reviewSession.briefId, brief.id))
    .where(
      and(
        scope.matchesWorld(reviewSession.installationId),
        scope.matchesChild(brief.installationId, brief.pullRequestId),
        eq(reviewSession.id, sessionId),
      ),
    );
  return and(
    scope.matchesWorld(savedItem.installationId),
    inArray(savedItem.reviewSessionId, parent),
  );
}

function refuseSavedItem(): SessionOperationResult<never> {
  return {
    ok: false,
    error: {
      code: SavedItemErrorCodes.SAVED_ITEM_INCOMPATIBLE,
      message: "Unsupported saved item",
    },
  };
}

function refuseConflict(): SessionOperationResult<never> {
  return {
    ok: false,
    error: {
      code: SavedItemErrorCodes.SAVED_ITEM_CONFLICT,
      message: "Saved item or revision changed",
    },
  };
}

export function checkSavedItemWriter(
  key: ReviewSessionKey,
): SessionOperationResult<void> {
  const version = key.savedItemWriterVersion ?? BODY_VERSION;
  if (version < BODY_VERSION) {
    return refuseSavedItem();
  }
  return { ok: true, value: undefined };
}

export async function checkSavedItemClaim(
  tx: Tx,
  scope: RowScope,
  sessionId: ReviewSessionId,
  key: ReviewSessionKey,
): Promise<SessionOperationResult<void>> {
  const version = Math.min(
    key.savedItemWriterVersion ?? BODY_VERSION,
    BODY_VERSION,
  );
  const owned = selectSavedItems(tx, scope, sessionId);
  const rows = await tx
    .select({ id: savedItem.id })
    .from(savedItem)
    .where(and(owned, gt(savedItem.bodyVersion, version)))
    .limit(1);
  if (rows.length > 0) {
    return refuseSavedItem();
  }
  return { ok: true, value: undefined };
}

function parseSavedItem(
  row: typeof savedItem.$inferSelect,
): SessionOperationResult<SavedItem> {
  if (row.bodyVersion !== BODY_VERSION || row.body === null) {
    return refuseSavedItem();
  }
  const parsed = SavedItemBodySchema.safeParse(JSON.parse(row.body));
  if (!parsed.success) {
    return refuseSavedItem();
  }
  return {
    ok: true,
    value: { id: row.itemId, version: row.version, ...parsed.data },
  };
}

export async function readSavedItems(
  tx: Tx,
  scope: RowScope,
  sessionId: ReviewSessionId,
  carry?: SavedItemCarry,
): Promise<SessionOperationResult<SavedItem[]>> {
  const rows = await tx
    .select()
    .from(savedItem)
    .where(selectSavedItems(tx, scope, sessionId))
    .orderBy(asc(savedItem.id))
    .limit(MAX_SAVED_ITEMS + 1);
  if (rows.length > MAX_SAVED_ITEMS) {
    return refuseSavedItem();
  }
  const items: SavedItem[] = [];
  const copies: (typeof savedItem.$inferInsert)[] = [];
  if (rows.length > 0 && carry?.destination !== undefined) {
    const capable = checkSavedItemWriter(carry.key);
    if (!capable.ok) {
      return capable;
    }
  }
  const active = new Map<string, SavedItem>();
  for (const row of rows) {
    if (row.bodyVersion !== BODY_VERSION) {
      return refuseSavedItem();
    }
    if (row.body === null) {
      continue;
    }
    const item = parseSavedItem(row);
    if (!item.ok) {
      return item;
    }
    active.set(row.itemId, item.value);
  }
  if (!carry) {
    return { ok: true, value: [...active.values()] };
  }
  const needsHistory = Array.from(active.values()).some(
    ({ lastVerified }) =>
      lastVerified.target.kind === SavedItemTargetKinds.QUESTION &&
      lastVerified.evidence.length > 0 &&
      lastVerified.revision.headIndex === carry.chain.start,
  );
  const matches = needsHistory
    ? await verifyQuestions(tx, scope, carry.chain)
    : [];
  for (const row of rows) {
    let body = row.body;
    const item = active.get(row.itemId);
    if (item) {
      const placed = carrySavedItem(item, carry.chain, matches);
      items.push(placed);
      if (carry.destination !== undefined) {
        const { id: _id, version: _version, ...data } = placed;
        body = JSON.stringify(data);
      }
    }
    if (carry.destination !== undefined) {
      copies.push({
        installationId: scope.installationId,
        reviewSessionId: carry.destination,
        itemId: row.itemId,
        version: row.version,
        bodyVersion: BODY_VERSION,
        body,
      });
    }
  }
  if (copies.length > 0) {
    await tx.insert(savedItem).values(copies);
  }
  return { ok: true, value: items };
}

async function findSavedItem(
  tx: Tx,
  scope: RowScope,
  sessionId: ReviewSessionId,
  input: SetSavedItemInput | ClearSavedItemInput,
): Promise<SessionOperationResult<SavedItem | undefined>> {
  const owned = selectSavedItems(tx, scope, sessionId);
  const rows = await tx
    .select()
    .from(savedItem)
    .where(and(owned, eq(savedItem.itemId, input.id)));
  const row = rows[0];
  if (row?.version !== input.expectedVersion || row?.body === null) {
    return refuseConflict();
  }
  if (row === undefined) {
    return { ok: true, value: undefined };
  }
  return parseSavedItem(row);
}

async function resolveOriginal(
  tx: Tx,
  scope: RowScope,
  key: ReviewSessionKey,
  input: SetSavedItemInput,
) {
  if (!input.target) {
    return input.original;
  }
  if (input.target.kind === SavedItemTargetKinds.OUTCOME) {
    return readOutcomePlacement(
      tx,
      scope,
      key.briefId,
      input.target,
      input.authorizedResultId,
    );
  }
  return readQuestionPlacement(tx, scope, key.briefId, input.target);
}

export async function setSavedItem(
  tx: Tx,
  scope: RowScope,
  sessionId: ReviewSessionId,
  revision: SavedItemRevision,
  key: ReviewSessionKey,
  input: SetSavedItemInput,
): Promise<SessionOperationResult<SavedItem>> {
  const held = await findSavedItem(tx, scope, sessionId, input);
  if (!held.ok) {
    return held;
  }
  const previous = held.value;
  const original = await resolveOriginal(tx, scope, key, input);
  if (
    previous === undefined &&
    !isDeepStrictEqual(original?.revision, revision)
  ) {
    return refuseConflict();
  }
  if (previous !== undefined && original !== undefined) {
    return refuseConflict();
  }

  const {
    id,
    expectedVersion,
    target: _target,
    authorizedResultId: _authorizedResultId,
    original: _original,
    ...decision
  } = input;
  const parsed = SavedItemBodySchema.safeParse({
    original: previous?.original ?? original,
    ...decision,
    lastVerified: previous?.lastVerified ?? original,
    status: previous?.status ?? SavedItemStatuses.ORIGINAL,
    decidedAtRevision: revision,
  });
  if (!parsed.success) {
    return refuseSavedItem();
  }
  const version =
    expectedVersion === undefined ? INITIAL_VERSION : expectedVersion + 1;
  const values = {
    version,
    bodyVersion: BODY_VERSION,
    body: JSON.stringify(parsed.data),
  };
  if (previous === undefined) {
    const owned = selectSavedItems(tx, scope, sessionId);
    if (original?.target.kind === SavedItemTargetKinds.OUTCOME) {
      // The session write lock serialises independent creation IDs from two tabs.
      const [duplicate] = await tx
        .select({ id: savedItem.id })
        .from(savedItem)
        .where(
          and(
            owned,
            sql`${savedItem.body}::json #>> '{original,target,kind}' = ${original.target.kind}`,
            sql`${savedItem.body}::json #>> '{original,target,id}' = ${original.target.id}`,
          ),
        )
        .limit(1);
      if (duplicate) {
        return refuseConflict();
      }
    }
    const [full] = await tx
      .select({ id: savedItem.id })
      .from(savedItem)
      .where(owned)
      .offset(MAX_SAVED_ITEMS - 1)
      .limit(1);
    if (full) {
      return {
        ok: false,
        error: {
          code: "session-record-limit-reached",
          message: "Saved item limit reached",
        },
      };
    }
    await tx.insert(savedItem).values({
      installationId: scope.installationId,
      reviewSessionId: sessionId,
      itemId: id,
      ...values,
    });
  } else {
    const owned = selectSavedItems(tx, scope, sessionId);
    await tx
      .update(savedItem)
      .set(values)
      .where(and(owned, eq(savedItem.itemId, id)));
  }
  return { ok: true, value: { id, version, ...parsed.data } };
}

export async function clearSavedItem(
  tx: Tx,
  scope: RowScope,
  sessionId: ReviewSessionId,
  input: ClearSavedItemInput,
): Promise<SessionOperationResult<number>> {
  const held = await findSavedItem(tx, scope, sessionId, input);
  if (!held.ok) {
    return held;
  }
  if (held.value === undefined) {
    return refuseConflict();
  }
  const version = held.value.version + 1;
  const owned = selectSavedItems(tx, scope, sessionId);
  await tx
    .update(savedItem)
    .set({ version, body: null })
    .where(and(owned, eq(savedItem.itemId, input.id)));
  return { ok: true, value: version };
}
