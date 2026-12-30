import { useCallback, useState } from "react";

import type { ConversationThread } from "../../../types";
import { toggleSet } from "@web/utils/collections";
import { DigestRowKinds, type DigestGroup } from "../../../utils/digest";
import { holdsThread } from "../utils";

/** What the digest has open, keyed by thread and group id so a refetch keeps it. */
export interface DigestDisclosure {
  expandedThreads: ReadonlySet<number>;
  expandedGroups: ReadonlySet<string>;
  shownAllGroups: ReadonlySet<string>;
  toggleThread: (threadId: number) => void;
  toggleGroup: (key: string) => void;
  showAll: (groupId: string) => void;
  /**
   * Opens everything that could hide a thread's row: its detail, its group's
   * show-more cap and a bot group holding it. A row behind any of these never
   * renders, so it could never be landed on.
   */
  revealThread: (threadId: number, digest: readonly DigestGroup[]) => void;
}

export function useDigestDisclosure(
  threads: readonly ConversationThread[] | undefined,
): DigestDisclosure {
  const [choices, setChoices] = useState<ReadonlyMap<number, boolean>>(
    new Map(),
  );
  // Seed each thread once. A resolve or refresh must not hide a focused
  // action or an open reply when the thread's status changes.
  let seeded: Map<number, boolean> | undefined;
  for (const thread of threads ?? []) {
    if (!choices.has(thread.rootCommentId)) {
      seeded ??= new Map(choices);
      seeded.set(
        thread.rootCommentId,
        !thread.isOutdated && !thread.isResolved,
      );
    }
  }
  if (seeded !== undefined) {
    setChoices(seeded);
  }
  const expandedThreads = new Set<number>();
  for (const [id, chosen] of seeded ?? choices) {
    if (chosen) {
      expandedThreads.add(id);
    }
  }
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [shownAllGroups, setShownAllGroups] = useState<ReadonlySet<string>>(
    new Set(),
  );

  // Stable: the landing effect lists it as a dependency.
  const revealThread = useCallback(
    (threadId: number, digest: readonly DigestGroup[]) => {
      setChoices((current) => new Map(current).set(threadId, true));
      for (const group of digest) {
        for (const row of group.rows) {
          if (!holdsThread(row, threadId)) {
            continue;
          }
          setShownAllGroups((current) => new Set(current).add(group.id));
          if (row.kind === DigestRowKinds.BOT_GROUP) {
            setExpandedGroups((current) =>
              new Set(current).add(`${group.id}:${row.author}`),
            );
          }
        }
      }
    },
    [],
  );

  const toggleThread = useCallback((threadId: number) => {
    setChoices((current) => {
      const expand = current.get(threadId) !== true;
      return new Map(current).set(threadId, expand);
    });
  }, []);

  return {
    expandedThreads,
    expandedGroups,
    shownAllGroups,
    toggleThread,
    toggleGroup: (key) =>
      setExpandedGroups((current) => toggleSet(current, key)),
    showAll: (groupId) =>
      setShownAllGroups((current) => new Set(current).add(groupId)),
    revealThread,
  };
}
