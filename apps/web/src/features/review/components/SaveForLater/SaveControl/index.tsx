import clsx from "clsx";
import { useTranslation } from "react-i18next";
import type { SavedItemTarget } from "types/reviews";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { IconButton } from "@web/components/IconButton";
import { Popover } from "@web/components/Popover";
import { PopoverFocusTargets } from "@web/components/Popover/types";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type { SavedItemsScope } from "../../../session/saved-items/types";
import { SavedNote } from "./SavedNote";
import styles from "./SaveControl.module.scss";
import { useSaveControlFacade } from "./useSaveControlFacade";

export interface SaveControlProps {
  scope: SavedItemsScope;
  target: SavedItemTarget;
  title: string | undefined;
  headingId: string | undefined;
  readOnly: boolean;
  className: string | undefined;
}

export function SaveControl({
  scope,
  target,
  title,
  readOnly,
  headingId,
  className,
}: SaveControlProps) {
  const { t } = useTranslation();
  const phone = useMobileViewport();
  const facade = useSaveControlFacade({ scope, target, readOnly });
  const { shown, loading, saved } = facade;
  if (!shown) {
    return null;
  }

  const label = saved ? t("review.saved.isSaved") : t("review.saved.save");
  const nameKey = saved
    ? "review.saved.isSavedNamed"
    : "review.saved.saveNamed";
  const compact = title !== undefined;
  const glyph = saved
    ? IconNames.BOOKMARK_SIMPLE_FILL
    : IconNames.BOOKMARK_SIMPLE;
  const placement = compact ? "bottom-end" : "bottom-start";
  const focusOnOpen = phone
    ? PopoverFocusTargets.PANEL
    : PopoverFocusTargets.CONTENT;
  const savedAttr = saved ? "" : undefined;

  return (
    <Popover
      focusOnOpen={focusOnOpen}
      placement={placement}
      onClose={facade.closePanel}
      onOpen={facade.openPanel}
    >
      <Popover.Trigger>
        {compact ? (
          <IconButton
            aria-haspopup="dialog"
            aria-label={t(nameKey, { title })}
            className={clsx(styles["trigger"], className)}
            data-saved={savedAttr}
            disabled={loading}
            label={label}
          >
            <Icon name={glyph} size={IconSizes.LG} />
          </IconButton>
        ) : (
          <Button
            aria-describedby={headingId}
            aria-haspopup="dialog"
            className={clsx(styles["trigger"], styles["words"], className)}
            data-saved={savedAttr}
            disabled={loading}
            size={ButtonSizes.SM}
            variant={ButtonVariants.GHOST}
          >
            <Icon name={glyph} size={IconSizes.MD} />
            {label}
          </Button>
        )}
      </Popover.Trigger>
      <Popover.Content
        className={styles["panel"]}
        label={t("review.saved.title")}
        role="dialog"
        sheet={phone}
      >
        <SavedNote
          failed={facade.failed}
          note={facade.note}
          pending={facade.pending}
          readOnly={readOnly}
          remove={facade.remove}
          removing={facade.removing}
          saved={saved}
          setNote={facade.setNote}
          submit={facade.submit}
        />
      </Popover.Content>
    </Popover>
  );
}
