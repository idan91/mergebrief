import { ConnectionRow } from "../ConnectionRow";
import { CredentialAction } from "../CredentialAction";
import { CredentialForm } from "../CredentialForm";
import type { ServiceItemActions } from "../types";
import type { ServiceItem } from "../useConnectionListFacade";

export interface ConnectionItemProps {
  /** The service's Connection and its form. */
  item: ServiceItem;
  actions: ServiceItemActions;
}

/** One service on the list: its row, the action that opens its Connection's form, and the form under the row while it is open. */
export function ConnectionItem({ item, actions }: ConnectionItemProps) {
  return (
    <ConnectionRow
      action={<CredentialAction actions={actions} item={item} />}
      view={item.view}
    >
      <CredentialForm actions={actions} boxed={false} item={item} />
    </ConnectionRow>
  );
}
