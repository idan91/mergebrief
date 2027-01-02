import { useEffect, useRef, type RefObject } from "react";

import { NEW_HOST_ID_PREFIX } from "./consts";
import type { HostDraft } from "./types";

export interface HostRowsOptions {
  readonly hosts: readonly HostDraft[];
  readonly onChange: (next: readonly HostDraft[]) => void;
  /** Takes focus once the last row is removed. */
  readonly addRef: RefObject<HTMLButtonElement | null>;
}

export interface HostRows {
  /** An empty row with an id no other row on the page has had. */
  readonly buildHostRow: () => HostDraft;
  readonly addHost: () => void;
  readonly editHost: (id: string, text: string) => void;
  readonly removeHost: (id: string) => void;
  readonly registerHostField: (
    id: string,
    field: HTMLInputElement | null,
  ) => void;
}

/** Where focus goes once the list has drawn its next render. */
type FocusTarget =
  | { readonly kind: "host"; readonly id: string }
  | { readonly kind: "add" };

/** The edits a `HostList` makes: an added row takes focus, and a removed one hands it to its neighbour. */
export function useHostRows({
  hosts,
  onChange,
  addRef,
}: HostRowsOptions): HostRows {
  const pendingFocus = useRef<FocusTarget | undefined>(undefined);
  const hostFields = useRef(new Map<string, HTMLInputElement>());
  const addedHosts = useRef(0);

  // A control may only take focus once this render has drawn it.
  useEffect(() => {
    const target = pendingFocus.current;
    if (target === undefined) {
      return;
    }
    pendingFocus.current = undefined;
    if (target.kind === "host") {
      hostFields.current.get(target.id)?.focus();
      return;
    }
    addRef.current?.focus();
  });

  function buildHostRow(): HostDraft {
    addedHosts.current += 1;
    return { id: `${NEW_HOST_ID_PREFIX}${addedHosts.current}`, text: "" };
  }

  function addHost(): void {
    const host = buildHostRow();
    pendingFocus.current = { kind: "host", id: host.id };
    onChange([...hosts, host]);
  }

  function editHost(id: string, text: string): void {
    onChange(hosts.map((host) => (host.id === id ? { id, text } : host)));
  }

  function removeHost(id: string): void {
    const index = hosts.findIndex((host) => host.id === id);
    const neighbour = hosts[index + 1] ?? hosts[index - 1];
    pendingFocus.current =
      neighbour === undefined
        ? { kind: "add" }
        : { kind: "host", id: neighbour.id };
    onChange(hosts.filter((host) => host.id !== id));
  }

  function registerHostField(id: string, field: HTMLInputElement | null): void {
    if (field === null) {
      hostFields.current.delete(id);
    } else {
      hostFields.current.set(id, field);
    }
  }

  return { buildHostRow, addHost, editHost, removeHost, registerHostField };
}
