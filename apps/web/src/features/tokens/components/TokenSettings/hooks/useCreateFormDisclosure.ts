import { useRef, useState } from "react";
import type { KeyboardEvent, RefObject } from "react";
import { flushSync } from "react-dom";

export interface CreateFormDisclosure {
  readonly open: boolean;
  readonly openerRef: RefObject<HTMLButtonElement | null>;
  readonly nameRef: RefObject<HTMLInputElement | null>;
  readonly toggle: () => void;
  readonly closeOnEscape: (event: KeyboardEvent<HTMLFormElement>) => void;
  readonly focusAfterToken: () => void;
}

/**
 * The create form opens from the section's header button. A closed form
 * stays mounted and hidden, so the button's `aria-controls` always names it
 * and a draft waits for the next open. Opening hands focus to the token
 * name; closing, from the button or with Escape, hands it to the button.
 */
export function useCreateFormDisclosure(): CreateFormDisclosure {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);

  function toggle(): void {
    if (open) {
      setOpen(false);
      openerRef.current?.focus();
      return;
    }
    // The field is hidden until the open state commits, and a hidden field
    // takes no focus.
    flushSync(() => {
      setOpen(true);
    });
    nameRef.current?.focus();
  }

  function closeOnEscape(event: KeyboardEvent<HTMLFormElement>): void {
    // Escape during composition cancels the composition, not the form.
    if (event.key !== "Escape" || event.nativeEvent.isComposing) {
      return;
    }
    event.preventDefault();
    setOpen(false);
    openerRef.current?.focus();
  }

  /** Where focus goes once the shown-once token is dismissed. */
  function focusAfterToken(): void {
    const target = open ? nameRef.current : openerRef.current;
    target?.focus();
  }

  return { open, openerRef, nameRef, toggle, closeOnEscape, focusAfterToken };
}
