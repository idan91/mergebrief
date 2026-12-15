import { useId } from "react";
import { useTranslation } from "react-i18next";

import {
  Button,
  ButtonVariants,
  type ButtonVariant,
} from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames } from "@web/components/Icon/types";
import { Kbd, KbdSizes } from "@web/components/Kbd";
import { Popover } from "@web/components/Popover";
import { PopoverFocusTargets } from "@web/components/Popover/types";
import { Toast } from "@web/components/Toast";
import { NewBrief } from "./NewBrief";
import styles from "./UrlBox.module.scss";
import { UrlBoxStates } from "./types";
import { useUrlBoxFacade } from "./useUrlBoxFacade";

export interface UrlBoxProps {
  /** Secondary where another action is the view's one primary. */
  generateVariant?: ButtonVariant;
  /** Keep the form state alive while its toolbar panel is closed. */
  toolbar?: boolean;
}

/**
 * The quiet paste form: a link icon, the field, a key hint that gives way
 * to the Generate button once text is entered. While submitting, the field
 * is replaced by one line of status and a thin accent sweep. The result of
 * a submit is a navigation; a refusal lands in the alert line below.
 */
export function UrlBox({
  generateVariant = ButtonVariants.PRIMARY,
  toolbar = false,
}: UrlBoxProps) {
  const { t } = useTranslation();
  const facade = useUrlBoxFacade();
  const errorId = useId();
  const refused = facade.error !== null;
  const state = facade.submitting ? UrlBoxStates.PROGRESS : UrlBoxStates.IDLE;

  const form = (
    <div className={styles["box"]}>
      <form
        className={styles["form"]}
        data-state={state}
        data-toolbar={toolbar || undefined}
        onSubmit={(event) => {
          facade.submit(event);
        }}
      >
        <Icon className={styles["icon"]} name={IconNames.LINK} />
        <input
          aria-busy={facade.submitting}
          aria-describedby={refused ? errorId : undefined}
          aria-invalid={refused || undefined}
          aria-label={t("home.urlBox.ariaLabel")}
          autoComplete="off"
          className={styles["input"]}
          placeholder={t("home.urlBox.placeholder")}
          readOnly={facade.submitting}
          ref={facade.inputRef}
          type="url"
          value={facade.url}
          onChange={(event) => facade.setUrl(event.target.value)}
        />
        <span aria-live="polite" className={styles["progress"]} role="status">
          {facade.submitting ? t("home.urlBox.reading") : null}
        </span>
        {toolbar ? null : (
          <span aria-hidden="true" className={styles["hint"]}>
            <Kbd size={KbdSizes.SM}>U</Kbd>
          </span>
        )}
        <Button
          className={styles["submit"]}
          disabled={facade.submitting}
          type="submit"
          variant={generateVariant}
        >
          {t("home.urlBox.generate")}
        </Button>
      </form>
      {facade.error === null ? null : (
        <p className={styles["error"]} id={errorId} role="alert">
          {facade.error}
        </p>
      )}
    </div>
  );

  if (!toolbar) {
    return form;
  }
  return (
    <>
      <Popover focusOnOpen={PopoverFocusTargets.CONTENT} placement="bottom-end">
        <NewBrief triggerRef={facade.triggerRef}>{form}</NewBrief>
      </Popover>
      <Toast
        message={facade.toast.message}
        shown={facade.toast.shown}
        onHold={facade.toast.hold}
        onRelease={facade.toast.release}
      />
    </>
  );
}
