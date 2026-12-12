import { parseConnectionSecret } from "contract";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import type { ListNotice } from "../../allowed-lists/types";
import { SECRET_INVALID } from "../../connections/consts";
import {
  ConnectionActions,
  type ConnectionProblem,
  type ProviderRowView,
} from "../../connections/types";
import type { ConnectionWriteOutcome } from "../../connections/useConnectionWrites";

export interface ConnectionFormOptions {
  readonly view: ProviderRowView;
  readonly onSave: (
    secret: string,
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ) => void;
  readonly onRemove: (
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ) => void;
  readonly onClose: () => void;
}

/**
 * The key form's state: the key typed, which lives here and in the one save
 * that sends it, the refusal under the field, the refusal under the form,
 * and the removal's confirm step. The key is checked as the server checks it
 * on submit, never while typing; a key the check refuses is never sent.
 *
 * Focus: the field when the form opens, Keep when the confirm step opens,
 * Remove connection when Keep closes it.
 */
export function useConnectionFormFacade({
  view,
  onSave,
  onRemove,
  onClose,
}: ConnectionFormOptions) {
  const { t } = useTranslation();
  const [secret, setSecret] = useState("");
  const [fieldProblem, setFieldProblem] = useState<ListNotice>();
  const [formProblem, setFormProblem] = useState<ListNotice>();
  const [confirming, setConfirming] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const returnToRemove = useRef(false);

  useEffect(() => {
    fieldRef.current?.focus();
  }, []);

  useEffect(() => {
    if (confirming) {
      keepRef.current?.focus();
      return;
    }
    if (returnToRemove.current) {
      returnToRemove.current = false;
      removeRef.current?.focus();
    }
  }, [confirming]);

  function showProblem(problem: ConnectionProblem): void {
    if (problem.onField) {
      setFieldProblem(problem.notice);
      fieldRef.current?.focus();
      return;
    }
    setFormProblem(problem.notice);
  }

  function edit(text: string): void {
    setSecret(text);
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const parsed = parseConnectionSecret(secret);
    setFormProblem(undefined);
    if (parsed === undefined) {
      setFieldProblem(SECRET_INVALID);
      fieldRef.current?.focus();
      return;
    }
    setFieldProblem(undefined);
    onSave(parsed, saveRef.current ?? undefined, {
      onDone: () => {
        setSecret("");
        onClose();
      },
      onFailed: showProblem,
    });
  }

  function cancel(): void {
    setSecret("");
    onClose();
  }

  function askRemove(): void {
    setFormProblem(undefined);
    setConfirming(true);
  }

  function keep(): void {
    returnToRemove.current = true;
    setConfirming(false);
  }

  function confirmRemove(): void {
    onRemove(keepRef.current ?? undefined, {
      onDone: () => {
        setSecret("");
        onClose();
      },
      onFailed: (problem) => {
        returnToRemove.current = true;
        setConfirming(false);
        setFormProblem(problem.notice);
      },
    });
  }

  const fieldProblemText =
    fieldProblem === undefined ? "" : t(fieldProblem.key, fieldProblem.values);
  const formProblemText =
    formProblem === undefined ? "" : t(formProblem.key, formProblem.values);
  const replacing = view.action === ConnectionActions.REPLACE;

  return {
    secret,
    fieldRef,
    saveRef,
    removeRef,
    keepRef,
    confirming,
    fieldInvalid: fieldProblem !== undefined,
    fieldProblemText,
    formProblemText,
    keyLabel: replacing
      ? t("instance.connections.form.newKeyLabel")
      : t("instance.connections.form.keyLabel"),
    advice: replacing
      ? t("instance.connections.form.adviceReplace", { name: view.name })
      : t("instance.connections.form.adviceConnect", { name: view.name }),
    emptySecret: secret === "",
    edit,
    submit,
    cancel,
    askRemove,
    keep,
    confirmRemove,
  };
}
