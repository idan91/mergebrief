import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import type { HostDraft } from "../types";
import styles from "./HostList.module.scss";

export interface HostListProps {
  rows: readonly HostDraft[];
  /** The rows whose text is no exact lowercase host name. */
  badHostIds: ReadonlySet<string>;
  /** Why the list cannot be saved; read out through the list's alert. */
  problem: string | undefined;
  addRef: Ref<HTMLButtonElement>;
  onEdit: (id: string, text: string) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
  /** Hands the form each row's field, so focus can land on a row. */
  onRegister: (id: string, field: HTMLInputElement | null) => void;
}

/**
 * The allowlist's hosts, one field per row, each with its Remove, and Add
 * host under them. A row names its place in the list, since a new row has
 * no text to name it by. The alert under the rows stays mounted while
 * empty, so a problem that arrives is read out.
 */
export function HostList({
  rows,
  badHostIds,
  problem,
  addRef,
  onEdit,
  onRemove,
  onAdd,
  onRegister,
}: HostListProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const problemId = useId();

  return (
    <fieldset className={styles["list"]}>
      <legend className={styles["legend"]}>
        {t("instance.key.linkFetchHosts")}
      </legend>
      <p className={styles["hint"]} id={hintId}>
        {t("instance.linkFetch.hostsHint")}
      </p>
      <ul className={styles["rows"]}>
        {rows.map((row, index) => {
          const number = index + 1;
          const bad = badHostIds.has(row.id);
          return (
            <li key={row.id} className={styles["row"]}>
              <input
                aria-describedby={`${hintId} ${problemId}`}
                aria-invalid={bad ? true : undefined}
                aria-label={t("instance.linkFetch.hostLabel", { number })}
                autoCapitalize="none"
                autoComplete="off"
                className={styles["field"]}
                ref={(field) => {
                  onRegister(row.id, field);
                }}
                spellCheck={false}
                type="text"
                value={row.text}
                onChange={(event) => {
                  onEdit(row.id, event.target.value);
                }}
              />
              <Button
                aria-label={t("instance.linkFetch.removeHost", { number })}
                className={styles["action"]}
                size={ButtonSizes.SM}
                variant={ButtonVariants.GHOST}
                onClick={() => {
                  onRemove(row.id);
                }}
              >
                {t("instance.allowed.remove")}
              </Button>
            </li>
          );
        })}
      </ul>
      <Button
        className={styles["action"]}
        ref={addRef}
        size={ButtonSizes.SM}
        onClick={onAdd}
      >
        {t("instance.linkFetch.addHost")}
      </Button>
      <p className={styles["problem"]} id={problemId} role="alert">
        {problem}
      </p>
    </fieldset>
  );
}
