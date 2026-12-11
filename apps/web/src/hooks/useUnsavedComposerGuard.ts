import type { TranslationKey } from "i18n";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useBlocker } from "@tanstack/react-router";

// Written only in effects, so the module singleton is safe under SSR.
const unsavedComposers = new Set<string>();

// Written only from a click, so the module singleton is safe under SSR.
let leaveAsked = false;

export function hasUnsavedComposerText(): boolean {
  return unsavedComposers.size > 0;
}

/**
 * The page sends this tab away on purpose, as a sign-in in this tab does,
 * after saying what is lost: the browser's leave prompt would only repeat
 * it. A page shown again from the back-forward cache asks again.
 */
export function allowPageLeave(): void {
  leaveAsked = true;
  window.addEventListener(
    "pageshow",
    () => {
      leaveAsked = false;
    },
    { once: true },
  );
}

/** Whether a hard navigation now would destroy unsaved text, so the browser asks first. */
export function shouldPromptOnLeave(): boolean {
  return !leaveAsked && unsavedComposers.size > 0;
}

/**
 * Only text a navigation would destroy registers: reply drafts persist as
 * they are typed and must not.
 */
export function useUnsavedComposerText(id: string, unsaved: boolean): void {
  useEffect(() => {
    if (unsaved) {
      unsavedComposers.add(id);
    } else {
      unsavedComposers.delete(id);
    }
    return () => {
      unsavedComposers.delete(id);
    };
  }, [id, unsaved]);
}

/**
 * Blocks in-app navigation behind a confirm while any composer holds
 * never-saved text, and arms beforeunload for hard navigations.
 * `promptKey` names what the page would lose.
 */
export function useUnsavedComposerBlocker(
  promptKey: TranslationKey = "shell.unsavedCommentLeavePrompt",
): void {
  const { t } = useTranslation();
  useBlocker({
    shouldBlockFn: ({ current, next }) => {
      // A same-path search change (view toggles, revision pins, URL
      // normalization) is not leaving the page and must not prompt.
      if (current.pathname === next.pathname) {
        return false;
      }
      if (unsavedComposers.size === 0) {
        return false;
      }
      return !window.confirm(t(promptKey));
    },
    enableBeforeUnload: shouldPromptOnLeave,
  });
}
