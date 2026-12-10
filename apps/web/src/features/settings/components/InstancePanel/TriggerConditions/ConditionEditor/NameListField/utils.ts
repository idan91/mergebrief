import { MAX_LISTED_NAMES } from "generators/trigger-conditions";

import type { ListNotice } from "../../../allowed-lists/types";

/** The list with the typed name added, or why it cannot take it; a blank name changes nothing. */
export type NameAddition =
  | { readonly ok: true; readonly names: readonly string[] }
  | { readonly ok: false; readonly refusal: ListNotice };

/** Adds a typed name the way the save's check reads it: trimmed, once, and no more than a list holds. */
export function addName(names: readonly string[], typed: string): NameAddition {
  const name = typed.trim();
  if (name === "") {
    return { ok: true, names };
  }
  if (names.includes(name)) {
    return {
      ok: false,
      refusal: {
        key: "instance.triggerConditions.token.listed",
        values: { name },
      },
    };
  }
  if (names.length >= MAX_LISTED_NAMES) {
    return {
      ok: false,
      refusal: {
        key: "instance.triggerConditions.token.full",
        values: { max: MAX_LISTED_NAMES },
      },
    };
  }
  return { ok: true, names: [...names, name] };
}

/** The list without one name. */
export function removeName(
  names: readonly string[],
  name: string,
): readonly string[] {
  return names.filter((listed) => listed !== name);
}
