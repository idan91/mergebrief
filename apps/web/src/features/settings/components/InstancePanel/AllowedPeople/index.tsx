import { useTranslation } from "react-i18next";

import { IconNames } from "@web/components/Icon/types";
import { AllowedList } from "../AllowedList";
import { AddPlacements } from "../AllowedList/types";
import type { SettingSaver } from "../setting-save/types";
import { AddPerson } from "./AddPerson";
import { FoundPerson } from "./FoundPerson";
import { useAllowedPeopleFacade } from "./useAllowedPeopleFacade";
import styles from "./AllowedPeople.module.scss";

export interface AllowedPeopleProps {
  /** Its sub-tab is the one shown; the list is read only then. */
  shown: boolean;
  /** The panel's one save, which asks for a sign-in when this one is too old. */
  saver: SettingSaver;
}

/** The people who may sign in besides the Operators: the list, a Remove on each row, and the lookup that adds one. */
export function AllowedPeople({ shown, saver }: AllowedPeopleProps) {
  const { t } = useTranslation();
  const people = useAllowedPeopleFacade(shown, saver);

  return (
    <AllowedList
      addPlacement={AddPlacements.JOINED}
      busy={people.busy}
      emptyText={t("instance.people.empty")}
      failed={people.failed}
      heading={t("instance.key.allowedUsers")}
      icon={IconNames.USER}
      loadingLabel={t("instance.people.loading")}
      removalProblem={people.removalProblem}
      retrying={people.retrying}
      rows={people.rows}
      savedLine={people.savedLine}
      onRegister={people.registerRemove}
      removalAsk={people.removalAsk}
      onConfirmRemoval={people.confirmRemoval}
      onKeepRemoval={people.keepRemoval}
      onRemove={people.askRemove}
      onRetry={people.retry}
    >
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
    </AllowedList>
  );
}
