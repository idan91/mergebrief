import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  buildTriggerConditionPullsQueryOptions,
  buildTriggerConditionsTryQueryOptions,
  type TrialRequest,
} from "../../../../queries";
import type { TriggerConditionsDraft } from "../types";
import type { PullButtonView } from "./types";
import {
  describeTrial,
  describeTrialBlock,
  encodeTrialDraft,
  findTrialBlock,
  findTriedPull,
  isSameTrial,
  labelPulls,
  readTrialMarks,
} from "./utils";

export interface TrialOptions {
  /** Its sub-tab is the one shown; the pull requests are read only then. */
  readonly shown: boolean;
  readonly draft: TriggerConditionsDraft;
}

/**
 * Try a pull request: the pull requests pushed most recently, the one
 * pressed, and its answer for the draft it was pressed with. Each press reads
 * GitHub, so a try runs only on a press; once the draft moves on, the answer
 * and the rows' marks give way to a line saying so.
 */
export function useTrial({ shown, draft }: TrialOptions) {
  const { t } = useTranslation();
  const pullsQuery = useQuery({
    ...buildTriggerConditionPullsQueryOptions(),
    enabled: shown,
  });
  const [trial, setTrial] = useState<TrialRequest | undefined>(undefined);
  const tryQuery = useQuery(buildTriggerConditionsTryQueryOptions(trial));

  const encoded = encodeTrialDraft(draft);
  const block = findTrialBlock(draft, encoded);
  const pulls =
    pullsQuery.data === undefined
      ? undefined
      : labelPulls(t, pullsQuery.data.pulls);
  const tried =
    trial === undefined ? undefined : findTriedPull(t, pulls ?? [], trial);
  const current = trial !== undefined && trial.draft === encoded;
  // A failed try keeps the last answer's data; it shows no marks under the failure.
  const answered = current && !tryQuery.isFetching && tryQuery.error === null;
  const answer = answered ? tryQuery.data : undefined;

  function press(pull: PullButtonView): void {
    if (block !== undefined) {
      return;
    }
    const next = {
      repoId: pull.repoId,
      prNumber: pull.prNumber,
      draft: encoded,
    };
    const repeated = trial !== undefined && isSameTrial(trial, next);
    if (repeated) {
      // A press while its try is out would drop that read and send another.
      if (!tryQuery.isFetching) {
        void tryQuery.refetch();
      }
      return;
    }
    setTrial(next);
  }

  const pullsUnread = pullsQuery.data === undefined;
  const marks =
    answer === undefined || tried === undefined
      ? undefined
      : readTrialMarks(t, answer, tried.label);

  return {
    pulls,
    pullsLoading: pullsUnread && !pullsQuery.isError,
    pullsFailed: pullsUnread && pullsQuery.isError,
    pullsRetrying: pullsQuery.isFetching,
    retryPulls: () => {
      void pullsQuery.refetch();
    },
    /** The button last pressed, shown pressed. */
    pressedKey: tried?.key,
    /** Why the draft cannot be tried as it stands. */
    blocked: describeTrialBlock(t, block),
    report:
      tried === undefined
        ? undefined
        : describeTrial(t, tried, {
            current,
            fetching: tryQuery.isFetching,
            error: tryQuery.error,
            answer,
          }),
    /** What a push to the pull request tried would do now, while the answer shown matches the draft. */
    outcome: answer?.outcome,
    /** Each row's mark, while the answer shown matches the draft. */
    marks,
    press,
  };
}
