import { useState } from "react";
import type { ExplanationOutcome } from "types/explanation";

export interface SnippetToggles {
  readonly expanded: ReadonlySet<string>;
  readonly all: boolean;
  readonly toggle: (id: string) => void;
  readonly toggleAll: () => void;
}

export function useSnippets(
  outcomes: readonly ExplanationOutcome[],
): SnippetToggles {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const all = expanded.size === outcomes.length;
  function toggleAll() {
    setExpanded(new Set(all ? [] : outcomes.map((outcome) => outcome.id)));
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
