import type { TranslationKey } from "i18n";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useBlocker } from "@tanstack/react-router";

// Written only in effects, so the module singleton is safe under SSR.
const unsavedComposers = new Set<string>();

// Written only from a click, a beforeunload and a flow's end, so the module singleton is safe under SSR.
let leaveAllowedFor: ReadonlySet<string> = new Set();

export function hasUnsavedComposerText(): boolean {
  return unsavedComposers.size > 0;
}

/**
 * The page sends this tab away on purpose, as a sign-in in this tab does,
 * after saying the change it holds is lost: the browser's leave prompt would
 * only repeat it for `ids`, the registrations holding that change. Other
 * unsaved text still asks. The lift holds until the next `beforeunload`
 * reads it, however late the browser fires it, or until `endPageLeave`, so a
 * navigation stopped before it left asks next time.
 */
export function allowPageLeave(ids: readonly string[]): void {
  leaveAllowedFor = new Set(ids);
}

/** The flow that lifted the leave prompt ended without leaving: unsaved text asks again. */
export function endPageLeave(): void {
  leaveAllowedFor = new Set();
}

/**
 * Whether a hard navigation now would destroy unsaved text, so the browser
 * asks first. `beforeunload` reads it once per leave (a page mounts one
 * blocker), and the read uses up a lift.
 */
export function shouldPromptOnLeave(): boolean {
  const allowed = leaveAllowedFor;
  leaveAllowedFor = new Set();
  return [...unsavedComposers].some((id) => !allowed.has(id));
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
