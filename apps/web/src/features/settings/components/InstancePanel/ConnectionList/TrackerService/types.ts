import type { ValueOf } from "types";

/**
 * How a tracker service's row lays out, read from its Connection and its
 * trackers. Each layout looks different, so no behaviour hangs on how the
 * row came to it.
 */
export const TrackerLayouts = {
  /** GitHub Issues while the trackers are unread: no badge and no action, since an unread list says nothing about what is set up. */
  UNREAD: "unread",
  /** No secret in use or waiting: Connect, and nothing to configure. */
  CONNECT: "connect",
  /** The boards in plain view: the Connections are unread, or the secret was refused and Replace leads. */
  OPEN: "open",
  /** Connected, or GitHub Issues set up: a summary, and Manage opens the region. */
  MANAGE: "manage",
  /** GitHub Issues read with nothing stored: Off, and Set up opens its form. */
  SET_UP: "set-up",
} as const;
export type TrackerLayout = ValueOf<typeof TrackerLayouts>;

/** The row's one header action, whichever control it is: a single button, so focus stays on it when the layout changes. */
export interface HeaderAction {
  readonly label: string;
  /** The accessible name, which names the service. */
  readonly name: string;
  readonly controls: string;
  readonly expanded: boolean;
  readonly describedBy: string | undefined;
  readonly disabled: boolean;
  readonly filled: boolean;
  /** A disclosure: the caret turns with it. */
  readonly caret: boolean;
  readonly register: (button: HTMLButtonElement | null) => void;
  readonly press: (button: HTMLElement) => void;
}
