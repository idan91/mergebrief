import { MAX_REPOSITORIES } from "brief-core/combined-policy";
import type { RepoView } from "contract";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Checkbox } from "@web/components/Checkbox";
import { RepositoryPicker } from "./RepositoryPicker";
import styles from "./Repositories.module.scss";

export interface RepositoriesProps {
  allRepositories: boolean;
  repoIds: readonly string[];
  /** The repositories the picker offers; absent until they are read. */
  repos: readonly RepoView[] | undefined;
  loading: boolean;
  failed: boolean;
  /** The search text, held by the form so an unfinished search blocks its save. */
  text: string;
  nameRepository: (repoId: string) => string;
  onScope: (allRepositories: boolean) => void;
  onEdit: (repoIds: readonly string[]) => void;
  onType: (text: string) => void;
  onRetry: () => void;
}

/** Which repositories explanations cover: all of them, or the ones named. */
export function Repositories({
  allRepositories,
  repoIds,
  repos,
  loading,
  failed,
  text,
  nameRepository,
  onScope,
  onEdit,
  onType,
  onRetry,
}: RepositoriesProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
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
    onType("");
  }

  function remove(repoId: string) {
    onEdit(repoIds.filter((id) => id !== repoId));
    inputRef.current?.focus();
  }

  const rows = repoIds.map((repoId) => {
    const name = nameRepository(repoId);
    return (
      <li key={repoId} className={styles["row"]}>
        <span className={styles["name"]}>{name}</span>
        <Button
          aria-label={t("instance.combined.removeRepository", { name })}
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST}
          onClick={() => remove(repoId)}
        >
          {t("instance.combined.remove")}
        </Button>
      </li>
    );
  });

  return (
    <div className={styles["repositories"]}>
      <Checkbox checked={allRepositories} onChange={onScope}>
        {t("instance.combined.allRepositories")}
      </Checkbox>
      {allRepositories ? null : (
        <>
          <RepositoryPicker
            failed={failed}
            full={full}
            inputRef={inputRef}
            loading={loading}
            repos={available}
            text={text}
            onRetry={onRetry}
            onSelect={add}
            onType={onType}
          />
          {repoIds.length === 0 ? null : (
            <ul className={styles["list"]}>{rows}</ul>
          )}
        </>
      )}
    </div>
  );
}
