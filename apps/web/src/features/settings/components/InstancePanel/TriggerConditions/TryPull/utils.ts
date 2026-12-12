import {
  ApiErrorCodes,
  TriggerConditionsTryBounds,
  type TriggerConditionsPullView,
} from "contract";
import type { TranslationKey } from "i18n";
import type { TFunction } from "i18next";

import { ApiError } from "@web/data/apiFetch";
import { describeUnmetReasons } from "@web/utils/unmet-conditions";
import type { TrialRequest } from "../../../../queries";
import type { TriedPull } from "../../../../types";
import { INSTANCE_CONDITION_KINDS } from "../consts";
import {
  findConditionFaults,
  hasFaults,
  writeStoredBlock,
} from "../stored-block";
import type {
  InstanceConditionKind,
  TrialMark,
  TriggerConditionsDraft,
} from "../types";
import { BLOCK_KEYS, OUTCOME_KEYS, REASON_SEPARATOR } from "./consts";
import {
  TrialBlocks,
  type PullButtonView,
  type TrialBlock,
  type TrialReport,
  type TrialStanding,
} from "./types";

const SLUG_SEPARATOR = "/";

function keyPull(repoId: string, prNumber: number): string {
  return `${repoId}#${String(prNumber)}`;
}

function nameRepo(slug: string): string {
  return slug.slice(slug.indexOf(SLUG_SEPARATOR) + 1);
}

/** Each repository's shortest name that no other listed repository shares: its own name, else `owner/name`. */
function nameRepos(
  pulls: readonly TriggerConditionsPullView[],
): Map<string, string> {
  const slugs = new Map<string, string>();
  for (const pull of pulls) {
    if (pull.repoSlug !== null) {
      slugs.set(pull.repoId, pull.repoSlug);
    }
  }
  const counts = new Map<string, number>();
  for (const slug of slugs.values()) {
    const name = nameRepo(slug);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const names = new Map<string, string>();
  for (const [repoId, slug] of slugs) {
    const name = nameRepo(slug);
    names.set(repoId, counts.get(name) === 1 ? name : slug);
  }
  return names;
}

/**
 * One button per pull request, `#number` alone while they all come from one
 * repository and with the repository's name once they do not. A repository
 * whose name no event filled yet keeps the number alone.
 */
export function labelPulls(
  t: TFunction,
  pulls: readonly TriggerConditionsPullView[],
): PullButtonView[] {
  const oneRepository = new Set(pulls.map((pull) => pull.repoId)).size <= 1;
  const names = oneRepository ? new Map<string, string>() : nameRepos(pulls);
  return pulls.map((pull) => {
    const repo = names.get(pull.repoId);
    const label =
      repo === undefined
        ? t("instance.triggerConditions.try.pull", { number: pull.prNumber })
        : t("instance.triggerConditions.try.pullIn", {
            repo,
            number: pull.prNumber,
          });
    return {
      key: keyPull(pull.repoId, pull.prNumber),
      repoId: pull.repoId,
      prNumber: pull.prNumber,
      label,
      title: pull.title ?? undefined,
    };
  });
}

/** The draft as the JSON text the try's query carries. */
export function encodeTrialDraft(draft: TriggerConditionsDraft): string {
  return JSON.stringify(writeStoredBlock(draft));
}

/** Why the draft cannot be tried as it stands, or nothing when it can. */
export function findTrialBlock(
  draft: TriggerConditionsDraft,
  encoded: string,
): TrialBlock | undefined {
  if (hasFaults(findConditionFaults(draft))) {
    return TrialBlocks.FAULTY;
  }
  if (encoded.length > TriggerConditionsTryBounds.DRAFT_MAX_LENGTH) {
    return TrialBlocks.TOO_LONG;
  }
  return undefined;
}

export function describeTrialBlock(
  t: TFunction,
  block: TrialBlock | undefined,
): string | undefined {
  return block === undefined ? undefined : t(BLOCK_KEYS[block]);
}

export function isSameTrial(left: TrialRequest, right: TrialRequest): boolean {
  return (
    left.repoId === right.repoId &&
    left.prNumber === right.prNumber &&
    left.draft === right.draft
  );
}

/** The button the trial was pressed on, or one made from its number when the list no longer holds it. */
export function findTriedPull(
  t: TFunction,
  pulls: readonly PullButtonView[],
  trial: TrialRequest,
): PullButtonView {
  const key = keyPull(trial.repoId, trial.prNumber);
  return (
    pulls.find((pull) => pull.key === key) ?? {
      key,
      repoId: trial.repoId,
      prNumber: trial.prNumber,
      label: t("instance.triggerConditions.try.pull", {
        number: trial.prNumber,
      }),
      title: undefined,
    }
  );
}

function isInstanceKind(kind: string): kind is InstanceConditionKind {
  return INSTANCE_CONDITION_KINDS.some((member) => member === kind);
}

/** Each row's mark for the pull request tried; a kind no row shows, such as Only on Generate's, has none. */
export function readTrialMarks(
  t: TFunction,
  tried: TriedPull,
  pull: string,
): Map<InstanceConditionKind, TrialMark> {
  const marks = new Map<InstanceConditionKind, TrialMark>();
  for (const condition of tried.conditions) {
    if (!isInstanceKind(condition.kind)) {
      continue;
    }
    if (condition.met) {
      marks.set(condition.kind, {
        met: true,
        label: t("instance.triggerConditions.try.mark.met", { pull }),
        line: undefined,
      });
      continue;
    }
    const reasons = condition.unmet.flatMap((unmet) =>
      describeUnmetReasons(t, unmet),
    );
    marks.set(condition.kind, {
      met: false,
      label: t("instance.triggerConditions.try.mark.held", { pull }),
      line:
        reasons.length === 0
          ? t("instance.triggerConditions.try.heldNoReason")
          : reasons.join(REASON_SEPARATOR),
    });
  }
  return marks;
}

function pickFailureKey(error: unknown): TranslationKey {
  if (!(error instanceof ApiError)) {
    return "instance.triggerConditions.try.failure.other";
  }
  if (error.code === ApiErrorCodes.TRIGGER_CONDITIONS_INVALID) {
    return "instance.triggerConditions.try.failure.refused";
  }
  if (error.code === ApiErrorCodes.NOT_FOUND) {
    return "instance.triggerConditions.try.failure.gone";
  }
  return "instance.triggerConditions.try.failure.other";
}

/**
 * What the area under the buttons says about the pull request pressed: in
 * flight, failed, moved on from by the draft, or its verdict. A try the draft
 * has moved on from says so rather than show an answer for other conditions.
 */
export function describeTrial(
  t: TFunction,
  pull: PullButtonView,
  standing: TrialStanding,
): TrialReport {
  const named = { pull: pull.label };
  if (!standing.current) {
    return {
      status: t("instance.triggerConditions.try.changed", named),
      result: undefined,
    };
  }
  if (standing.fetching) {
    return {
      status: t("instance.triggerConditions.try.trying", named),
      result: undefined,
    };
  }
  if (standing.error !== null) {
    return {
      status: t(pickFailureKey(standing.error), named),
      result: undefined,
    };
  }
  if (standing.answer === undefined) {
    return { status: undefined, result: undefined };
  }
  return {
    status: undefined,
    result: {
      label: pull.label,
      title: pull.title,
      verdict: t(OUTCOME_KEYS[standing.answer.outcome]),
    },
  };
}
