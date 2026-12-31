import { useId, type ReactNode } from "react";

import { Callout } from "@web/components/Callout";
import { InlineCodeText } from "@web/components/InlineCodeText";
import styles from "./DefinedTerm.module.scss";
import { useDefinedTermFacade } from "./useDefinedTermFacade";

export interface DefinedTermProps {
  meaning: string;
  /** The term as the sentence writes it. */
  children: ReactNode;
}

/** A word that opens its meaning on hover, on keyboard focus and on a tap. */
export function DefinedTerm({ meaning, children }: DefinedTermProps) {
  const detail = useId();
  const {
    anchor,
    attach,
    open,
    arm,
    disarm,
    close,
    openOnKeyboardFocus,
    toggle,
  } = useDefinedTermFacade();

  return (
    <>
      {/* oxlint-disable-next-line house/no-raw-button -- a word inside a sentence: control chrome would break the line */}
      <button
        ref={attach}
        aria-describedby={open ? detail : undefined}
        aria-expanded={open}
        className={styles["term"]}
        type="button"
        onBlur={close}
        onClick={toggle}
        onFocus={openOnKeyboardFocus}
        onPointerEnter={arm}
        onPointerLeave={disarm}
      >
        {children}
      </button>
      {open && anchor ? (
        <Callout anchor={anchor} fit placement="bottom" onClose={close}>
          <span id={detail}>
            <InlineCodeText text={meaning} />
          </span>
        </Callout>
      ) : null}
    </>
  );
}
