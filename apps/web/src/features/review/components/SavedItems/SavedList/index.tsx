import type { CombinedResult } from "contract";
import { useId } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { Modal } from "@web/components/Modal";
import type { Brief } from "@web/features/brief/model";
import type { PlanScope } from "../../../session/plans/types";
import styles from "./SavedList.module.scss";
import { SavedRow } from "./SavedRow";
import { useSavedListFacade } from "./useSavedListFacade";

export interface SavedListProps {
  scope: PlanScope;
  readOnly: boolean;
  revisionPending: boolean;
  groups: Brief["changeGroups"];
  displayedResult: CombinedResult | undefined;
  jumpToGroup: (id: string) => void;
}

export function SavedList({
  scope,
  readOnly,
  revisionPending,
  groups,
  displayedResult,
  jumpToGroup,
}: SavedListProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const facade = useSavedListFacade({
    scope,
    revisionPending,
    groups,
    displayedResult,
    jumpToGroup,
  });
  const { count, open, rows, heading, trigger } = facade;
  if (count === 0) {
    return null;
  }

  const list = (
    <Modal
      open
      instant
      close={facade.close}
      initialFocus={heading}
      labelledBy={headingId}
      opener={trigger.current ?? undefined}
    >
      <Modal.Header
        close={facade.close}
        detail={t("review.saved.private")}
        headingRef={heading}
        id={headingId}
        title={t("review.saved.title")}
      />
      <ul className={styles["list"]}>
        {rows.map((row) => (
          <SavedRow
            item={row}
            key={row.id}
            pending={facade.pending}
            readOnly={readOnly}
            remove={facade.removeItem}
          />
        ))}
      </ul>
    </Modal>
  );

  return (
    <>
      <Button
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t("review.saved.open", { count })}
        className={styles["trigger"]}
        disabled={revisionPending}
        ref={trigger}
        size={ButtonSizes.SM}
        title={t("review.saved.title")}
        onClick={facade.openList}
      >
        <Icon name={IconNames.BOOKMARK_SIMPLE_FILL} size={IconSizes.LG} />
        <span className={styles["count"]}>{count}</span>
      </Button>
      {open ? createPortal(list, document.body) : null}
    </>
  );
}
