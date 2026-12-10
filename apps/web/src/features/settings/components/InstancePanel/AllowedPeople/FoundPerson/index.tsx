import type { AllowedPersonView } from "contract";
import { useTranslation } from "react-i18next";

import { AuthorChip } from "@web/components/AuthorChip";
import { AuthorChipSizes } from "@web/components/AuthorChip/types";
import { Button, ButtonVariants } from "@web/components/Button";
import type { ListNotice } from "../../allowed-lists/types";
import styles from "./FoundPerson.module.scss";

export interface FoundPersonProps {
  person: AllowedPersonView;
  adding: boolean;
  /** The panel's save is busy; the page sends one change at a time. */
  busy: boolean;
  /** Why this person cannot be added, such as already being listed. */
  block: ListNotice | undefined;
  /** Why the last add of this person was not saved. */
  problem: ListNotice | undefined;
  /** The Add button is the control focus returns to. */
  onConfirm: (opener: HTMLElement) => void;
  onDismiss: () => void;
}

/** The person GitHub answered for the login, for the Operator to confirm before the add. */
export function FoundPerson({
  person,
  adding,
  busy,
  block,
  problem,
  onConfirm,
  onDismiss,
}: FoundPersonProps) {
  const { t } = useTranslation();
  const reason = block ?? problem;
  const addLabel = adding
    ? t("instance.people.adding")
    : t("instance.people.add", { login: person.login });

  return (
    <div className={styles["card"]}>
      <div className={styles["who"]}>
        <AuthorChip login={person.login} size={AuthorChipSizes.MD} />
        {person.name === undefined ? undefined : (
          <span className={styles["name"]}>{person.name}</span>
        )}
      </div>
      <p className={styles["id"]}>
        {t("instance.people.foundId", { id: person.githubId })}
      </p>
      {reason === undefined ? undefined : (
        <p className={styles["problem"]} role="alert">
          {t(reason.key, reason.values)}
        </p>
      )}
      <div className={styles["actions"]}>
        <Button
          className={styles["action"]}
          disabled={busy}
          onClick={onDismiss}
        >
          {t("instance.people.notThem")}
        </Button>
        <Button
          className={styles["action"]}
          disabled={busy || block !== undefined}
          loading={adding}
          variant={ButtonVariants.PRIMARY}
          onClick={(event) => {
            onConfirm(event.currentTarget);
          }}
        >
          {addLabel}
        </Button>
      </div>
    </div>
  );
}
