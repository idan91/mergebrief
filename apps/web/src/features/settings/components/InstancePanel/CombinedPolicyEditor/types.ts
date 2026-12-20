import type { CombinedPolicy } from "brief-core/combined-policy";

type Editable<Value> = Value extends number
  ? number | string
  : { [Key in keyof Value]: Editable<Value[Key]> };
export type PolicyDraft = Editable<CombinedPolicy>;
