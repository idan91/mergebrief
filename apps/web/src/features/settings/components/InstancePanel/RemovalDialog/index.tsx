import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonVariants } from "@web/components/Button";
import { Modal } from "@web/components/Modal";
import type { RemovalAsk } from "./types";

export interface RemovalDialogProps {
  /** The removal asked for; absent, the dialog is closed. */
  ask: RemovalAsk | undefined;
  /** Cancel, Escape and the close control: nothing is sent. */
  onKeep: () => void;
  /** Sends the removal once, through the panel's save. */
  onConfirm: () => void;
}

/**
 * The one confirmation before a tracker or an access entry goes. It names
 * the target and what changes. Focus lands on Cancel, the safe default;
 * Escape keeps the entry and returns focus to the trash control that asked.
 * A closed dialog draws nothing; its last words stay through the exit.
 */
export function RemovalDialog({ ask, onKeep, onConfirm }: RemovalDialogProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Modal
      close={onKeep}
      initialFocus={cancelRef}
      labelledBy={headingId}
      open={ask !== undefined}
      opener={ask?.opener}
    >
      {ask === undefined ? undefined : (
        <>
          <Modal.Header
            close={onKeep}
            detail={ask.body}
            id={headingId}
            title={ask.title}
          />
          <Modal.Footer>
            <Button ref={cancelRef} onClick={onKeep}>
              {t("instance.removal.cancel")}
            </Button>
            <Button variant={ButtonVariants.DANGER} onClick={onConfirm}>
              {ask.confirmLabel}
            </Button>
          </Modal.Footer>
        </>
      )}
    </Modal>
  );
}
