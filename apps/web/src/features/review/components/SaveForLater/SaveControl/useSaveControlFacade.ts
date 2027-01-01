import { useEffect, useRef, useState } from "react";
import type { SavedItemTarget } from "types/reviews";

import { useCommittedRef } from "@web/hooks/useCommittedRef";
import type { SavedItemsScope } from "../../../session/saved-items/types";
import { useSavedItems } from "../../../session/saved-items/useSavedItems";
import { useSavedItemWrite } from "../../../session/saved-items/useSavedItemWrite";
import { findSavedItem } from "../../../session/saved-items/utils";

export interface SaveControlFacadeParams {
  scope: SavedItemsScope;
  target: SavedItemTarget;
  readOnly: boolean;
}

export function useSaveControlFacade({
  scope,
  target,
  readOnly,
}: SaveControlFacadeParams) {
  const { items, loading } = useSavedItems(scope);
  const panelOpen = useRef(false);
  const {
    pending,
    failed,
    startNote,
    save,
    remove: removeItem,
  } = useSavedItemWrite(scope, () => panelOpen.current);
  const item = items ? findSavedItem(items, scope, target) : undefined;
  // Undefined while the field holds what is stored.
  const [draft, setDraft] = useState<string>();
  const latestDraft = useCommittedRef(draft);
  const [removing, setRemoving] = useState(false);
  const note = draft ?? item?.wording ?? "";
  const readable = loading || items !== undefined || draft !== undefined;
  const writable = !readOnly || item !== undefined || draft !== undefined;

  function setNote(text: string) {
    if (draft === undefined) {
      startNote(target);
    }
    setDraft(text);
  }

  async function saveNote(text: string): Promise<boolean> {
    const done = await save(target, text.trim());
    if (done) {
      // Words typed while this was out are not saved yet.
      setDraft((current) => (current === text ? undefined : current));
    }
    return done;
  }

  function openPanel() {
    panelOpen.current = true;
    if (item === undefined && !readOnly) {
      void save(target);
    }
  }

  /** Closing keeps the note, however the panel closed. */
  function closePanel() {
    panelOpen.current = false;
    const text = latestDraft.current;
    if (text === undefined || readOnly) {
      return;
    }
    const nothingToKeep = item === undefined && !pending && text.trim() === "";
    if (nothingToKeep) {
      setDraft(undefined);
      return;
    }
    void saveNote(text);
  }

  /** Resolves true once the item and its note are stored, so the panel can close. */
  async function submit(): Promise<boolean> {
    // A save behind a removal would bring the item back.
    if (removing) {
      return false;
    }
    // Told that it changed elsewhere, the reviewer chose these words.
    if (failed === "review.writeError.savedItemChanged") {
      startNote(target);
    }
    return saveNote(note);
  }

  async function remove(): Promise<boolean> {
    if (item === undefined) {
      return false;
    }
    const text = draft;
    setDraft(undefined);
    setRemoving(true);
    const done = await removeItem(item.id);
    setRemoving(false);
    if (!done) {
      setDraft(text);
    }
    return done;
  }

  const latestClosePanel = useCommittedRef(closePanel);
  // A card can leave the page with its panel open and words in the field.
  useEffect(() => () => latestClosePanel.current(), [latestClosePanel]);

  return {
    shown: readable && writable,
    loading,
    saved: item !== undefined,
    pending,
    removing,
    failed,
    note,
    setNote,
    openPanel,
    closePanel,
    submit,
    remove,
  };
}
