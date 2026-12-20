import { MAX_REPOSITORIES } from "brief-core/combined-policy";
import type { RepoView } from "contract";
import { useMemo, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@web/components/Button";
import { Checkbox } from "@web/components/Checkbox";
import { PolicyNumbers } from "../PolicyNumbers";
import { LIMITS, PERMISSIONS, UNPRICED_USAGE, USAGE } from "../consts";
import type { PolicyDraft } from "../types";
import { RepositoryPicker } from "./RepositoryPicker";
import styles from "./Repositories.module.scss";

type Repository = PolicyDraft["repositories"][number];
export interface RepositoriesProps {
  rows: Repository[];
  allRepositories: boolean;
  onScope: (allRepositories: boolean) => void;
  unpriced: boolean;
  repos: readonly RepoView[] | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  text: string;
  onType: (text: string) => void;
  onEdit: (rows: Repository[]) => void;
}

export function Repositories({
  rows,
  allRepositories,
  onScope,
  unpriced,
  repos,
  loading,
  failed,
  onRetry,
  text,
  onType,
  onEdit,
}: RepositoriesProps) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const groupName = useId();
  const scopeHint = useId();
  const heading = allRepositories
    ? t("instance.combined.exceptions", { total: rows.length })
    : t("instance.combined.repositories", { total: rows.length });
  const description = allRepositories
    ? t("instance.combined.allHint")
    : t("instance.combined.listedHint");
  const removeLabel = allRepositories
    ? t("instance.combined.removeException")
    : t("instance.combined.remove");
  const [expanded, setExpanded] = useState<string>();
  const full = rows.length >= MAX_REPOSITORIES;
  const fields = unpriced ? UNPRICED_USAGE : USAGE;
  const byId = useMemo(
    () => new Map(repos?.map((repo) => [repo.repoId, repo])),
    [repos],
  );
  const membership = rows.map((row) => row.repoId).join(",");
  const available = useMemo(() => {
    const ids = new Set(membership.split(","));
    return repos?.filter((repo) => !ids.has(repo.repoId)) ?? [];
  }, [repos, membership]);
  const items = useMemo(() => {
    const details = rows.map((row) => {
      const name =
        byId.get(row.repoId)?.fullName ??
        t("instance.combined.repo", { id: row.repoId });

      function edit(next: Repository) {
        onEdit(rows.map((item) => (item === row ? next : item)));
      }
      function remove() {
        onEdit(rows.filter((item) => item !== row));
        input.current?.focus();
      }
      return (
        <details
          key={row.repoId}
          aria-label={name}
          name={groupName}
          onToggle={(event) => {
            if (event.currentTarget.open) {
              setExpanded(row.repoId);
            }
          }}
        >
          <summary>{name}</summary>
          {expanded === row.repoId ? (
            <div className={styles["list"]}>
              {PERMISSIONS.map((key) => (
                <Checkbox
                  key={key}
                  checked={row[key] === false}
                  onChange={(blocked) =>
                    edit({ ...row, [key]: blocked ? false : undefined })
                  }
                >
                  {t(`instance.combined.block.${key}`)}
                </Checkbox>
              ))}
              <PolicyNumbers
                optional
                label={t("instance.combined.localLimits")}
                fields={LIMITS}
                values={row.limits ?? {}}
                onEdit={(limits) => edit({ ...row, limits })}
              />
              <PolicyNumbers
                optional
                minimum={0}
                label={t("instance.combined.localDaily")}
                fields={fields}
                values={row.daily ?? {}}
                onEdit={(daily) => edit({ ...row, daily })}
              />
              <Button onClick={remove}>{removeLabel}</Button>
            </div>
          ) : undefined}
        </details>
      );
    });
    return details;
  }, [rows, byId, expanded, fields, groupName, onEdit, removeLabel, t]);

  function add({ repoId }: RepoView) {
    const listed = available.some((repo) => repo.repoId === repoId);
    if (full || !listed) {
      return;
    }
    onEdit([...rows, { repoId }]);
    onType("");
  }

  return (
    <div className={styles["list"]}>
      <Checkbox
        checked={allRepositories}
        describedBy={scopeHint}
        onChange={onScope}
      >
        {t("instance.combined.allRepositories")}
      </Checkbox>
      <p id={scopeHint}>{description}</p>
      <h3 aria-live="polite">{heading}</h3>
      <p>{t("instance.combined.repositoryHint")}</p>
      <RepositoryPicker
        repos={available}
        inputRef={input}
        text={text}
        onType={onType}
        onSelect={add}
        loading={loading}
        failed={failed}
        full={full}
        onRetry={onRetry}
      />
      {items}
    </div>
  );
}
