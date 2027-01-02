import {
  type ChangeGroupCategory,
  DraftCommentStatuses,
  type ReviewOutcome,
  ReviewOutcomes,
} from "types";
import type { TranslationKey } from "i18n";
import { createStore, type StoreApi } from "zustand/vanilla";

import { type BriefViewModel, GroupViewKinds } from "@web/features/brief/model";
import {
  isFileCommentAnchor,
  type CommentAnchor,
  type LineCommentAnchor,
  type ReviewComment,
} from "../utils/comments";
import type { RiskEvidence } from "../utils/state";
import type { SessionAttentionItem } from "./attention";
import type { BulkDisposition, Disposition } from "./disposition";
import { createSessionLedger } from "./ledger";
import {
  createOverlappingWrites,
  type OverlappingWrites,
  type ValueChange,
} from "./overlapping-writes";
import type { SessionCarriedFrom, SessionDraftComment } from "./serverState";
import { DispositionKinds } from "./types";
import type { SessionWriteGateway } from "./writeGateway";
import type { SessionWriteFailure, SessionWriteResult } from "./writes";

/**
 * @description Session/domain state of the Review Session, the shared, persisted half.
 */
export interface ReviewSessionState {
  /**
   * @description Keyed by brief-local `flag.id`.
   * TODO: move to region@SHA.
   */
  dispositions: Record<string, Disposition>;
  dominants: Record<string, ChangeGroupCategory>;
  reclassifiedGroups: Set<string>;
  reviewedChunks: Set<string>;
  reviewComments: ReviewComment[];
  /**
   * The server's drafts this Brief has no chunk for. Every server read
   * replaces it, and the only local write is the status flip after a
   * submit. The submit route posts them, so the submit guard measures them.
   */
  unplacedDrafts: SessionDraftComment[];
  /** Absent when the stored outcome is one this bundle does not know. */
  reviewOutcome: ReviewOutcome | undefined;
  /**
   * @description Review ids returned by this session's successful submits,
   * the own-comment join keys against fetched conversation threads.
   */
  submittedReviewIds: number[];
  /** The span this session's carried work came from; absent = nothing carried. */
  carriedFrom: SessionCarriedFrom | undefined;
  attention: SessionAttentionItem[];
}

export interface ReviewSessionActions {
  /**
   * @description Toggle chunk membership in the reviewed set.
   * Collapse-on-review is wired in the component; see briefs route handler.
   */
  reviewChunk: (chunkId: string) => void;
  /**
   * @description Open/dismissed dispositions share one payload across the batch.
   */
  disposeFlag: (flagIds: string[], disposition: BulkDisposition) => void;
  /**
   * @description Addressed dispositions are resolved before mutation, keyed by
   * brief-local flag id.
   */
  addressFlags: (evidenceByFlagId: ReadonlyMap<string, RiskEvidence>) => void;
  /**
   * @description Sets the dominant category and marks the group reclassified.
   */
  reclassifyGroup: (groupId: string, category: ChangeGroupCategory) => void;
  /**
   * Stages a draft comment. Awaits the write and answers whether it LANDED,
   * the composer closes on success rather than on click, so a failure leaves
   * it open holding its text and the same action still available.
   */
  saveComment: (comment: Omit<ReviewComment, "id">) => Promise<boolean>;
  /** Answers whether the edit LANDED; a submitted or missing comment answers false. */
  updateComment: (id: string, body: string) => Promise<boolean>;
  /**
   * Re-places a carried draft the reviewer picked a new home for. The human
   * placing it IS the carry-over verdict, so nothing is inferred here.
   */
  reanchorComment: (id: string, anchor: CommentAnchor) => boolean;
  /**
   * Deletes a carried draft this Brief renders nowhere. It is not in
   * `reviewComments`, so the ordinary delete has nothing to act on.
   */
  deleteMissingDraft: (id: string) => void;
  deleteComment: (id: string) => void;
  /**
   * @description Toggles a draft comment's collapsed flag as part of its persisted lifecycle.
   */
  toggleComment: (id: string) => void;
  /**
   * @description After a successful submit: exactly the POSTED comments flip
   * to `submitted` (ids captured at click time, a draft added or edited
   * while the request was in flight stays a draft), so a later re-submit
   * ships only comments GitHub never saw.
   */
  markCommentsSubmitted: (ids: readonly string[]) => void;
  /**
   * @description Record a successful submit's created review id, the
   * server-backed join key for own-comment reconciliation.
   */
  recordSubmittedReview: (reviewId: number) => void;
  setOutcome: (outcome: ReviewOutcome) => void;
  /** Drops the pending failure copy once the screen has announced it. */
  clearWriteError: () => void;
  reportWriteFailure: (failure: SessionWriteFailure) => void;
  /**
   * Counts a publish (post-now, Submit) as a session write until `write`
   * settles, its local bookkeeping included, so no read that began before
   * it lands over its result.
   */
  trackWrite: <Value>(write: () => Promise<Value>) => Promise<Value>;
}

