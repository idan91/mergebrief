import { Button, ButtonSizes } from "@web/components/Button";
import { ConnectionActions } from "../../connections/types";
import type { ServiceItemActions } from "../types";
import type { ServiceItem } from "../useConnectionListFacade";

export interface CredentialActionProps {
  item: ServiceItem;
  actions: ServiceItemActions;
}

/** Connect or Replace: opens the service's Connection form under it and closes it again; off while a Connection write is out. */
export function CredentialAction({ item, actions }: CredentialActionProps) {
  const { view, open, formId, writeOut } = item;

  return (
    <Button
      aria-controls={formId}
      aria-expanded={open}
      aria-label={view.actionName}
      data-filled={view.action === ConnectionActions.CONNECT ? "" : undefined}
      disabled={writeOut}
      ref={(action) => {
        actions.onRegisterAction(view.type, action);
      }}
      size={ButtonSizes.SM}
      onClick={() => {
        actions.onToggle(view.type);
      }}
    >
      {view.actionLabel}
    </Button>
  );
}
