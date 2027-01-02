import type { KeyboardEvent } from "react";

// Safari can end composition before dispatching its confirmation key.
const IME_KEY_CODE = 229;

/** Whether the key belongs to an input method, such as Enter accepting a candidate. */
export function isInputMethodKey({ nativeEvent }: KeyboardEvent): boolean {
  return nativeEvent.isComposing || nativeEvent.keyCode === IME_KEY_CODE;
}
