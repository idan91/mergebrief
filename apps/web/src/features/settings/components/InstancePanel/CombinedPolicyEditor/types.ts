import type { Provider } from "types/generator-config";
import type { CombinedPolicy } from "brief-core/combined-policy";

type Editable<Value> = Value extends number
  ? number | string
  : { [Key in keyof Value]: Editable<Value[Key]> };
export interface PolicyDraft extends Editable<Omit<CombinedPolicy, "route">> {
  route: Omit<CombinedPolicy["route"], "provider"> & {
    provider: Provider | undefined;
  };
}
