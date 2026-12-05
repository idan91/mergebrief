import { TOOLBAR_CONTROL_ATTRIBUTE } from "./consts";

/**
 * The landed list's control standing where `held` stood while the diff
 * loaded, so a reader waiting on a control is still on it once it works.
 * The list itself when that control did not land. Nothing when `held` is no
 * toolbar control, or no list landed.
 */
export function findLandedControl(
  list: HTMLElement | null,
  held: Element,
): HTMLElement | null {
  const name = held
    .closest(`[${TOOLBAR_CONTROL_ATTRIBUTE}]`)
    ?.getAttribute(TOOLBAR_CONTROL_ATTRIBUTE);
  if (list === null || name === null || name === undefined) {
    return null;
  }
  const landed = list.querySelector<HTMLElement>(
    `[${TOOLBAR_CONTROL_ATTRIBUTE}="${name}"]`,
  );
  if (landed === null) {
    return list;
  }
  return landed.matches("button")
    ? landed
    : (landed.querySelector("button") ?? list);
}