export interface ReviewSessionStoreValue extends ReviewSessionState {
  /**
   * A write came back `pr-changed-since-read`. TERMINAL for the screen, not
   * a per-action failure: the reviewer has work on a newer Brief, so every
   * retry fails identically. The screen goes read-only behind the revision
   * banner; typed text stays visible to copy, and nothing drafts locally.
   */
  frozen: boolean;
  /** The last failed write's copy, for the screen to announce; null = none. */
  writeError: TranslationKey | null;
  /**
   * Carried drafts deleted from the attention list whose file this Brief
   * renders nowhere: the store never held them, so their absence cannot say
   * whether the reviewer acted. Not session data, this tab's own action.
   */
  deletedMissingDrafts: Set<string>;
  actions: ReviewSessionActions;
}

export interface ReviewSessionStore extends StoreApi<ReviewSessionStoreValue> {
  /** A session read began; it lands only if no write moves before it does. */
  startRead: () => void;
  /**
   * Lays a landed read over the store, unless a write started or was in
   * flight since the latest read began. A dropped read asks for a new one
   * once the writes settle.
   */
  applyRead: (derive: () => ReviewSessionState) => boolean;
  hasPendingWrite: () => boolean;
  /** Fires when a new read is wanted, possibly inside the dropped read's own landing. */
  subscribeReadRequests: (listener: () => void) => () => void;
}

const OUTCOME_SUBJECT = "outcome";

function toggle<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) {
    next.delete(value);
  } else {
    next.add(value);
  }
  return next;
}

/**
 * Comment id unique against the current list, probes for a free suffix rather
 * than deriving one from `length` (which collides after a delete) and needs no
 * secure context the way `crypto.randomUUID()` would.
 */
