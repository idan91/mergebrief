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
/** The value changed since the edit began, and the read that would show it failed. */
export const VALUE_CHANGED_UNREAD: ListNotice = {
  key: "pulls.briefError.setting-changed-since-read",
};
