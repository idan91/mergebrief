/** The text of the element a control's `aria-describedby` names; empty without one. */
export function readDescription(control: Element): string {
  const describedBy = control.getAttribute("aria-describedby") ?? "";
  return document.getElementById(describedBy)?.textContent ?? "";
}