function getUniqueCommentId(
  anchor: CommentAnchor,
  existing: ReviewComment[],
): string {
  const base = isFileCommentAnchor(anchor)
    ? `file-${anchor.file}`
    : buildLineCommentIdBase(anchor);
  const taken = new Set(existing.map((comment) => comment.id));
  let suffix = 1;
  while (taken.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

function buildLineCommentIdBase(anchor: LineCommentAnchor): string {
  const crossing =
    anchor.startSide !== undefined && anchor.startSide !== anchor.side
      ? `${anchor.startSide}-`
      : "";
  return `${anchor.chunkId}-${crossing}${anchor.side}-${anchor.startLine}-${anchor.endLine}`;
}

/** Initial session state derived from the brief view model (snapshot overrides). */
export function deriveInitialState(model: BriefViewModel): ReviewSessionState {
  const dispositions: Record<string, Disposition> = {};
  for (const flag of model.flags) {
    dispositions[flag.id] = { kind: DispositionKinds.OPEN };
  }
  const dominants: Record<string, ChangeGroupCategory> = {};
  for (const group of model.groups) {
    if (group.kind !== GroupViewKinds.ATTRIBUTED) {
      continue;
    }
    dominants[group.id] = group.group.dominantCategory;
  }
  return {
    dispositions,
    dominants,
    reclassifiedGroups: new Set(),
    reviewedChunks: new Set(),
    reviewComments: [],
    unplacedDrafts: [],
    reviewOutcome: ReviewOutcomes.COMMENT,
    submittedReviewIds: [],
    carriedFrom: undefined,
    attention: [],
  };
}

/**
 * Restores one set's membership to a captured value, the revert half of an
 * optimistic toggle.
 */
function withMembership<T>(
  set: ReadonlySet<T>,
  value: T,
  member: boolean,
): Set<T> {
  const next = new Set(set);
  if (member) {
    next.add(value);
  } else {
    next.delete(value);
  }
  return next;
}

/**
 * Each optimistic action sends one operation and reverts on failure; retry is the action again.
 * Read the gateway lazily because the wire model changes while this store survives.
 * A null gateway keeps the file-backed development path local.
 */
export function createReviewSessionStore(
  initial: ReviewSessionState,
  getGateway: () => SessionWriteGateway | null = () => null,
): ReviewSessionStore {
  const ledger = createSessionLedger();
  const readMarkWrites = createOverlappingWrites<boolean>();
  const draftBodyWrites = createOverlappingWrites<string>();
  const outcomeWrites = createOverlappingWrites<ReviewOutcome | undefined>();
  const api = createStore<ReviewSessionStoreValue>((set, get) => {
    /**
     * Fire one operation. A failure reverts and records its copy; a frozen
     * session additionally closes the screen. `null` = no gateway (the local
     * path), where the optimistic state IS the state.
     */
    async function attempt<T>(
      operation: (
        gateway: SessionWriteGateway,
      ) => Promise<SessionWriteResult<T>>,
      revert: () => void,
    ): Promise<SessionWriteResult<T> | null> {
      const gateway = getGateway();
      if (gateway === null) {
        return null;
      }
      return ledger.trackWrite(async () => {
        const result = await operation(gateway);
        if (result.ok) {
          return result;
        }
        revert();
        get().actions.reportWriteFailure(result.failure);
        return result;
      });
    }

    /** True when the write landed, or there was none to make. */
    async function landed(
      operation: (gateway: SessionWriteGateway) => Promise<SessionWriteResult>,
      revert: () => void,
    ): Promise<boolean> {
      const result = await attempt(operation, revert);
      return result === null || result.ok;
    }

    /** `landed` for a value a second write can change before this one settles. */
    function landedValue<Value>(
      writes: OverlappingWrites<Value>,
      change: ValueChange<Value>,
      operation: (gateway: SessionWriteGateway) => Promise<SessionWriteResult>,
      show: (value: Value) => void,
    ): Promise<boolean> {
      if (getGateway() === null) {
        return Promise.resolve(true);
      }
      const write = writes.start(change);
      return landed(
        async (gateway) => {
          const result = await operation(gateway);
          if (result.ok) {
            write.land();
          }
          return result;
        },
        () => {
          const reverted = write.fail();
          if (reverted !== undefined) {
            show(reverted.value);
          }
        },
      );
    }

    return {
      ...initial,
      frozen: false,
      writeError: null,
      deletedMissingDrafts: new Set(),
      actions: {
        reviewChunk(chunkId) {
          const wasRead = get().reviewedChunks.has(chunkId);
          set((state) => ({
            reviewedChunks: toggle(state.reviewedChunks, chunkId),
          }));
          void landedValue(
            readMarkWrites,
            { subject: chunkId, shown: wasRead, next: !wasRead },
            (gateway) => gateway.setRead(chunkId, !wasRead),
            (read) =>
              set((state) => ({
                reviewedChunks: withMembership(
                  state.reviewedChunks,
                  chunkId,
                  read,
                ),
              })),
          );
        },
        disposeFlag(flagIds, disposition) {
          if (flagIds.length === 0) {
            return;
          }
          const before = capture(get().dispositions, flagIds);
          const applied: Record<string, Disposition> = {};
          for (const id of flagIds) {
            applied[id] =
              disposition.kind === DispositionKinds.OPEN
                ? { kind: DispositionKinds.OPEN }
                : {
                    kind: DispositionKinds.DISMISSED,
                    reason: disposition.reason,
                  };
          }
          set((state) => ({
            dispositions: { ...state.dispositions, ...applied },
          }));
          void landed(
            (gateway) => gateway.dispose(flagIds, disposition),
            () =>
              set((state) => ({
                dispositions: restore(state.dispositions, before, applied),
              })),
          );
        },
        addressFlags(evidenceByFlagId) {
          if (evidenceByFlagId.size === 0) {
            return;
          }
          const ids = [...evidenceByFlagId.keys()];
          const before = capture(get().dispositions, ids);
          const applied: Record<string, Disposition> = {};
          for (const [id, evidence] of evidenceByFlagId) {
            applied[id] = { kind: DispositionKinds.ADDRESSED, evidence };
          }
          set((state) => ({
            dispositions: { ...state.dispositions, ...applied },
          }));
          void landed(
            (gateway) => gateway.address(evidenceByFlagId),
            () =>
              set((state) => ({
                dispositions: restore(state.dispositions, before, applied),
              })),
          );
        },
        reclassifyGroup(groupId, category) {
          const state = get();
          const previous = state.dominants[groupId];
          const wasReclassified = state.reclassifiedGroups.has(groupId);
          set((current) => ({
            dominants: { ...current.dominants, [groupId]: category },
            reclassifiedGroups: new Set(current.reclassifiedGroups).add(
              groupId,
            ),
          }));
          void landed(
            (gateway) => gateway.reclassify(groupId, category),
            () =>
              set((current) => {
                const rollback: Partial<ReviewSessionState> = {
                  reclassifiedGroups: withMembership(
                    current.reclassifiedGroups,
                    groupId,
                    wasReclassified,
                  ),
                };

                if (previous !== undefined) {
                  rollback.dominants = {
                    ...current.dominants,
                    [groupId]: previous,
                  };
                }

                return rollback;
              }),
          );
        },
        async saveComment(comment) {
          const gateway = getGateway();
          if (gateway === null) {
            // No writes wired (the local path): the store IS the record.
            set((state) => ({
              reviewComments: [
                ...state.reviewComments,
                {
                  ...comment,
                  id: getUniqueCommentId(comment.anchor, state.reviewComments),
                },
              ],
            }));
            return true;
          }
          // The draft is added when the write LANDS, not on click: a card
          // rendered under a composer that is still saying "Saving…" is the
          // half-applied state this design refuses. The composer's own
          // pending affordance is what stands in meanwhile.
          return ledger.trackWrite(async () => {
            const created = await gateway.createComment(comment);
            if (!created.ok) {
              get().actions.reportWriteFailure(created.failure);
              return false;
            }
            set((state) => ({
              reviewComments: [
                ...state.reviewComments,
                {
                  ...comment,
                  // The server's row id is what post-now and every later edit
                  // address the draft by; a contract-violating empty id falls
                  // back to a local one until the next read replaces it.
                  id:
                    created.value === ""
                      ? getUniqueCommentId(comment.anchor, state.reviewComments)
                      : created.value,
                },
              ],
            }));
            return true;
          });
        },
        updateComment(id, body) {
          const before = get().reviewComments.find(
            (comment) =>
              comment.id === id &&
              comment.status === DraftCommentStatuses.DRAFT,
          );
          if (before === undefined) {
            return Promise.resolve(false);
          }
          set((state) => ({
            reviewComments: state.reviewComments.map((comment) =>
              // Submitted comments are immutable: GitHub holds the posted text,
              // and a local edit would never ship (re-submits are drafts-only).
              comment.id === id && comment.status === DraftCommentStatuses.DRAFT
                ? { ...comment, body, collapsed: false }
                : comment,
            ),
          }));
          return landedValue(
            draftBodyWrites,
            { subject: id, shown: before.body, next: body },
            (gateway) => gateway.updateComment(id, body),
            (shownBody) =>
              set((state) => ({
                reviewComments: state.reviewComments.map((comment) =>
                  // Only the text: a re-placed draft keeps its new anchor.
                  comment.id === id ? { ...comment, body: shownBody } : comment,
                ),
              })),
          );
        },
        reanchorComment(id, anchor) {
          const before = get().reviewComments.find(
            (comment) =>
              comment.id === id &&
              comment.status === DraftCommentStatuses.DRAFT,
          );
          if (before === undefined) {
            return false;
          }
          set((state) => ({
            reviewComments: state.reviewComments.map((comment) =>
              comment.id === id && comment.status === DraftCommentStatuses.DRAFT
                ? { ...comment, anchor, collapsed: false }
                : comment,
            ),
          }));
          void landed(
            (gateway) => gateway.reanchorComment(id, anchor),
            () =>
              set((state) => ({
                reviewComments: state.reviewComments.map((comment) =>
                  // Only the anchor this write put there: the body may have been
                  // edited and saved meanwhile.
                  comment.id === id && comment.anchor === anchor
                    ? { ...comment, anchor: before.anchor }
                    : comment,
                ),
              })),
          );
          return true;
        },
        deleteMissingDraft(id) {
          if (get().deletedMissingDrafts.has(id)) {
            return;
          }
          set((state) => ({
            deletedMissingDrafts: new Set([...state.deletedMissingDrafts, id]),
          }));
          void landed(
            (gateway) => gateway.deleteComment(id),
            () =>
              set((state) => {
                const next = new Set(state.deletedMissingDrafts);
                next.delete(id);
                return { deletedMissingDrafts: next };
              }),
          );
        },
        deleteComment(id) {
          const comments = get().reviewComments;
          const index = comments.findIndex(
            (comment) =>
              comment.id === id &&
              comment.status === DraftCommentStatuses.DRAFT,
          );
          const removed = comments[index];
          if (removed === undefined) {
            return;
          }
          set((state) => ({
            reviewComments: state.reviewComments.filter(
              (comment) =>
                comment.id !== id ||
                comment.status === DraftCommentStatuses.SUBMITTED,
            ),
          }));
          void landed(
            (gateway) => gateway.deleteComment(id),
            () =>
              set((state) => {
                const restored = [...state.reviewComments];
                restored.splice(Math.min(index, restored.length), 0, removed);
                return { reviewComments: restored };
              }),
          );
        },
        toggleComment(id) {
          // Collapse is a rendering preference with no operation behind it.
          set((state) => ({
            reviewComments: state.reviewComments.map((comment) =>
              comment.id === id
                ? { ...comment, collapsed: !comment.collapsed }
                : comment,
            ),
          }));
        },
        markCommentsSubmitted(ids) {
          if (ids.length === 0) {
            return;
          }
          const flipped = new Set(ids);
          // The submit route flipped the rows already; this mirrors it.
          set((state) => ({
            reviewComments: state.reviewComments.map((comment) =>
              flipped.has(comment.id)
                ? { ...comment, status: DraftCommentStatuses.SUBMITTED }
                : comment,
            ),
            unplacedDrafts: state.unplacedDrafts.map((draft) => {
              const submitted = flipped.has(draft.id);
              return submitted
                ? { ...draft, status: DraftCommentStatuses.SUBMITTED }
                : draft;
            }),
          }));
        },
        recordSubmittedReview(reviewId) {
          set((state) =>
            state.submittedReviewIds.includes(reviewId)
              ? {}
              : { submittedReviewIds: [...state.submittedReviewIds, reviewId] },
          );
        },
        setOutcome(outcome) {
          const before = get().reviewOutcome;
          set({ reviewOutcome: outcome });
          void landedValue(
            outcomeWrites,
            { subject: OUTCOME_SUBJECT, shown: before, next: outcome },
            (gateway) => gateway.setOutcome(outcome),
            (reviewOutcome) => set({ reviewOutcome }),
          );
        },
        reportWriteFailure(failure) {
          set(
            failure.frozen
              ? { frozen: true, writeError: failure.copy }
              : { writeError: failure.copy },
          );
        },
        clearWriteError() {
          set({ writeError: null });
        },
        trackWrite: (write) => ledger.trackWrite(write),
      },
    };
  });

  return {
    ...api,
    startRead: () => ledger.startRead(),
    applyRead(derive) {
      if (!ledger.isReadCurrent()) {
        ledger.dropRead();
        return false;
      }
      api.setState(derive());
      return true;
    },
    hasPendingWrite: () => ledger.hasPendingWrite(),
    subscribeReadRequests: (listener) => ledger.subscribeReadRequests(listener),
  };
}

/** The dispositions the ids currently hold, an optimistic write's undo. */
function capture(
  dispositions: Record<string, Disposition>,
  ids: readonly string[],
): [string, Disposition | undefined][] {
  return ids.map((id) => [id, dispositions[id]]);
}

/**
 * Put the captured dispositions back, but only where the value this action
 * WROTE is still the one on screen. A newer decision on the same flag owns it
 * now, and restoring over it would leave the screen behind the server.
 */
function restore(
  dispositions: Record<string, Disposition>,
  before: [string, Disposition | undefined][],
  applied: Record<string, Disposition>,
): Record<string, Disposition> {
  const next = { ...dispositions };
  for (const [id, disposition] of before) {
    if (next[id] !== applied[id]) {
      continue;
    }
    if (disposition === undefined) {
      delete next[id];
    } else {
      next[id] = disposition;
    }
  }
  return next;
}
