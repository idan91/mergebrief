import type { TFunction } from "i18next";

/** The two server-derived booleans the state reads (a `PrSummary` slice). */
export interface OwnDraftSource {
  /** GitHub draft state, mirrored from the PR row. */
  readonly draft: boolean;
  /** Server-derived per request; the author login never crosses the wire. */
  readonly viewerIsAuthor: boolean;
}

export function isOwnDraft(view: OwnDraftSource): boolean {
  return view.draft && view.viewerIsAuthor;
}

/** The instance draft-policy slice the notice reads (a `DraftPolicySummary`). */
export interface DraftPolicyNoticeSource {
  readonly debounceSeconds?: number;
}

/** Shown to the draft's own author only; the wait it states is the configured one. */
export function draftPolicyNotice(
  t: TFunction,
  policy: DraftPolicyNoticeSource | undefined,
  view: OwnDraftSource,
): string | undefined {
  if (policy === undefined || !isOwnDraft(view)) {
    return undefined;
  }
  if (policy.debounceSeconds !== undefined) {
    // "can take up to" is an upper bound, deliberately: the FE cannot tell a
    // damped regeneration from a first or review-triggered one, which fires on
    // the normal window.
    return t("pulls.ownDraft.damped", {
      window: formatWindow(t, policy.debounceSeconds),
    });
  }
  return undefined;
}

/** "about a minute" under 2 minutes, else "about N minutes" (rounded). */
function formatWindow(t: TFunction, seconds: number): string {
  if (seconds < 120) {
    return t("pulls.ownDraft.windowMinute");
  }
  return t("pulls.ownDraft.windowMinutes", {
    count: Math.round(seconds / 60),
  });
}
