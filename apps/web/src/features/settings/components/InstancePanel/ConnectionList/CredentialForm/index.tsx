import { ConnectionForm } from "../ConnectionForm";
import type { ServiceItemActions } from "../types";
import type { ServiceItem } from "../useConnectionListFacade";

export interface CredentialFormProps {
  item: ServiceItem;
  actions: ServiceItemActions;
  /** Boxed in a tracker service's region; a band across the card elsewhere. */
  boxed: boolean;
}

/** The holder a service's action controls, and its Connection form while it is open. The holder stays, so the action's aria-controls always names an element. */
export function CredentialForm({ item, actions, boxed }: CredentialFormProps) {
  const { view, open, formId, sending } = item;

  return (
    <div hidden={!open} id={formId}>
      {open ? (
        <ConnectionForm
          boxed={boxed}
          busy={actions.busy}
          sending={sending}
          view={view}
          onClose={() => {
            actions.onClose(view.type);
          }}
          onRemove={(opener, outcome) => {
            actions.onRemove(view, opener, outcome);
          }}
          onSave={(body, opener, outcome) => {
            actions.onSave(view, body, opener, outcome);
          }}
        />
      ) : undefined}
    </div>
  );
}
