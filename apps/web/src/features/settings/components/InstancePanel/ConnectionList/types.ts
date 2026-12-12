import type { SaveConnectionBody } from "contract";
import type { ConnectionType } from "types";

import type { ServiceRowView } from "../connections/types";
import type { ConnectionWriteOutcome } from "../connections/useConnectionWrites";

/** What a service's action and its Connection form do, which every row on the list shares. */
export interface ServiceItemActions {
  /** The panel's save is busy; the page sends one change at a time. */
  readonly busy: boolean;
  readonly onToggle: (type: ConnectionType) => void;
  readonly onClose: (type: ConnectionType) => void;
  /** Hands the list the row's action, where focus returns when its form closes. */
  readonly onRegisterAction: (
    type: ConnectionType,
    action: HTMLButtonElement | null,
  ) => void;
  readonly onSave: (
    view: ServiceRowView,
    body: SaveConnectionBody,
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ) => void;
  readonly onRemove: (
    view: ServiceRowView,
    opener: HTMLElement | undefined,
    outcome: ConnectionWriteOutcome,
  ) => void;
}
