import { useState } from "react";

export interface SnippetToggles {
  readonly expanded: ReadonlySet<string>;
  readonly all: boolean;
  readonly toggle: (id: string) => void;
  readonly toggleAll: () => void;
}

export function useSnippets(items: readonly { id: string }[]): SnippetToggles {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const all = items.length > 0 && items.every((item) => expanded.has(item.id));
  function toggleAll() {
    setExpanded(new Set(all ? [] : items.map((item) => item.id)));
  }
  function toggle(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }
  return { expanded, all, toggle, toggleAll };
}
