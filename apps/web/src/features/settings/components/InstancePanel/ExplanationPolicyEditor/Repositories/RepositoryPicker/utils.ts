import type { RepoView } from "contract";
import type { TFunction } from "i18next";

import type { RepositoryPickerProps } from "./index";

const MAX_MATCHES = 6;

interface RepositoryMatches {
  matches: RepoView[];
  suggestion: RepoView | undefined;
  more: boolean;
}

export function findRepositoryMatches(
  repos: readonly RepoView[],
  text: string,
): RepositoryMatches {
  const query = text.trim().toLowerCase();
  const matches: RepoView[] = [];
  let more = false;
  let suggestion: RepoView | undefined;

  for (const repo of repos) {
    const name = repo.fullName.toLowerCase();
    if (!name.includes(query)) {
      continue;
    }

    if (name === query) {
      matches.unshift(repo);
      suggestion = repo;
    } else {
      matches.push(repo);
    }

    if (matches.length > MAX_MATCHES) {
      matches.pop();
      more = true;
      if (!query.includes("/")) {
        break;
      }
    }
  }

  const singleMatch = query !== "" && matches.length === 1;
  if (singleMatch) {
    suggestion = matches[0];
  }
  return { matches, more, suggestion };
}

export function describeRepositoryMatches(
  t: TFunction,
  state: Pick<RepositoryPickerProps, "loading" | "failed" | "full" | "repos">,
  results: RepositoryMatches | undefined,
): string | undefined {
  if (state.full) {
    return t("instance.explanation.picker.full");
  }
  if (state.loading) {
    return t("instance.explanation.picker.loading");
  }
  if (state.failed) {
    return t("instance.explanation.picker.failed");
  }
  if (state.repos.length === 0) {
    return t("instance.explanation.picker.empty");
  }
  if (!results) {
    return undefined;
  }

  const count = results.matches.length;
  if (results.more) {
    return t("instance.explanation.picker.more", { limit: count });
  }
  if (count === 0) {
    return t("instance.explanation.picker.noMatches");
  }
  return t("instance.explanation.picker.matches", { count });
}
