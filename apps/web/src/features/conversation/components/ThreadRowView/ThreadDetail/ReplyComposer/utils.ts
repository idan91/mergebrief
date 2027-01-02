// Unsent reply text, keyed per thread root comment id, for the life of the
// tab. A reply is a plain external write, so nothing here is ever sent to our
// server; sessionStorage is the whole persistence story.
const KEY_PREFIX = "mergebrief.replyDraft.";

type ReplyDraftListener = (threadId: number, body: string) => void;
const draftListeners = new Set<ReplyDraftListener>();

/** Hears every write to the thread's draft, so its reply boxes never disagree. */
export function subscribeReplyDraft(
  threadId: number,
  onWrite: (body: string) => void,
): () => void {
  const listener: ReplyDraftListener = (writtenThreadId, body) => {
    if (writtenThreadId === threadId) {
      onWrite(body);
    }
  };
  draftListeners.add(listener);
  return () => {
    draftListeners.delete(listener);
  };
}

const sendingThreadIds = new Set<number>();

/** False when another of the thread's reply boxes is already sending. */
export function claimReplySend(threadId: number): boolean {
  if (sendingThreadIds.has(threadId)) {
    return false;
  }
  sendingThreadIds.add(threadId);
  return true;
}

export function releaseReplySend(threadId: number): void {
  sendingThreadIds.delete(threadId);
}

export function readReplyDraft(threadId: number): string {
  try {
    return sessionStorage.getItem(`${KEY_PREFIX}${threadId}`) ?? "";
  } catch {
    // Storage denied (private mode, blocked cookies) or no window at all:
    // in-memory only beats refusing to render the composer.
    return "";
  }
}

export function writeReplyDraft(threadId: number, body: string): void {
  try {
    const key = `${KEY_PREFIX}${threadId}`;
    if (body === "") {
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(key, body);
    }
  } catch {
    // Best-effort, exactly like the read: never a user-visible failure.
  }
  for (const listener of draftListeners) {
    listener(threadId, body);
  }
}
