import { useTranslation } from "react-i18next";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { isSuppressedSingleKey } from "@web/utils/single-key-shortcuts";

import { Button } from "@web/components/Button";
import { useCommittedRef } from "@web/hooks/useCommittedRef";
import type { DigestThreadRow } from "../../../utils/digest";
import { ThreadPlacementKinds } from "../../../utils/anchor";
import rowStyles from "../../../rows.module.scss";
import type { ThreadComposerWiring } from "../../../wiring";
import { RevisionJumpAction } from "../RevisionJumpAction";
import { buildThreadMentionSource } from "../../../utils/mentions";
import { NO_OWN_REVIEWS, postdatesBrief } from "../../../utils/postdate";
import { buildQuoteBlock } from "../../../utils/quote";
import { ReplyComposer } from "./ReplyComposer";
import { ThreadComment } from "./ThreadComment";
import { ThreadResolveAction } from "./ThreadResolveAction";
import { useResolveButtonFocus } from "./useResolveButtonFocus";
import { useThreadResolution } from "./useThreadResolution";

export interface ThreadDetailProps {
  row: DigestThreadRow;
  jumpToChunk: (
    chunkId: string,
    target?: { rowId: string; threadId: number },
  ) => void;
  composer: ThreadComposerWiring;
  /** True when the detail already renders AT its chunk (inline). */
  hideJump?: boolean;
}

