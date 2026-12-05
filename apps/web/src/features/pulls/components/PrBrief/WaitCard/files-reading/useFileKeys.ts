import { useEffect, type RefObject } from "react";

import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { isInsideMenuOrDialog } from "@web/utils/overlay-target";
import {
  isSuppressedSingleKey,
  readShortcutKey,
} from "@web/utils/single-key-shortcuts";
import { isTypingTarget } from "@web/utils/typingTarget";
import type { ChangedFile } from "../changed-files/types";
import {
  DIFF_VIEW_KEY,
  FILTER_FOCUS_KEY,
  NEXT_FILE_KEY,
  PREVIOUS_FILE_KEY,
} from "./consts";
import { focusFirstShown, stepFile } from "./utils";

export interface FileKeysInput {
  /** The shown files, in the order the keys step through them. */
  files: readonly ChangedFile[];
  current: string | undefined;
  onShowFile: (path: string) => void;
  onToggleView: () => void;
  /** False while the page has no view to switch: no files yet, or a narrow list. */
  canSwitchView: boolean;
  /** Every filter field the page holds; the one on screen takes the focus key. */
  filterRefs: readonly RefObject<HTMLInputElement | null>[];
}

const STEP_BY_KEY: Readonly<Record<string, number>> = {
  [NEXT_FILE_KEY]: 1,
  [PREVIOUS_FILE_KEY]: -1,
};

function isPageKey(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return false;
  }
  if (isTypingTarget(event.target) || isInsideMenuOrDialog(event.target)) {
    return false;
  }
  return !isSuppressedSingleKey(event);
}

/**
 * The page's keys while files are listed: one focuses the filter, two step to
 * the next and the previous shown file, one switches the diff view. A key typed into a field, pressed
 * with a modifier, inside a menu or dialog, or with single-key shortcuts off
 * is left alone.
 */
export function useFileKeys(input: FileKeysInput): void {
  const inputRef = useCommittedRef(input);

  useEffect(() => {
    function pressKey(event: KeyboardEvent): void {
      if (!isPageKey(event)) {
        return;
      }
      const {
        files,
        current,
        onShowFile,
        onToggleView,
        canSwitchView,
        filterRefs,
      } = inputRef.current;
      const key = readShortcutKey(event);
      if (key === FILTER_FOCUS_KEY) {
        // With no field on the page the key is the browser's, its quick find included.
        if (focusFirstShown(filterRefs.map((fieldRef) => fieldRef.current))) {
          event.preventDefault();
        }
        return;
      }
      if (key === DIFF_VIEW_KEY) {
        // With no view to switch the key is the browser's, as the filter key is.
        if (!canSwitchView) {
          return;
        }
        event.preventDefault();
        // A held key would rebuild every open table on each repeat.
        if (!event.repeat) {
          onToggleView();
        }
        return;
      }
      const step = Object.hasOwn(STEP_BY_KEY, key)
        ? STEP_BY_KEY[key]
        : undefined;
      const target =
        step === undefined ? undefined : stepFile(files, current, step);
      if (target !== undefined) {
        event.preventDefault();
        onShowFile(target);
      }
    }
    window.addEventListener("keydown", pressKey);
    return () => window.removeEventListener("keydown", pressKey);
  }, [inputRef]);
}
