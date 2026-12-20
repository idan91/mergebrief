import { useId, useLayoutEffect, useRef, useState } from "react";
import { ReviewPlanTargetKinds, type ReviewPlanChoice } from "types/reviews";
import type { PlanScope, PrivatePlan } from "../../../session/plans/types";
import { usePlanWrite } from "../usePlanWrite";

export function usePlanFormFacade(
  scope: PlanScope,
  plans: readonly PrivatePlan[] | undefined,
) {
  const { save, failed, pending, resetFailure, reload } = usePlanWrite(scope);
  const formId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [group, setGroup] = useState("");
  const [wording, setWording] = useState("");
  useLayoutEffect(() => {
    if (expanded) {
      picker.current?.focus();
    }
  }, [expanded]);

  if (failed !== undefined) {
    const recovered = plans?.find((plan) => plan.id === failed.id);
    if (recovered !== undefined) {
      resetFailure();
      recoverDraft(recovered);
    }
  }
  const disabled = group === "" || pending;

  function recoverDraft(recovered: PrivatePlan) {
    const sameGroup = recovered.original.target.id === group;
    const sameWording = (recovered.wording ?? "") === wording.trim();
    if (sameGroup && sameWording) {
      resetDraft();
    }
  }

  function resetDraft() {
    setWording("");
    setGroup("");
    setExpanded(false);
  }

  async function checkSave() {
    trigger.current?.focus();
    const recovered = await reload();
    if (recovered) {
      recoverDraft(recovered);
    }
  }

  function toggle() {
    setExpanded(!expanded);
    if (expanded) {
      trigger.current?.focus();
    }
  }

  async function create(choice: ReviewPlanChoice) {
    const id = failed?.id ?? crypto.randomUUID();
    const target = { kind: ReviewPlanTargetKinds.QUESTION, id: group };
    const text = wording.trim();
    const body =
      text === "" ? { choice, target } : { choice, target, wording: text };
    if (await save(id, body)) {
      resetDraft();
      if (document.getElementById(formId)?.contains(document.activeElement)) {
        trigger.current?.focus();
      }
    }
  }
  return {
    formId,
    trigger,
    picker,
    group,
    setGroup,
    wording,
    setWording,
    expanded,
    toggle,
    disabled,
    create,
    pending,
    failed,
    checkSave,
  };
}
