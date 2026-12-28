import type { TranslationKey } from "i18n";
import { useState, type RefObject } from "react";

import { isBlankPassphrase } from "../setting-save/utils";
import { EMPTY_PASSPHRASE } from "./consts";

export interface PassphraseEntry {
  readonly passphrase: string;
  readonly problem: TranslationKey | undefined;
  readonly edit: (text: string) => void;
  readonly take: () => string | undefined;
}

/**
 * What a dialog's passphrase field holds, in its own state alone: it goes
 * when the dialog's content unmounts. `initialProblem` is shown until the
 * Operator types.
 */
export function usePassphraseEntry(
  fieldRef: RefObject<HTMLInputElement | null>,
  initialProblem?: TranslationKey,
): PassphraseEntry {
  const [passphrase, setPassphrase] = useState("");
  const [problem, setProblem] = useState(initialProblem);

  function edit(text: string): void {
    setPassphrase(text);
    setProblem(undefined);
  }

  /** The typed passphrase, or none after saying the field is empty and moving focus to it. */
  function take(): string | undefined {
    if (isBlankPassphrase(passphrase)) {
      setProblem(EMPTY_PASSPHRASE);
      fieldRef.current?.focus();
      return undefined;
    }
    return passphrase;
  }

  return { passphrase, problem, edit, take };
}
