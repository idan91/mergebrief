import type { SaveConnectionBody } from "contract";
import type { ReactNode } from "react";
import type { ConnectionType } from "types";

import { Button, ButtonSizes } from "@web/components/Button";
import type {
  ConnectionRowView,
  ServiceRowView,
} from "../../connections/types";
import type { ConnectionWriteOutcome } from "../../connections/useConnectionWrites";
import { ConnectionForm } from "../ConnectionForm";
import { ConnectionRow } from "../ConnectionRow";
import type { ServiceItem } from "../useConnectionListFacade";

export interface ConnectionItemProps {
  row: ConnectionRowView;
  /** The service's Connection and its form; absent for a row with no Connection behind it, which takes no action. */
  item: ServiceItem | undefined;
  /** The panel's save is busy; the page sends one change at a time. */
  busy: boolean;
  onToggle: (type: ConnectionType) => void;
  onClose: (type: ConnectionType) => void;
  /** Hands the list the row's action, where focus returns when its form closes. */
  onRegisterAction: (
    type: ConnectionType,
    action: HTMLButtonElement | null,
  ) => void;
  onSave: (
    view: ServiceRowView,
    body: SaveConnectionBody,
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ) => void;
  onRemove: (
    view: ServiceRowView,
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ) => void;
  /** What sits under the row and its form: a tracker service's boards. */
  children?: ReactNode;
}

/** One service on the list: its row, the action that opens its Connection's form, and the form under the row while it is open. */
export function ConnectionItem({
  row,
  item,
  busy,
  onToggle,
  onClose,
  onRegisterAction,
  onSave,
  onRemove,
  children,
}: ConnectionItemProps) {
  // The empty holder keeps `children` in the same slot as the branch below,
  // so a read that brings the item in keeps their open forms mounted.
  if (item === undefined) {
    return (
      <ConnectionRow view={row}>
        <div hidden />
        {children}
      </ConnectionRow>
    );
  }
  const { view, open, formId, sending, writeOut } = item;

  return (
    <ConnectionRow
      action={
        <Button
          aria-controls={formId}
          aria-expanded={open}
          aria-label={view.actionName}
          disabled={writeOut}
          ref={(action) => {
            onRegisterAction(view.type, action);
          }}
          size={ButtonSizes.SM}
          onClick={() => {
            onToggle(view.type);
          }}
        >
          {view.actionLabel}
        </Button>
      }
      view={row}
    >
      <div hidden={!open} id={formId}>
        {open ? (
          <ConnectionForm
            busy={busy}
            sending={sending}
            view={view}
            onClose={() => {
              onClose(view.type);
            }}
            onRemove={(opener, outcome) => {
              onRemove(view, opener, outcome);
            }}
            onSave={(body, opener, outcome) => {
              onSave(view, body, opener, outcome);
            }}
          />
        ) : undefined}
      </div>
      {children}
    </ConnectionRow>
  );
}
