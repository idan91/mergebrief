import { useId, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonVariants } from "@web/components/Button";
import { Modal } from "@web/components/Modal";
import { HeldChangeSummary } from "../HeldChangeSummary";
import { PassphraseField } from "../PassphraseField";
import { usePassphraseEntry } from "../PassphraseField/usePassphraseEntry";
import { useOpenCount } from "../hooks/useOpenCount";
import { PASSPHRASE_PROBLEM_COPY } from "../setting-save/consts";
import type { PassphraseFlow } from "../setting-save/types";
import styles from "./PassphraseDialog.module.scss";

export interface PassphraseDialogProps {
  /** Absent while no change waits on the passphrase; the dialog is then closed. */
  flow: PassphraseFlow | undefined;
  /** Sends the change with the passphrase typed. */
  onSubmit: (passphrase: string) => void;
  /** Drops the change; it stays unsaved in its field. */
  onCancel: () => void;
}

export interface PassphraseFormProps {
  flow: PassphraseFlow;
  headingId: string;
  fieldRef: RefObject<HTMLInputElement | null>;
  onSubmit: (passphrase: string) => void;
  onCancel: () => void;
}

/** One opening's content: the passphrase typed lives here and goes when it closes. */
function PassphraseForm({
  flow,
  headingId,
  fieldRef,
  onSubmit,
  onCancel,
}: PassphraseFormProps) {
  const { t } = useTranslation();
  const initialProblem =
    flow.problem === undefined
      ? undefined
      : PASSPHRASE_PROBLEM_COPY[flow.problem];
  const entry = usePassphraseEntry(fieldRef, initialProblem);

  return (
    <>
      <Modal.Header
        close={onCancel}
        detail={t("instance.passphrase.detail")}
        id={headingId}
        title={t("instance.passphrase.title")}
      />
      <form
        className={styles["form"]}
        onSubmit={(event) => {
          event.preventDefault();
          const passphrase = entry.take();
          if (passphrase !== undefined) {
            onSubmit(passphrase);
          }
        }}
      >
        <div className={styles["body"]}>
          <HeldChangeSummary
            summary={flow.change.summary}
            readBack={flow.change.readBack}
          />
          <PassphraseField
            problem={entry.problem}
            ref={fieldRef}
            value={entry.passphrase}
            onEdit={entry.edit}
          />
        </div>
        <Modal.Footer>
          <Button className={styles["action"]} onClick={onCancel}>
            {t("instance.passphrase.cancel")}
          </Button>
          <Button
            className={styles["action"]}
            type="submit"
            variant={ButtonVariants.PRIMARY}
          >
            {t("instance.passphrase.save")}
          </Button>
        </Modal.Footer>
      </form>
    </>
  );
}

/**
 * Asks for the host passphrase alone before a loosening save on a fresh
 * sign-in, with the change in words. Focus lands on the field and returns
 * to the control that asked. Enter saves; an empty or wrong passphrase is
 * read out through the field's alert.
 */
export function PassphraseDialog({
  flow,
  onSubmit,
  onCancel,
}: PassphraseDialogProps) {
  const headingId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const open = flow !== undefined;
  const openings = useOpenCount(open);

  return (
    <Modal
      close={onCancel}
      initialFocus={fieldRef}
      labelledBy={headingId}
      open={open}
      opener={flow?.change.opener}
    >
      {flow === undefined ? undefined : (
        <PassphraseForm
          key={openings}
          fieldRef={fieldRef}
          flow={flow}
          headingId={headingId}
          onCancel={onCancel}
          onSubmit={onSubmit}
        />
      )}
    </Modal>
  );
}
