import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TranslationKey } from "i18n";
import type { SavedItemTarget } from "types/reviews";

import { useReviewActions } from "../flow/provider";
import { useReviewSessionActions } from "../provider";
import type { SessionWriteFailure, SessionWriteResult } from "../writes";
import { buildSavedItemsQueryOptions } from "./queries";
import type { SavedItemsScope, WireSavedItem } from "./types";
import { findSavedItem } from "./utils";
import { clearSavedItem, setSavedItem } from "./writes";

export interface SavedItemWrite {
  pending: boolean;
  /** Why the last write failed; the next one clears it. */
  failed: TranslationKey | undefined;
  /** Takes the target's item as the one the words about to be written are for. */
  startNote: (target: SavedItemTarget) => void;
  /**
   * Saves the target, and sets its note when one is given. True once both
   * hold. A note another tab changed since `startNote` is left as it is.
   */
  save: (target: SavedItemTarget, note?: string) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
}

const CHANGED_ELSEWHERE: SessionWriteFailure = {
  frozen: false,
  copy: "review.writeError.savedItemChanged",
};

/** One control's writes, one at a time, each starting from the list the last one left. */
export function useSavedItemWrite(
  scope: SavedItemsScope,
  /** True while the control says `failed` itself, so the screen need not. */
  showsFailure: () => boolean = () => false,
): SavedItemWrite {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { trackWrite, reportWriteFailure } = useReviewSessionActions();
  const { announceQuietly } = useReviewActions();
  const { queryKey } = buildSavedItemsQueryOptions(scope);
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  // A create whose reply was lost keeps its id, so trying again cannot save twice.
  const createId = useRef<string>(undefined);
  // The item as its note was started, or as this control last wrote it.
  const known = useRef<WireSavedItem>(undefined);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<TranslationKey>();

  function readItems(): readonly WireSavedItem[] | undefined {
    return client.getQueryData(queryKey)?.items;
  }

  function reportFailure(failure: SessionWriteFailure, unavailable: boolean) {
    setFailed(failure.copy);
    // Losing access takes the control away, and its message with it.
    if (failure.frozen || unavailable || !showsFailure()) {
      reportWriteFailure(failure);
    }
  }

  async function queueWrite<Value>(write: () => Promise<Value>) {
    waiting.current += 1;
    setPending(true);
    const run = () => {
      setFailed(undefined);
      return write();
    };
    const turn = last.current.then(run, run);
    last.current = turn;
    const value = await turn;
    waiting.current -= 1;
    setPending(waiting.current > 0);
    return value;
  }

  /** A failed write may still have landed, so the list is read again before anyone hears of it. */
  async function settle<Value>(
    write: () => Promise<SessionWriteResult<Value>>,
    findLanded: () => Value | undefined,
  ): Promise<Value | undefined> {
    const result = await trackWrite(write);
    if (result.ok) {
      await client.cancelQueries({ queryKey });
      return result.value;
    }

    const { failure } = result;
    const unavailable = failure.copy === "review.saved.unavailable";
    if (unavailable) {
      void client.resetQueries({ queryKey });
    } else {
      await client.refetchQueries({ queryKey });
      const landed = findLanded();
      if (landed !== undefined) {
        return landed;
      }
    }
    reportFailure(failure, unavailable);
    return undefined;
  }

  function storeItem(item: WireSavedItem) {
    known.current = item;
    client.setQueryData(queryKey, (current) => {
      if (current === undefined) {
        return undefined;
      }
      const held = current.items.some(({ id }) => id === item.id);
      const items = held
        ? current.items.map((kept) => (kept.id === item.id ? item : kept))
        : [...current.items, item];
      return { items };
    });
  }

  async function create(target: SavedItemTarget, note: string) {
    const id = (createId.current ??= crypto.randomUUID());
    const body = note ? { target, wording: note } : { target };
    const item = await settle(
      () => setSavedItem(scope, id, body),
      () => findSavedItem(readItems() ?? [], scope, target),
    );
    if (item !== undefined) {
      createId.current = undefined;
      storeItem(item);
    }
    return item;
  }

  async function update({ id, version }: WireSavedItem, note: string) {
    const expected = { expectedVersion: version };
    // Leaving the note out removes the one the item had.
    const body = note ? { ...expected, wording: note } : expected;
    const item = await settle(
      () => setSavedItem(scope, id, body),
      () =>
        readItems()?.find(
          (held) => held.id === id && (held.wording ?? "") === note,
        ),
    );
    if (item !== undefined) {
      storeItem(item);
    }
    return item;
  }

  function startNote(target: SavedItemTarget) {
    known.current = findSavedItem(readItems() ?? [], scope, target);
  }

  function save(target: SavedItemTarget, note?: string) {
    return queueWrite(async () => {
      const items = readItems();
      // Leaving the page drops the list before a queued write runs.
      const held = items ? findSavedItem(items, scope, target) : known.current;
      const changedElsewhere =
        held !== undefined && held.version !== known.current?.version;
      const overwrites = note !== undefined && note !== (held?.wording ?? "");
      if (changedElsewhere && overwrites) {
        reportFailure(CHANGED_ELSEWHERE, false);
        return false;
      }

      const item = held ?? (await create(target, note ?? ""));
      if (item === undefined) {
        return false;
      }

      const noted = note === undefined || note === (item.wording ?? "");
      const updated = noted ? item : await update(item, note);
      if (updated === undefined) {
        return false;
      }
      if (updated !== held) {
        announceQuietly(t("review.saved.title"));
      }
      return true;
    });
  }

  function remove(id: string) {
    return queueWrite(async () => {
      const item = readItems()?.find((held) => held.id === id);
      if (item === undefined) {
        return true;
      }
      const expected = { expectedVersion: item.version };
      const cleared = await settle(
        () => clearSavedItem(scope, id, expected),
        () => {
          const items = readItems();
          const gone = items?.every((held) => held.id !== id);
          return gone ? { version: item.version } : undefined;
        },
      );
      if (cleared === undefined) {
        return false;
      }

      client.setQueryData(queryKey, (current) =>
        current === undefined
          ? undefined
          : { items: current.items.filter((held) => held.id !== id) },
      );
      announceQuietly(t("review.saved.removed"));
      return true;
    });
  }

  return { pending, failed, startNote, save, remove };
}
