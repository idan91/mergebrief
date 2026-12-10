import { useId } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { Skeleton } from "@web/components/Skeleton";
import type { SettingSaver } from "../setting-save/types";
import { AddPerson } from "./AddPerson";
import { LOADING_ROWS } from "./consts";
import { FoundPerson } from "./FoundPerson";
import { PersonEntry } from "./PersonEntry";
import { useAllowedPeopleFacade } from "./useAllowedPeopleFacade";
import styles from "./AllowedPeople.module.scss";

export interface AllowedPeopleProps {
  /** Its sub-tab is the one shown; the list is read only then. */
  shown: boolean;
  /** The panel's one save, which asks for a sign-in when this one is too old. */
  saver: SettingSaver;
  /** The config file's dotted key still set for this list, which is no longer read. */
  leftover?: string | undefined;
}

/** The people who may sign in besides the Operators: the list, a Remove on each row, and the lookup that adds one. */
export function AllowedPeople({ shown, saver, leftover }: AllowedPeopleProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const people = useAllowedPeopleFacade(shown, saver);
  const listEmpty = people.rows?.length === 0;
  const loading = people.rows === undefined && !people.failed;

  return (
    <section aria-labelledby={headingId} className={styles["root"]}>
      <h2 className={styles["heading"]} id={headingId}>
        {t("instance.key.allowedUsers")}
      </h2>
      {leftover === undefined ? undefined : (
        <p className={styles["note"]}>
          <Trans
            components={[
              <code key="line" className={styles["line"]}>
                {leftover}
              </code>,
            ]}
            i18nKey="instance.leftover"
          />
        </p>
      )}
      <div className={styles["listing"]}>
        {loading ? (
          <Skeleton
            className={styles["list"]}
            label={t("instance.people.loading")}
          >
            {LOADING_ROWS.map((row) => (
              <div key={row} className={styles["shape"]}>
                <Skeleton.Rectangle width="9rem" />
                <Skeleton.Rectangle width="12rem" />
              </div>
            ))}
          </Skeleton>
        ) : undefined}
        {people.failed ? (
          <div className={styles["failed"]} role="alert">
            <p className={styles["failedText"]}>
              {t("instance.people.loadFailed")}
            </p>
            <Button
              className={styles["retry"]}
              loading={people.retrying}
              size={ButtonSizes.SM}
              onClick={people.retry}
            >
              {t("instance.retry")}
            </Button>
          </div>
        ) : undefined}
        {listEmpty ? (
          <p className={styles["empty"]}>{t("instance.people.empty")}</p>
        ) : undefined}
        {people.rows !== undefined && !listEmpty ? (
          <ul className={styles["list"]}>
            {people.rows.map((row) => (
              <PersonEntry
                key={row.id}
                busy={people.busy}
                row={row}
                onRegister={people.registerRemove}
                onRemove={people.remove}
              />
            ))}
          </ul>
        ) : undefined}
        <p aria-live="polite" className={styles["saved"]} role="status">
          {people.savedLine}
        </p>
      </div>
      {people.removalProblem === undefined ? undefined : (
        <p className={styles["problem"]} role="alert">
          {t(people.removalProblem.key, people.removalProblem.values)}
        </p>
      )}
      {people.rows === undefined ? undefined : (
        <div className={styles["add"]}>
          <AddPerson
            block={people.lookupBlock}
            busy={people.busy}
            looking={people.looking}
            problem={people.lookupProblem}
            ref={people.field}
            onEdit={people.dropLookup}
            onLookUp={people.lookUp}
          />
          {people.found === undefined ? undefined : (
            <FoundPerson
              adding={people.adding}
              block={people.addBlock}
              busy={people.busy}
              person={people.found}
              problem={people.addProblem}
              onConfirm={people.confirmAdd}
              onDismiss={people.dismissFound}
            />
          )}
        </div>
      )}
      <span aria-live="polite" className="sr-only" role="status">
        {people.announcement}
      </span>
    </section>
  );
}
