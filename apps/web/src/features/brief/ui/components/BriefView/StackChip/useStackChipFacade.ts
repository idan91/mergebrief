import { useTranslation } from "react-i18next";
import { useCallback, useId, useRef, useState, type PointerEvent } from "react";

import { PREVIEW_REST } from "@web/components/Callout/consts";
import { useCalloutRest } from "@web/components/Callout/useCalloutRest";
import type { PrStack } from "../../../../model/types";
import { StackChipOpeners, type StackChipOpener } from "./types";
import { isLinearPrStack } from "./utils";

export interface StackChipFacadeParams {
  stack: PrStack;
}

export function useStackChipFacade({ stack }: StackChipFacadeParams) {
  const { t } = useTranslation();
  const detailId = useId();
  const [open, setOpen] = useState(false);
  const [triggerEl, setTriggerEl] = useState<HTMLButtonElement | null>(null);
  const openerRef = useRef<StackChipOpener | null>(null);
  const landedRef = useRef(false);
  const panelRef = useRef<HTMLSpanElement | null>(null);
  const rest = useCalloutRest(PREVIEW_REST);

  const linear = isLinearPrStack(stack);
  const visibleLabel = linear
    ? `${String(stack.index)}/${String(stack.members.length)}`
    : t("brief.header.stacked");
  const chipLabel = linear
    ? t("brief.header.stackIndexAria", {
        index: stack.index,
        total: stack.members.length,
      })
    : visibleLabel;
  const controlsId = open ? detailId : undefined;
  const panelAriaLabel = linear
    ? undefined
    : t("brief.header.stackDisclosureAria");

  const close = useCallback(() => {
    const panelEl = document.getElementById(detailId);
    const focusWasInside = panelEl?.contains(document.activeElement) ?? false;
    setOpen(false);
    landedRef.current = false;
    openerRef.current = null;
    if (focusWasInside) {
      triggerEl?.focus();
    }
  }, [detailId, triggerEl]);

  const openPreview = () => {
    openerRef.current = StackChipOpeners.HOVER;
    setOpen(true);
  };

  const openCanonical = () => {
    openerRef.current = StackChipOpeners.CLICK;
    setOpen(true);
    const node = panelRef.current;
    if (node) {
      landedRef.current = true;
      node.focus();
    } else {
      landedRef.current = false;
    }
  };

  const handleTriggerClick = () => {
    rest.disarm();
    if (open && openerRef.current === StackChipOpeners.CLICK) {
      close();
      return;
    }
    openCanonical();
  };

  const handlePointerEnter = (event: PointerEvent) => {
    const mouseOverClosedChip = event.pointerType === "mouse" && !open;
    if (mouseOverClosedChip) {
      rest.arm(event, openPreview);
    }
  };

  const landOnPanel = (node: HTMLSpanElement | null) => {
    panelRef.current = node;
    if (
      node &&
      openerRef.current === StackChipOpeners.CLICK &&
      !landedRef.current
    ) {
      landedRef.current = true;
      node.focus();
    }
  };

  return {
    chipLabel,
    close,
    controlsId,
    detailId,
    handlePointerEnter,
    handlePointerLeave: rest.disarm,
    handleTriggerClick,
    landOnPanel,
    open,
    panelAriaLabel,
    setTriggerEl,
    triggerEl,
    visibleLabel,
  };
}
