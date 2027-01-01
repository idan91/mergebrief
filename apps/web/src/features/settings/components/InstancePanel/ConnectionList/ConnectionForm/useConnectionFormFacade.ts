import type { SaveConnectionBody } from "contract";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ConnectionTypes } from "types";

import type { ListNotice } from "../../allowed-lists/types";
import {
  ConnectionActions,
  ConnectionFields,
  type ConnectionField,
  type ConnectionProblem,
  type ServiceRowView,
} from "../../connections/types";
import type { ConnectionWriteOutcome } from "../../connections/useConnectionWrites";
import { checkConnectionForm, sayFieldProblem } from "./utils";
import type { FieldProblems } from "./types";

export interface ConnectionFormOptions {
  readonly view: ServiceRowView;
  readonly onSave: (
    body: SaveConnectionBody,
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ) => void;
  readonly onRemove: (
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ) => void;
  readonly onClose: () => void;
}

/** The fields in the order the form draws them, which is the order focus looks for a refusal in. */
const FIELD_ORDER: readonly ConnectionField[] = [
  ConnectionFields.SITE,
  ConnectionFields.EMAIL,
  ConnectionFields.SECRET,
];

/**
 * The secret form's state: the secret typed, which lives here and in the
 * one save that sends it, a Jira save's site and account email, each
 * field's refusal, the refusal under the form, and the removal's confirm
 * step. The fields are checked as the server checks them on submit, never
 * while typing; a form the check refuses is never sent.
 *
 * Focus: the first field when the form opens, the first refused field on a
 * refusal, Keep when the confirm step opens, Remove connection when Keep
 * closes it.
 */
export function useConnectionFormFacade({
  view,
  onSave,
  onRemove,
  onClose,
}: ConnectionFormOptions) {
  const { t } = useTranslation();
  const isJira = view.type === ConnectionTypes.JIRA;
  const [secret, setSecret] = useState("");
  const [email, setEmail] = useState("");
  const [site, setSite] = useState(view.site ?? "");
  const [fieldProblems, setFieldProblems] = useState<FieldProblems>({});
  const [formProblem, setFormProblem] = useState<ListNotice>();
  const [confirming, setConfirming] = useState(false);
  const secretRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const siteRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const returnToRemove = useRef(false);
  const problemFrame = useRef<number | undefined>(undefined);
  const fieldRefs = {
    [ConnectionFields.SECRET]: secretRef,
    [ConnectionFields.EMAIL]: emailRef,
    [ConnectionFields.SITE]: siteRef,
  };

  useEffect(() => {
    const first = siteRef.current ?? secretRef.current;
    first?.focus();
  }, []);

  function dropPendingRefusal(): void {
    if (problemFrame.current !== undefined) {
      window.cancelAnimationFrame(problemFrame.current);
      problemFrame.current = undefined;
    }
  }

  useEffect(() => dropPendingRefusal, []);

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

  function focusFirstRefused(problems: FieldProblems): void {
    const first = FIELD_ORDER.find((field) => problems[field] !== undefined);
    if (first !== undefined) {
      fieldRefs[first].current?.focus();
    }
  }

  /** A refusal in the same words is a DOM change only if the alerts empty first, so they clear on one frame and fill on the next. */
  function refuseFields(problems: FieldProblems): void {
    setFieldProblems({});
    problemFrame.current = window.requestAnimationFrame(() => {
      problemFrame.current = undefined;
      setFieldProblems(problems);
    });
    focusFirstRefused(problems);
  }

  function showProblem(problem: ConnectionProblem): void {
    if (problem.field === undefined) {
      setFormProblem(problem.notice);
      return;
    }
    const problems = { [problem.field]: problem.notice };
    setFieldProblems(problems);
    focusFirstRefused(problems);
  }

  function clearTyped(): void {
    setSecret("");
    setEmail("");
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (confirming) {
      return;
    }
    dropPendingRefusal();
    setFormProblem(undefined);
    const checked = checkConnectionForm(
      { secret, email, site },
      { isJira, copy: view.copy },
    );
    if (checked.body === undefined) {
      refuseFields(checked.problems);
      return;
    }
    setFieldProblems(checked.problems);
    onSave(checked.body, saveRef.current ?? undefined, {
      onDone: () => {
        clearTyped();
        onClose();
      },
      onFailed: showProblem,
    });
  }

  function cancel(): void {
    clearTyped();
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
        clearTyped();
        onClose();
      },
      onFailed: (problem) => {
        returnToRemove.current = true;
        setConfirming(false);
        setFormProblem(problem.notice);
      },
    });
  }

  const formProblemText =
    formProblem === undefined ? "" : t(formProblem.key, formProblem.values);
  const replacing = view.action === ConnectionActions.REPLACE;
  const { copy } = view;

  return {
    isJira,
    secret,
    email,
    site,
    secretRef,
    emailRef,
    siteRef,
    saveRef,
    removeRef,
    keepRef,
    confirming,
    secretProblem: sayFieldProblem(t, fieldProblems[ConnectionFields.SECRET]),
    emailProblem: sayFieldProblem(t, fieldProblems[ConnectionFields.EMAIL]),
    siteProblem: sayFieldProblem(t, fieldProblems[ConnectionFields.SITE]),
    formProblemText,
    secretLabel: replacing ? t(copy.newLabel) : t(copy.label),
    placeholder: t(copy.placeholder),
    advice: replacing
      ? t(copy.adviceReplace, { name: view.name })
      : t(copy.adviceConnect, { name: view.name }),
    confirmQuestion: t(copy.confirmRemove, { name: view.name }),
    emptySecret: secret === "",
    editSecret: setSecret,
    editEmail: setEmail,
    editSite: setSite,
    submit,
    cancel,
    askRemove,
    keep,
    confirmRemove,
  };
}
