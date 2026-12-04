import { LAST_FILE_HEIGHT_PROPERTY } from "./consts";

/**
 * A ref for the list of files. Publishes the last file's height on the box
 * around the list, whose bottom padding is the room that file leaves under
 * it, so the page ends with the last file under the track and its lines
 * still on screen. A filter changes which file is last, so the rows are
 * watched too.
 */
export function trackLastFileHeight(
  list: HTMLUListElement | null,
): (() => void) | undefined {
  const box = list?.parentElement ?? null;
  if (list === null || box === null) {
    return undefined;
  }

  const publish = () => {
    const last = list.lastElementChild;
    if (last === null) {
      return;
    }
    const { height } = last.getBoundingClientRect();
    box.style.setProperty(LAST_FILE_HEIGHT_PROPERTY, `${String(height)}px`);
  };
  const sizes = new ResizeObserver(publish);
  const watchLastFile = () => {
    sizes.disconnect();
    const last = list.lastElementChild;
    if (last !== null) {
      sizes.observe(last);
    }
  };
  const rows = new MutationObserver(watchLastFile);
  rows.observe(list, { childList: true });
  watchLastFile();

  return () => {
    sizes.disconnect();
    rows.disconnect();
    box.style.removeProperty(LAST_FILE_HEIGHT_PROPERTY);
  };
}
