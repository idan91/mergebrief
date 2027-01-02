import type { TriggerConditionsTryOutcome } from "contract";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { SegmentedOption } from "@web/components/SegmentedControl";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type { UnknownValue } from "@web/utils/open-enum/types";
import { pickFocusAfterRemoval } from "../../utils";
import {
  ConditionPlacements,
  type ConditionPlacement,
  type ConditionRowView,
  type InstanceConditionKind,
  type TriggerMode,
} from "../types";
import { END_NAME_KEYS } from "./consts";
import { arrangeFlow, findFlowEnd, findUnplacedKind } from "./utils";

export interface FlowOptions {
  readonly rows: readonly ConditionRowView[];
  readonly mode: TriggerMode;
  readonly placementOptions: readonly SegmentedOption<ConditionPlacement>[];
  readonly outcome: TriggerConditionsTryOutcome | UnknownValue | undefined;
  readonly onPlace: (
    kind: InstanceConditionKind,
    placement: ConditionPlacement,
  ) => void;
}

/** Where focus goes once the path has redrawn: a node, or the first add control when no node is left. */
interface PendingFocus {
  readonly kind: InstanceConditionKind | undefined;
}

/**
 * The flow over the list's rows: where each condition sits on the path and
 * what the end reads. A node that moves, is added or is removed takes focus
 * with it, or hands it to its neighbour, once the path has redrawn.
 */
export function useFlowFacade({
  rows,
  mode,
  placementOptions,
  outcome,
  onPlace,
}: FlowOptions) {
  const { t } = useTranslation();
  const sheet = useMobileViewport();
  const nodes = useRef(new Map<InstanceConditionKind, HTMLButtonElement>());
  const addRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<PendingFocus | undefined>(undefined);
  const layout = arrangeFlow(rows, mode);
  const end = findFlowEnd(outcome);

  // A node may only take focus once this render has drawn it.
  useEffect(() => {
    const pending = pendingFocus.current;
    if (pending === undefined) {
      return;
    }
    pendingFocus.current = undefined;
    const node =
      pending.kind === undefined ? undefined : nodes.current.get(pending.kind);
    const target = node ?? addRef.current ?? panelRef.current;
    target?.focus();
  });

  function registerNode(kind: InstanceConditionKind) {
    return (node: HTMLButtonElement | null): void => {
      if (node === null) {
        nodes.current.delete(kind);
        return;
      }
      nodes.current.set(kind, node);
    };
  }

  function move(
    kind: InstanceConditionKind,
    placement: ConditionPlacement,
  ): void {
    pendingFocus.current = { kind };
    onPlace(kind, placement);
  }

  function remove(kind: InstanceConditionKind): void {
    pendingFocus.current = { kind: pickFocusAfterRemoval(layout.order, kind) };
    onPlace(kind, ConditionPlacements.OFF);
  }

  function add(placement: ConditionPlacement) {
    return (value: string): void => {
      const kind = findUnplacedKind(layout.unplaced, value);
      if (kind === undefined) {
        return;
      }
      move(kind, placement);
    };
  }

  return {
    layout,
    sheet,
    addRef,
    panelRef,
    end,
    endLabel: t(END_NAME_KEYS[end]),
    /** Required and One of: Off is the node's corner control. */
    pathPlacements: placementOptions.filter(
      (option) => option.value !== ConditionPlacements.OFF,
    ),
    registerNode,
    move,
    remove,
    addRequired: add(ConditionPlacements.REQUIRED),
    addOneOf: add(ConditionPlacements.ANY_GROUP),
  };
}
