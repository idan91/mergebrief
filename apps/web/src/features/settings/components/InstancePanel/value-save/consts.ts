import type { ListNotice } from "../allowed-lists/types";
import type { RowState } from "./types";

/** A row with nothing typed and nothing to say: its controls follow the config read. */
export const CLEAN_ROW: RowState<never, never> = {
  edit: undefined,
  outcome: undefined,
};

export const VALUE_NOT_OPERATOR: ListNotice = {
  key: "instance.valueSave.problem.notOperator",
};
export const VALUE_UNCONFIRMED: ListNotice = {
  key: "instance.valueSave.problem.unconfirmed",
};
/** A control that saves on change went back to the value the config read again holds. */
export const VALUE_UNCONFIRMED_REVERTED: ListNotice = {
  key: "instance.valueSave.problem.unconfirmedReverted",
};
/** A control that saves on change went back, and the read that would show the stored value failed. */
export const VALUE_UNCONFIRMED_UNREAD: ListNotice = {
  key: "instance.valueSave.problem.unconfirmedUnread",
};
/** The value changed since the edit began, and the read that would show it failed. */
export const VALUE_CHANGED_UNREAD: ListNotice = {
  key: "pulls.briefError.setting-changed-since-read",
};
