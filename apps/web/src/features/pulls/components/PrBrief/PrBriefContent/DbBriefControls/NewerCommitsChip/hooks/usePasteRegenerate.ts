import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { Mutable } from "types/utils";

import { useAnnouncer } from "@web/hooks/useAnnouncer";
import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { buildGithubPullUrl } from "@web/utils/github-pull-url";
import { generateBriefViaApi } from "../../../../../../../brief/queries";
import { briefErrorDetail } from "../../../../../../../brief/model";
import { buildPrMetaQueryOptions } from "../../../../../../queries";
import type { PrSummary } from "../../../../../../types";
import { useArrivalAnnouncement } from "../../../../../../hooks/regenerate-brief/useArrivalAnnouncement";
import {
  buildPullRequestKey,
  type PullRequestKey,
} from "../../../../../../utils/pull-request-key";
import type { PasteRun } from "../types";

export interface PasteRegenerate extends PasteRun {
  /** The last paste outcome, for the controls' persistent live region. */
  readonly announcement: string;
}

/** One paste, as it was asked for: the page may show another pull request by its answer. */
interface PastedRun {
  readonly url: string;
  readonly repoId: string;
  readonly prNumber: number;
  readonly pullRequest: PullRequestKey;
}

/**
 * A url row's run goes through the paste path with the pull request's own
 * URL; an installation row gets no trigger. Every outcome, the arrival of
 * the brief it asked for included, lands in a region that outlives the
 * chip, and the meta re-reads once the request settles so the queued
 * generation shows. A paste briefs the base and head GitHub names, so it has
 * arrived once that span is briefed and GitHub is not ahead of it.
 */
export function usePasteRegenerate(
  meta: PrSummary,
  repoId: string,
  prNumber: number,
): PasteRegenerate {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { announce, text: announcement } = useAnnouncer();
  const githubSpanBriefed = meta.briefAvailable && !meta.behind;
  const pullRequest = buildPullRequestKey(repoId, prNumber);
  const shownPullRequest = useCommittedRef(pullRequest);
  const markQueued = useArrivalAnnouncement(
    pullRequest,
    {
      arrived: githubSpanBriefed,
      notice: "pulls.newerCommits.announce.arrived",
    },
    announce,
  );
  function announceFor(run: PastedRun, text: string): void {
    if (shownPullRequest.current === run.pullRequest) {
      announce(text);
    }
  }
  const regenerate = useMutation({
    mutationFn: (run: PastedRun) => generateBriefViaApi(run.url),
    onSuccess: (_queued, run) => {
      markQueued(run.pullRequest);
      announceFor(run, t("pulls.newerCommits.announce.queued"));
    },
    onError: (caught, run) => announceFor(run, briefErrorDetail(t, caught)),
    onSettled: (_queued, _caught, run) =>
      queryClient.invalidateQueries({
        queryKey: buildPrMetaQueryOptions(run.repoId, run.prNumber).queryKey,
      }),
  });
  const ranHere = regenerate.variables?.pullRequest === pullRequest;

  const paste: Mutable<PasteRegenerate> = {
    announcement,
    pending: ranHere && regenerate.isPending,
  };
  if (ranHere && regenerate.isError) {
    paste.failure = briefErrorDetail(t, regenerate.error);
  }
  const url = buildGithubPullUrl(meta.repoSlug, prNumber);
  const pasteable = url !== undefined && !meta.appInstalled;
  if (pasteable) {
    paste.trigger = () =>
      regenerate.mutate({ url, repoId, prNumber, pullRequest });
  }
  return paste;
}
