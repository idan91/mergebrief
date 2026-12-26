import { useQuery } from "@tanstack/react-query";
import type { RepoView } from "contract";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { buildInboxQueryOptions } from "@web/features/inbox/queries";
import { InboxStates } from "@web/features/inbox/types";
import { buildReposQueryOptions } from "../../../../queries";
import { listRepositoryChoices } from "../utils";

export interface RepositorySearch {
  /** The search text, held by the form so an unfinished search blocks its save. */
  readonly text: string;
  /** The repositories the picker offers; absent until they are read. */
  readonly repos: readonly RepoView[] | undefined;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly type: (text: string) => void;
  readonly retry: () => void;
  readonly nameRepository: (repoId: string) => string;
}

/** The repositories the form can name, read only while it is shown. */
export function useRepositorySearch(shown: boolean): RepositorySearch {
  const { t } = useTranslation();
  const query = useQuery({ ...buildReposQueryOptions(), enabled: shown });
  // Only the Inbox names a repository known from a pull request's URL.
  const inbox = useQuery({
    ...buildInboxQueryOptions({}),
    enabled: shown,
    refetchInterval: false,
  });
  const [text, setText] = useState("");
  // A list already read stays through a refresh that fails.
  const installed = query.data?.repos;
  const pulled =
    inbox.data?.kind === InboxStates.READY
      ? inbox.data.page.repositories
      : undefined;
  const repos = useMemo(
    () => listRepositoryChoices(installed, pulled),
    [installed, pulled],
  );
  const unread = query.isError && repos === undefined;

  function nameRepository(repoId: string): string {
    const repo = repos?.find((item) => item.repoId === repoId);
    return repo?.fullName ?? t("instance.explanation.repo", { id: repoId });
  }

  return {
    text,
    repos,
    loading: query.isPending || (unread && query.isFetching),
    failed: unread,
    type: setText,
    retry: () => void query.refetch(),
    nameRepository,
  };
}
