import { useEffect, useId, useRef } from "react";

import { Modal } from "@web/components/Modal";
import { endPageLeave } from "@web/hooks/useUnsavedComposerGuard";
import { useOpenCount } from "../hooks/useOpenCount";
import type { SignInFlow } from "../setting-save/types";
import { SignInSteps } from "./SignInSteps";

export interface SignInDialogProps {
  /** Absent while no save waits on a sign-in; the dialog is then closed. */
  flow: SignInFlow | undefined;
  /**
   * Opens the sign-in window, with the passphrase typed where the change
   * needs one. It runs inside the click, or the browser blocks the window.
   */
  onContinue: (passphrase: string | undefined) => void;
  /** Drops the sign-in; the change stays unsaved in its field. */
  onCancel: () => void;
}

/**
 * Asks for a fresh GitHub sign-in before a save, with the change in words,
 * and for the host passphrase where the change needs it. Focus lands on the
 * passphrase field when there is one, on Cancel otherwise, and returns to
 * the control that asked. A setback, a blocked window and an empty field
 * are read out as alerts, the wait as a status.
 */
export function SignInDialog({
  flow,
  onContinue,
  onCancel,
}: SignInDialogProps) {
  const headingId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const open = flow !== undefined;
  const openings = useOpenCount(open);
  const needsPassphrase = flow?.change.needsPassphrase === true;
  const initialFocus = needsPassphrase ? fieldRef : cancelRef;

  // A same-tab sign-in lifts the leave prompt; a flow that ends here, closed, sent or dropped, puts it back.
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    return endPageLeave;
  }, [open]);

  return (
    <Modal
      close={onCancel}
      initialFocus={initialFocus}
      labelledBy={headingId}
      open={open}
      opener={flow?.change.opener}
    >
      {flow === undefined ? undefined : (
        <SignInSteps
          key={openings}
          cancelRef={cancelRef}
          fieldRef={fieldRef}
          flow={flow}
          headingId={headingId}
          onCancel={onCancel}
          onContinue={onContinue}
        />
      )}
    </Modal>
  );
}
