import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@web/components/Button";
import type { ListNotice } from "../../allowed-lists/types";
import type { LoginFieldHandle } from "../types";
import styles from "./AddPerson.module.scss";

export interface AddPersonProps {
  ref: Ref<LoginFieldHandle>;
  looking: boolean;
  /** The panel's save is busy; the page sends one change at a time. */
  busy: boolean;
  /** Why no lookup can start, such as a full list. */
  block: ListNotice | undefined;
  /** Why the last lookup found nobody to confirm. */
  problem: ListNotice | undefined;
  /** The field changed, so a lookup still out or a person found no longer answers it. */
  onEdit: () => void;
  onLookUp: (login: string) => void;
}

/**
 * The lookup that starts an add: an exact GitHub login, checked on GitHub
 * before anything is stored. The typed text lives here, not with the list:
 * a keystroke redraws this form, never a thousand rows.
 */
export function AddPerson({
  ref,
  looking,
  busy,
  block,
  problem,
  onEdit,
  onLookUp,
}: AddPersonProps) {
  const { t } = useTranslation();
  const [login, setLogin] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  // Both members are fixed for the component's life, so the handle is too.
  useImperativeHandle(
    ref,
    () => ({
      focus: () => inputRef.current?.focus(),
      clear: () => {
        setLogin("");
      },
    }),
    [],
  );
  const hintId = useId();
  const problemId = useId();
  const reason = problem ?? block;
  const describedBy = reason === undefined ? hintId : `${hintId} ${problemId}`;
  const held = looking || busy || block !== undefined || login.trim() === "";
  const lookUpLabel = looking
    ? t("instance.people.lookingUp")
    : t("instance.people.lookUp");

  return (
    <form
      className={styles["form"]}
      onSubmit={(event) => {
        event.preventDefault();
        onLookUp(login);
      }}
    >
      <label className={styles["field"]}>
        <span>{t("instance.people.loginLabel")}</span>
        <input
          aria-describedby={describedBy}
          aria-invalid={problem === undefined ? undefined : true}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          placeholder={t("instance.people.loginPlaceholder")}
          ref={inputRef}
          spellCheck={false}
          type="text"
          value={login}
          onChange={(event) => {
            setLogin(event.target.value);
            onEdit();
          }}
        />
      </label>
      <Button
        className={styles["lookUp"]}
        disabled={held}
        loading={looking}
        type="submit"
      >
        {lookUpLabel}
      </Button>
      <p className={styles["hint"]} id={hintId}>
        {t("instance.people.hint")}
      </p>
      {reason === undefined ? undefined : (
        <p className={styles["problem"]} id={problemId} role="alert">
          {t(reason.key, reason.values)}
        </p>
      )}
    </form>
  );
}