export function ThreadDetail({
  row,
  jumpToChunk,
  composer,
  hideJump = false,
}: ThreadDetailProps) {
  const { t } = useTranslation();
  const { thread, placement } = row;
  const ownReviewIds = row.ownReviewIds ?? NO_OWN_REVIEWS;
  // This detail is the nearest common ancestor of the flow's two consumers:
  // the standalone action below and the composer's Reply & resolve leg.
  const resolution = useThreadResolution({
    threadId: thread.rootCommentId,
    isResolved: thread.isResolved,
    resolution: composer.resolution,
  });
  // The standalone control's node is the composer's focus rescue target.
  // This detail is the only place that knows both controls exist.
  const { exposeButton, focusResolveAction } = useResolveButtonFocus();
  const resolveErrorId = `${useId()}-resolve-error`;
  const resolveAction = resolution.available ? (
    <ThreadResolveAction
      errorId={resolution.error === null ? undefined : resolveErrorId}
      exposeButton={exposeButton}
      pending={resolution.pending}
      resolved={thread.isResolved}
      onToggle={resolution.toggle}
    />
  ) : null;
  // The button quotes the selection when one lives inside THIS detail, else
  // the whole comment; `R` requires a selection. Nonce-triggered so quoting
  // the same text twice appends twice.
  const detailRef = useRef<HTMLDivElement | null>(null);
  const [quote, setQuote] = useState<
    { block: string; nonce: number } | undefined
  >(undefined);
  const pushQuote = (text: string) => {
    if (text.trim() === "") {
      return;
    }
    setQuote((current) => ({
      block: buildQuoteBlock(text),
      nonce: (current?.nonce ?? 0) + 1,
    }));
  };
  const readOnly = composer.readOnlyReason !== undefined;
  // Both ends must sit inside THIS detail: an anchored-inside selection
  // dragged past the thread would otherwise quote unrelated page content
  // (and chrome like action labels) into the reply.
  const readSelectionInsideDetail = (): string | null => {
    const selection = window.getSelection();
    if (
      readOnly ||
      selection === null ||
      selection.isCollapsed ||
      !detailRef.current?.contains(selection.anchorNode) ||
      !detailRef.current?.contains(selection.focusNode)
    ) {
      return null;
    }
    return selection.toString();
  };
  const selectionRef = useCommittedRef(readSelectionInsideDetail);
  const buildQuote = (body: string) =>
    readOnly ? undefined : () => pushQuote(readSelectionInsideDetail() ?? body);
  const [rootEntry, ...replyEntries] = thread.comments.map((comment) => ({
    comment,
    afterBrief: postdatesBrief(comment, row.briefGeneratedAt, ownReviewIds),
    quote: buildQuote(comment.body),
  }));
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== "r" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      ) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "TEXTAREA" ||
          target.tagName === "INPUT" ||
          target.isContentEditable)
      ) {
        return;
      }
      // An open modal owns the keyboard. R must not act behind it.
      if (document.querySelector('[aria-modal="true"]') !== null) {
        return;
      }
      if (isSuppressedSingleKey(event)) {
        return;
      }
      // Containment scopes the shortcut: with the same thread rendered inline
      // AND in the section, only the detail holding the selection reacts.
      const text = selectionRef.current();
      if (text === null || text.trim() === "") {
        return;
      }
      event.preventDefault();
      setQuote((current) => ({
        block: buildQuoteBlock(text),
        nonce: (current?.nonce ?? 0) + 1,
      }));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectionRef]);
  const mentionSource = useMemo(
    () => buildThreadMentionSource(thread, composer.mentionSource),
    [composer.mentionSource, thread],
  );
  // The parser guarantees a root comment; guard anyway rather than render a
  // self-opening href="".
  const rootCommentUrl = thread.comments[0]?.url;
  const showJump =
    !hideJump &&
    (placement.kind === ThreadPlacementKinds.CHUNK ||
      placement.kind === ThreadPlacementKinds.FILE_HEADER);
  const jumpToPlacedThread = () => {
    if (placement.kind === ThreadPlacementKinds.FILE_HEADER) {
      jumpToChunk(placement.chunkId);
      return;
    }
    if (placement.kind !== ThreadPlacementKinds.CHUNK) {
      return;
    }
    jumpToChunk(placement.chunkId, {
      rowId: placement.rowId,
      threadId: thread.rootCommentId,
    });
  };
  return (
    <div className={rowStyles["detail"]} ref={detailRef}>
      {rootEntry === undefined ? null : (
        <ThreadComment
          afterBrief={rootEntry.afterBrief}
          comment={rootEntry.comment}
          filePath={thread.path}
          quote={rootEntry.quote}
        />
      )}
      {replyEntries.length > 0 ? (
        <div className={rowStyles["replies"]} data-testid="thread-replies">
          {replyEntries.map((entry) => (
            <ThreadComment
              afterBrief={entry.afterBrief}
              comment={entry.comment}
              filePath={thread.path}
              key={entry.comment.commentId}
              quote={entry.quote}
            />
          ))}
        </div>
      ) : null}
      {thread.hasMoreComments ? (
        <p className={rowStyles["note"]}>{t("conversation.longerThread")}</p>
      ) : null}
      <div className={rowStyles["threadActions"]}>
        {showJump ? (
          <Button variant="quiet" onClick={jumpToPlacedThread}>
            {t("conversation.jumpToComment")}
          </Button>
        ) : null}
        <RevisionJumpAction jump={composer.revisionJump} thread={thread} />
        {/* AccessibleLink under as="a" announces the new tab itself. */}
        {rootCommentUrl !== undefined ? (
          <Button as="a" href={rootCommentUrl} target="_blank" variant="quiet">
            {t("conversation.viewOnGithub")}
          </Button>
        ) : null}
        {readOnly ? (
          <>
            <p className={rowStyles["note"]}>{composer.readOnlyReason}</p>
            {resolveAction === null ? null : (
              <div className={rowStyles["detailActions"]}>{resolveAction}</div>
            )}
          </>
        ) : (
          <ReplyComposer
            leadingAction={resolveAction}
            mentionSource={mentionSource}
            quote={quote}
            onPosted={composer.onPosted}
            post={composer.post}
            // The combo closes an open thread. Never offered on a resolved one
            // (Unresolve is that thread's action) nor without the capability.
            resolveAfterPost={
              resolution.available && !thread.isResolved
                ? resolution.resolveAfterReply
                : undefined
            }
            // Focus destination when the combo button retires mid-flow: the
            // standalone control is mounted for the whole combo (both outcomes
            // leave it on screen), and on a partial it IS the retry path.
            focusResolveAction={focusResolveAction}
            threadId={thread.rootCommentId}
          />
        )}
      </div>
      {resolution.error === null ? null : (
        <p className={rowStyles["error"]} id={resolveErrorId} role="alert">
          {resolution.error}
        </p>
      )}
    </div>
  );
}
