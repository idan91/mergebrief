import { MAX_REPOSITORIES } from "brief-core/explanation-policy";
import type { RepoView } from "contract";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { ChoiceGroup } from "../ChoiceGroup";
import { SCOPE_HINT_KEYS, SCOPE_LABEL_KEYS, SCOPE_ORDER } from "../consts";
import type { RepositorySearch } from "../hooks/useRepositorySearch";
import { RepositoryScopes, type RepositoryScope } from "../types";
import { RepositoryPicker } from "./RepositoryPicker";
import styles from "./Repositories.module.scss";

export interface RepositoriesProps {
  allRepositories: boolean;
  repoIds: readonly string[];
  search: RepositorySearch;
  onScope: (allRepositories: boolean) => void;
  onEdit: (repoIds: readonly string[]) => void;
}

/** Which repositories explanations cover: all of them, or the ones added by name. */
export function Repositories({
  allRepositories,
  repoIds,
  search,
  onScope,
  onEdit,
}: RepositoriesProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const { repos } = search;
  const scope = allRepositories
    ? RepositoryScopes.ALL
    : RepositoryScopes.SELECTED;
  const scopeOptions = SCOPE_ORDER.map((value) => ({
    value,
    label: t(SCOPE_LABEL_KEYS[value]),
  }));
  const full = repoIds.length >= MAX_REPOSITORIES;
  const available = useMemo(() => {
    const listed = new Set(repoIds);
    return repos?.filter((repo) => !listed.has(repo.repoId)) ?? [];
  }, [repos, repoIds]);

  function add({ repoId }: RepoView) {
    if (full || repoIds.includes(repoId)) {
      return;
    }
    onEdit([...repoIds, repoId]);
    search.type("");
  }

  function chooseScope(next: RepositoryScope) {
    onScope(next === RepositoryScopes.ALL);
  }

  function remove(repoId: string) {
    onEdit(repoIds.filter((id) => id !== repoId));
    inputRef.current?.focus();
  }

  const rows = repoIds.map((repoId) => {
    const name = search.nameRepository(repoId);
    return (
      <li key={repoId} className={styles["row"]}>
        <span className={styles["name"]}>{name}</span>
        <Button
          aria-label={t("instance.explanation.removeRepository", { name })}
          className={styles["remove"]}
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST}
          onClick={() => remove(repoId)}
        >
          {t("instance.allowed.remove")}
        </Button>
      </li>
    );
  });

  return (
    <div className={styles["repositories"]}>
      <ChoiceGroup
        hint={t(SCOPE_HINT_KEYS[scope])}
        legend={t("instance.explanation.scopeLabel")}
        name="explanation-repositories"
        options={scopeOptions}
        value={scope}
        onChange={chooseScope}
      />
      {allRepositories ? null : (
        <>
          <RepositoryPicker
            failed={search.failed}
            full={full}
            inputRef={inputRef}
            loading={search.loading}
            repos={available}
            text={search.text}
            onRetry={search.retry}
            onSelect={add}
            onType={search.type}
          />
          {repoIds.length === 0 ? null : (
            <ul className={styles["list"]}>{rows}</ul>
          )}
        </>
      )}
    </div>
  );
}
