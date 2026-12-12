import {
  readJiraSiteLabel,
  type ConnectionView,
  type ConnectionsView,
} from "contract";
import type { ConnectionStore, ConnectionSummary } from "persistence";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import type { Mutable } from "types/utils";

/**
 * One row as an Operator sees it: nothing of the secret past its last four
 * characters. A URL fallback token in use reads as still being checked until
 * a check has read whose it is, since it serves nobody before then; the owner
 * itself is never on the wire.
 */
export function toConnectionView(summary: ConnectionSummary): ConnectionView {
  const view: Mutable<ConnectionView> = {
    id: summary.id,
    type: summary.type,
    host: summary.host,
    state:
      summary.awaitsOwner === true ? ConnectionStates.PENDING : summary.state,
    lastFour: summary.lastFour,
    setAt: summary.setAt.toISOString(),
  };
  const site =
    summary.type === ConnectionTypes.JIRA
      ? readJiraSiteLabel(summary.host)
      : undefined;
  if (site !== undefined) {
    view.site = site;
  }
  if (summary.setBy !== undefined) {
    view.setBy = String(summary.setBy);
  }
  if (summary.lastCheckAt !== undefined) {
    view.lastCheckAt = summary.lastCheckAt.toISOString();
  }
  if (summary.lastCheckError !== undefined) {
    view.lastCheckError = summary.lastCheckError;
  }
  if (summary.retiredAt !== undefined) {
    view.retiredAt = summary.retiredAt.toISOString();
  }
  return view;
}

/** Every saved secret's row as the store lists it, which holds nothing of the secret past its last four characters. */
export async function readConnections(
  store: Pick<ConnectionStore, "list">,
): Promise<ConnectionsView> {
  const summaries = await store.list();
  return { connections: summaries.map(toConnectionView) };
}
