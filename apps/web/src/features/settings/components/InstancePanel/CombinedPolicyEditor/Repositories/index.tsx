import {
  combinedPolicySchema,
  MAX_REPOSITORIES,
} from "brief-core/combined-policy";
import { useMemo, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@web/components/Button";
import { Checkbox } from "@web/components/Checkbox";
import { PolicyNumbers } from "../PolicyNumbers";
import { LIMITS, PERMISSIONS, UNPRICED_USAGE, USAGE } from "../consts";
import type { PolicyDraft } from "../types";
import styles from "./Repositories.module.scss";

type Repository = PolicyDraft["repositories"][number];
export interface RepositoriesProps {
  rows: Repository[];
  unpriced: boolean;
  repoId: string;
  onType: (id: string) => void;
  onEdit: (rows: Repository[]) => void;
}

export function Repositories({
  rows,
  unpriced,
  repoId,
  onType,
  onEdit,
}: RepositoriesProps) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const hint = useId();
  const [expanded, setExpanded] = useState<string>();
  const ids = useMemo(() => new Set(rows.map((row) => row.repoId)), [rows]);
  const valid =
    repoId !== "" &&
    rows.length < MAX_REPOSITORIES &&
    !ids.has(repoId) &&
    combinedPolicySchema.shape.repositories.element.shape.repoId.safeParse(
      repoId,
    ).success;
  const problem = repoId !== "" && !valid;
  const fields = unpriced ? UNPRICED_USAGE : USAGE;
  const items = useMemo(
    () =>
      rows.map((row) => {
        const name = t("instance.combined.repo", { id: row.repoId });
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
            name={hint}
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
                <Button onClick={remove}>
                  {t("instance.combined.remove")}
                </Button>
              </div>
            ) : undefined}
          </details>
        );
      }),
    [rows, expanded, fields, hint, onEdit, t],
  );
  function add() {
    if (valid) {
      onEdit([...rows, { repoId }]);
      onType("");
      input.current?.focus();
    }
  }
  return (
    <div className={styles["list"]}>
      <h3 aria-live="polite">
        {t("instance.combined.repositories", { total: rows.length })}
      </h3>
      <p>{t("instance.combined.repositoryHint")}</p>
      <div className={styles["entry"]}>
        <label>
          {t("instance.combined.repoId")}
          <input
            ref={input}
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={problem}
            aria-describedby={hint}
            value={repoId}
            onChange={(event) => onType(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
          />
        </label>
        <Button disabled={!valid} onClick={add}>
          {t("instance.combined.add")}
        </Button>
      </div>
      <span id={hint} role="alert">
        {problem ? t("instance.combined.badId") : undefined}
      </span>
      {items}
    </div>
  );
}
