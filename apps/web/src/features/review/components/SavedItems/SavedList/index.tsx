import type { ExplanationResult } from "contract";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { Popover } from "@web/components/Popover";
import { PopoverFocusTargets } from "@web/components/Popover/types";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type { SavedItemsScope } from "../../../session/saved-items/types";
import type { SavedGroup } from "../types";
import styles from "./SavedList.module.scss";
import { SavedRow } from "./SavedRow";
import { useSavedListFacade } from "./useSavedListFacade";

export interface SavedListProps {
  scope: SavedItemsScope;
  readOnly: boolean;
  revisionPending: boolean;
  groups: readonly SavedGroup[];
  displayedResult: ExplanationResult | undefined;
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
  const phone = useMobileViewport();
  const facade = useSavedListFacade({
    scope,
    revisionPending,
    groups,
    displayedResult,
    jumpToGroup,
  });
  const { count, rows } = facade;
  if (count === 0) {
    return null;
  }

  return (
    <Popover
      focusOnOpen={PopoverFocusTargets.PANEL}
      open={facade.open}
      placement="bottom-end"
      onClose={facade.close}
      onOpen={facade.openList}
    >
      <Popover.Trigger>
        <Button
          aria-haspopup="dialog"
          aria-label={t("review.saved.open", { count })}
          className={styles["trigger"]}
          disabled={revisionPending}
          ref={facade.trigger}
          size={ButtonSizes.SM}
          title={t("review.saved.title")}
        >
          <Icon name={IconNames.BOOKMARK_SIMPLE_FILL} size={IconSizes.LG} />
          <span className={styles["count"]}>{count}</span>
        </Button>
      </Popover.Trigger>
      <Popover.Content
        className={styles["panel"]}
        label={t("review.saved.title")}
        role="dialog"
        sheet={phone}
      >
        <div className={styles["header"]}>
          <h2 className={styles["heading"]} ref={facade.heading} tabIndex={-1}>
            {t("review.saved.title")}
          </h2>
          <p className={styles["private"]}>{t("review.saved.private")}</p>
        </div>
        <ul className={styles["list"]}>
          {rows.map((row) => (
            <SavedRow
              item={row}
              key={row.id}
              open={row.open}
              pending={facade.pending}
              readOnly={readOnly}
              remove={facade.removeItem}
            />
          ))}
        </ul>
      </Popover.Content>
    </Popover>
  );
}
