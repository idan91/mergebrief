import type { SaveConnectionBody } from "contract";

import type { ListNotice } from "../../allowed-lists/types";
import type { ConnectionField, SecretCopy } from "../../connections/types";

/** Each field's refusal; a field with none is absent. */
export type FieldProblems = Readonly<
  Partial<Record<ConnectionField, ListNotice>>
>;

/** The text the form holds, as typed. */
export interface ConnectionFormText {
  readonly secret: string;
  readonly email: string;
  readonly site: string;
}

/** What the form's fields are checked against. */
export interface ConnectionFormRules {
  /** The form asks for a Jira site and account email besides the token. */
  readonly isJira: boolean;
  readonly copy: SecretCopy;
}

/** The body to send, or each field's refusal when there is none. */
export interface CheckedConnectionForm {
  readonly body: SaveConnectionBody | undefined;
  readonly problems: FieldProblems;
}
